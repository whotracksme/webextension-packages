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
const DEFAULT_PRIORITY = 1;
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
export function buildTokenRedirect([key, token], placeHolder) {
  const literalLength = MAX_LITERAL_LENGTH - key.length;
  // requests are matched against the canonical, ASCII-only form of the URL
  if (
    literalLength < 1 ||
    !/^[\x21-\x7e]*=[\x21-\x7e]+$/.test(`${key}=${token}`)
  ) {
    return null;
  }
  const prefix = keyPattern(key);
  const replacement = `\\1${placeHolder.replace(/\\/g, '\\\\')}`;
  if (token.length > literalLength) {
    return {
      regexFilter: `${prefix}${escapeRegex(token.slice(0, literalLength))}[^&;#?]*`,
      regexSubstitution: replacement,
    };
  }
  return {
    regexFilter: `${prefix}${escapeRegex(token)}([&;#?]|$)`,
    regexSubstitution: `${replacement}\\2`,
  };
}

function ruleKey(requestDomain, regexFilter) {
  return `${requestDomain} ${regexFilter}`;
}

function isSameOrSubdomain(hostname, domain) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function today() {
  return new Date().toISOString().slice(0, 10);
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
 * Requests are never modified on the site of the tracker itself, nor on the
 * sites that excludedTopDomains resolves to.
 *
 * The rules are the only state that has to survive: they are read back when
 * the service worker starts. If lastUsed is given (a Map, or a map that
 * forgets its entries after a while), it gets the day on which each rule was
 * last used, and a rule that it does not know counts as expired.
 */
export default class TokenRules {
  #placeHolder;
  #ids;
  #get;
  #update;
  #excludedTopDomains;
  #maxRules;
  #priority;
  #lastUsed;
  // "requestDomain regexFilter" -> rule, least recently used first
  #rules = new Map();
  #excludedEverywhere = new Set();
  // not to be tried again by this service worker
  #rejected = new Set();
  #pending = { removeRuleIds: new Set(), rules: new Set(), all: false };
  #draining = null;

  constructor({
    placeHolder,
    ids,
    get,
    update,
    excludedTopDomains = () => [],
    maxRules = DEFAULT_MAX_RULES,
    priority = DEFAULT_PRIORITY,
    lastUsed,
  }) {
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
    this.#excludedTopDomains = excludedTopDomains;
    this.#maxRules = Math.max(1, Math.min(maxRules, ids.end - ids.start));
    this.#priority = priority;
    this.#lastUsed = lastUsed;
  }

  get size() {
    return this.#rules.size;
  }

  // Resolves once all pending changes reached the browser.
  get settled() {
    return this.#draining ?? Promise.resolve();
  }

  async init() {
    await this.#lastUsed?.isReady;
    this.#excludedEverywhere = new Set(await this.#excludedTopDomains());

    const restored = new Map();
    for (const { id, action, condition } of await this.#installed()) {
      const regexSubstitution = action?.redirect?.regexSubstitution;
      const [requestDomain] = condition?.requestDomains || [];
      const key = ruleKey(requestDomain, condition?.regexFilter);
      if (
        !regexSubstitution ||
        !condition?.regexFilter ||
        !requestDomain ||
        restored.has(key) ||
        (this.#lastUsed && !this.#lastUsed.has(id))
      ) {
        this.#pending.removeRuleIds.add(id);
        continue;
      }
      const excludedTopDomains = condition.excludedTopDomains || [];
      restored.set(key, {
        id,
        key,
        requestDomain,
        redirect: { regexFilter: condition.regexFilter, regexSubstitution },
        excluded: new Set(
          excludedTopDomains.filter(
            (domain) =>
              domain !== requestDomain && !this.#excludedEverywhere.has(domain),
          ),
        ),
        declared: [...excludedTopDomains].sort().join(' '),
      });
    }

    const rules = [...restored.values()];
    if (this.#lastUsed) {
      rules.sort((a, b) =>
        this.#lastUsed.get(a.id) < this.#lastUsed.get(b.id) ? -1 : 1,
      );
    }
    for (const rule of rules.splice(0, rules.length - this.#maxRules)) {
      this.#pending.removeRuleIds.add(rule.id);
    }
    for (const rule of rules) {
      this.#rules.set(rule.key, rule);
      this.#stage(rule);
    }
    await this.#drain();
  }

  /**
   * To be called for each request that left with tokens that should have
   * been replaced.
   *
   * @param {Array} keyValues [key, token] pairs of the request
   */
  ensure(keyValues, { requestDomain, topDomain, excludedTopDomains = [] }) {
    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      const key = redirect && ruleKey(requestDomain, redirect.regexFilter);
      if (!key || this.#rejected.has(key)) {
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

      for (const domain of rule.excluded) {
        if (isSameOrSubdomain(topDomain, domain)) {
          rule.excluded.delete(domain);
        }
      }
      for (const domain of excludedTopDomains) {
        rule.excluded.add(domain);
      }
      const day = today();
      if (this.#lastUsed && this.#lastUsed.get(rule.id) !== day) {
        this.#lastUsed.set(rule.id, day);
      }
      this.#stage(rule);
    }
    this.#drain();
  }

  /**
   * To be called when values were replaced under these keys although the
   * request should not have been modified. Rules outlive the request that
   * created them, thus they have to learn about such contexts.
   *
   * @returns {boolean} true if rules of the tracker replace values of the keys
   */
  exempt(keys, { requestDomain, topDomain }) {
    if (keys.length === 0) {
      return false;
    }
    const patterns = keys.map(keyPattern);
    let found = false;
    for (const rule of this.#rules.values()) {
      if (
        rule.requestDomain === requestDomain &&
        patterns.some((pattern) =>
          rule.redirect.regexFilter.startsWith(pattern),
        )
      ) {
        found = true;
        rule.excluded.add(topDomain);
        this.#stage(rule);
      }
    }
    this.#drain();
    return found;
  }

  // To be called when excludedTopDomains resolves to other sites than before.
  async refresh() {
    this.#excludedEverywhere = new Set(await this.#excludedTopDomains());
    for (const rule of this.#rules.values()) {
      this.#stage(rule);
    }
    await this.#drain();
  }

  // Removes the rules that lastUsed does not remember any longer.
  expire() {
    for (const [key, rule] of this.#rules) {
      if (this.#lastUsed && !this.#lastUsed.has(rule.id)) {
        this.#rules.delete(key);
        this.#pending.removeRuleIds.add(rule.id);
      }
    }
    return this.#drain();
  }

  async clear() {
    await this.#lastUsed?.isReady;
    this.#rules.clear();
    this.#rejected.clear();
    this.#lastUsed?.clear();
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
    return [
      ...new Set([
        rule.requestDomain,
        ...rule.excluded,
        ...this.#excludedEverywhere,
      ]),
    ].sort();
  }

  #stage(rule) {
    if (this.#excludedFor(rule).join(' ') !== rule.declared) {
      this.#pending.rules.add(rule);
    }
  }

  #allocateId() {
    if (this.#rules.size >= this.#maxRules) {
      const [leastRecentlyUsed] = this.#rules.values();
      this.#forget(leastRecentlyUsed);
      // even if it is not declared yet: the update that adds it may be on its way
      this.#pending.removeRuleIds.add(leastRecentlyUsed.id);
      return leastRecentlyUsed.id;
    }
    const used = new Set();
    for (const { id } of this.#rules.values()) {
      used.add(id);
    }
    let id = this.#ids.start;
    while (used.has(id)) {
      id += 1;
    }
    return id;
  }

  #forget(rule) {
    this.#rules.delete(rule.key);
    this.#pending.rules.delete(rule);
    this.#lastUsed?.delete(rule.id);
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
          priority: this.#priority,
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
      if (additions.length === 0) {
        logger.warn('[TokenRules] Failed to remove rules', e);
      } else if (additions.length > 1 || removeRuleIds.length > 0) {
        // a single invalid rule rejects the whole update, removals included
        await this.#apply(removeRuleIds, []);
        for (const addition of additions) {
          await this.#apply([], [addition]);
        }
      } else {
        const [{ rule }] = additions;
        if (this.#rules.get(rule.key) === rule) {
          this.#forget(rule);
        }
        if (this.#rejected.size >= this.#maxRules) {
          this.#rejected.clear();
        }
        this.#rejected.add(rule.key);
        logger.warn('[TokenRules] Failed to add a rule', e);
      }
    }
  }
}
