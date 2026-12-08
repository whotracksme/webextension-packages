/**
 * WhoTracks.Me
 * https://whotracks.me/
 *
 * Copyright 2017-present Ghostery GmbH. All rights reserved.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0
 */

import logger from '../../logger.js';

// The 1000 regex rules of an extension are one budget for its dynamic and
// session rules together, which leaves room for 500 rules of the host.
const DEFAULT_MAX_RULES = 450;
// At equal priority a block rule wins over a redirect. Staying at the lowest
// priority guarantees that a token rule never lets a request through that
// the host extension wants to block.
const PRIORITY = 1;
// Chromium rejects a regex that compiles to more than 2KB, which the key and
// the token reach together at 94 characters.
const MAX_LITERAL_LENGTH = 90;

function escapeRegex(text) {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function keyPattern(key) {
  return `([?&;]${escapeRegex(key)}=)`;
}

/**
 * A token is the complete value of a "key=value" pair, either in the query
 * string or in the parameter string (";key=value") of the URL. It is replaced
 * only under its key, as other keys may be safe to carry the same value.
 */
function buildTokenRedirect([key, token], placeHolder) {
  const maxLength = MAX_LITERAL_LENGTH - key.length;
  // requests are matched against the canonical, ASCII-only form of the URL
  if (maxLength < 1 || !/^[\x21-\x7e]*=[\x21-\x7e]+$/.test(`${key}=${token}`)) {
    return null;
  }
  // a longer token is recognized by its start, and replaced up to its end
  const [end, endGroup] =
    token.length > maxLength ? ['[^&;#?]*', ''] : ['([&;#?]|$)', '\\2'];
  return {
    regexFilter: keyPattern(key) + escapeRegex(token.slice(0, maxLength)) + end,
    regexSubstitution: `\\1${placeHolder.replace(/\\/g, '\\\\')}${endGroup}`,
  };
}

function ruleKey(requestDomain, regexFilter) {
  return `${requestDomain} ${regexFilter}`;
}

/**
 * Without a blocking webRequest API, a request cannot be modified by the
 * listener that inspects it. Instead, each token that the pipeline classified
 * as a user identifier is turned into a declarativeNetRequest rule, which
 * replaces it under the same key in all following requests to the tracker it
 * was sent to.
 *
 * Rule ids and rule budgets belong to the host extension, which may have
 * rules of its own. It applies the rules, this class only decides on them:
 *
 *   ids     { start, end }, the ids from start up to (not including) end
 *           that nothing else uses
 *   get     resolves to the rules that are in place
 *   update  takes { addRules, removeRuleIds } and applies both or rejects,
 *           like chrome.declarativeNetRequest.updateDynamicRules
 *
 * Requests are never modified on the site of the tracker itself.
 */
export default class TokenRules {
  #placeHolder;
  #ids;
  #get;
  #update;
  #maxRules;
  // "requestDomain regexFilter" -> rule, least recently used first
  #rules = new Map();
  #pending = { removeRuleIds: new Set(), rules: new Set(), all: false };
  #draining = null;

  constructor({ placeHolder, ids, get, update, maxRules = DEFAULT_MAX_RULES }) {
    if (
      !Number.isInteger(ids?.start) ||
      !Number.isInteger(ids?.end) ||
      ids.start < 1 ||
      ids.end <= ids.start
    ) {
      throw new Error('TokenRules requires its own range of rule ids');
    }
    if (typeof get !== 'function' || typeof update !== 'function') {
      throw new Error('TokenRules requires "get" and "update" for its rules');
    }
    this.#placeHolder = placeHolder;
    this.#ids = ids;
    this.#get = get;
    this.#update = update;
    this.#maxRules = Math.max(1, Math.min(maxRules, ids.end - ids.start));
  }

  get size() {
    return this.#rules.size;
  }

  // Resolves once all pending changes reached the browser.
  get settled() {
    return this.#draining ?? Promise.resolve();
  }

  /**
   * To be called for each request that left with tokens that should have
   * been replaced.
   *
   * @param {Array} keyValues [key, token] pairs of the request
   */
  ensure(keyValues, { requestDomain, excludedTopDomains = [] }) {
    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      const key = redirect && ruleKey(requestDomain, redirect.regexFilter);
      if (!key) {
        continue;
      }
      let rule = this.#rules.get(key);
      if (rule) {
        this.#rules.delete(key);
      } else {
        rule = {
          id: this.#allocateId(),
          key,
          requestDomain,
          redirect,
          excluded: new Set(),
          declared: null,
        };
      }
      this.#rules.set(key, rule);

      for (const domain of excludedTopDomains) {
        rule.excluded.add(domain);
      }
      this.#pending.rules.add(rule);
    }
    this.#drain();
  }

  async clear() {
    this.#rules.clear();
    this.#pending = { removeRuleIds: new Set(), rules: new Set(), all: true };
    await this.#drain();
  }

  // Never trusts the host with the range: a foreign id must not be removed.
  async #installed() {
    const rules = await this.#get();
    return rules.filter(
      ({ id }) => id >= this.#ids.start && id < this.#ids.end,
    );
  }

  #excludedFor(rule) {
    return [...new Set([rule.requestDomain, ...rule.excluded])].sort();
  }

  #allocateId() {
    if (this.#rules.size >= this.#maxRules) {
      const [leastRecentlyUsed] = this.#rules.values();
      this.#forget(leastRecentlyUsed);
      // even if it is not declared yet: the update that adds it may be on its way
      this.#pending.removeRuleIds.add(leastRecentlyUsed.id);
      return leastRecentlyUsed.id;
    }
    const used = new Set([...this.#rules.values()].map(({ id }) => id));
    let id = this.#ids.start;
    while (used.has(id)) {
      id += 1;
    }
    return id;
  }

  #forget(rule) {
    this.#rules.delete(rule.key);
    this.#pending.rules.delete(rule);
  }

  #drain() {
    this.#draining ??= this.#applyPending();
    return this.#draining;
  }

  async #applyPending() {
    try {
      // changes of the same turn go out as one update
      await null;
      while (
        this.#pending.all ||
        this.#pending.removeRuleIds.size > 0 ||
        this.#pending.rules.size > 0
      ) {
        const { removeRuleIds, rules, all } = this.#pending;
        this.#pending = {
          removeRuleIds: new Set(),
          rules: new Set(),
          all: false,
        };
        if (all) {
          for (const { id } of await this.#installed()) {
            removeRuleIds.add(id);
          }
        }
        const additions = [];
        for (const rule of rules) {
          const excludedTopDomains = this.#excludedFor(rule);
          if (
            this.#rules.get(rule.key) !== rule ||
            excludedTopDomains.join(' ') === rule.declared
          ) {
            continue;
          }
          if (rule.declared !== null) {
            removeRuleIds.add(rule.id);
          }
          additions.push({ rule, excludedTopDomains });
        }
        await this.#apply([...removeRuleIds], additions);
      }
    } catch (e) {
      logger.warn('[TokenRules] Failed to update the rules', e);
    } finally {
      this.#draining = null;
    }
  }

  async #apply(removeRuleIds, additions) {
    if (removeRuleIds.length === 0 && additions.length === 0) {
      return;
    }
    try {
      await this.#update({
        removeRuleIds,
        addRules: additions.map(({ rule, excludedTopDomains }) => ({
          id: rule.id,
          priority: PRIORITY,
          action: {
            type: 'redirect',
            redirect: { regexSubstitution: rule.redirect.regexSubstitution },
          },
          condition: {
            regexFilter: rule.redirect.regexFilter,
            isUrlFilterCaseSensitive: true,
            requestDomains: [rule.requestDomain],
            excludedTopDomains,
          },
        })),
      });
      for (const { rule, excludedTopDomains } of additions) {
        rule.declared = excludedTopDomains.join(' ');
      }
    } catch (e) {
      logger.warn('[TokenRules] Failed to update the rules', e);
      if (additions.length > 0) {
        // nothing of a rejected update is in place, not even its removals
        for (const { rule } of additions) {
          if (this.#rules.get(rule.key) === rule) {
            this.#forget(rule);
          }
        }
        await this.#apply(removeRuleIds, []);
      }
    }
  }
}
