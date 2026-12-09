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
// At equal priority a block rule wins over a redirect: at the lowest one, a
// token rule never lets a request through that the host wants to block.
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

// Only under its key: other keys may be safe to carry the same value.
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

function nothingPending() {
  return { rules: [], all: false, expired: false };
}

function restoreRule({ id, action, condition }) {
  const regexSubstitution = action?.redirect?.regexSubstitution;
  const regexFilter = condition?.regexFilter;
  const [requestDomain] = condition?.requestDomains ?? [];
  if (!regexSubstitution || !regexFilter || !requestDomain) {
    return null;
  }
  return {
    id,
    key: ruleKey(requestDomain, regexFilter),
    requestDomain,
    redirect: { regexFilter, regexSubstitution },
    declared: [...(condition.excludedTopDomains ?? [])].sort().join(' '),
  };
}

/**
 * Without a blocking webRequest API, a request cannot be modified by the
 * listener that inspects it. Instead, each token is turned into a
 * declarativeNetRequest rule, which replaces it under the same key in all
 * following requests to the tracker it was sent to.
 *
 * The host extension applies the rules with "get" and "update", as it may
 * have rules of its own: "ids" are those from start up to (not including)
 * end that nothing else uses.
 *
 * Requests are never modified on the site of the tracker itself, nor on the
 * sites that "excludedTopDomains" returns for its domain.
 *
 * The rules outlive the service worker: those of an earlier run are read
 * back before the first change, and kept.
 *
 * If "lastUsed" is given (a Map, or a map that forgets its entries after a
 * while), it gets the day on which each rule was last used, and a rule that
 * it does not know counts as expired.
 */
export default class TokenRules {
  #placeHolder;
  #ids;
  #get;
  #update;
  #excludedTopDomains;
  #maxRules;
  #lastUsed;
  // "requestDomain regexFilter" -> rule, least recently used first. Changed
  // only while draining: the rules in place have to be known first.
  #rules = new Map();
  #isRestored = false;
  #pending = nothingPending();
  #draining = null;

  constructor({
    placeHolder,
    ids,
    get,
    update,
    excludedTopDomains = () => [],
    maxRules = DEFAULT_MAX_RULES,
    lastUsed,
  }) {
    if (!(ids?.start >= 1 && ids.end > ids.start)) {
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
    this.#lastUsed = lastUsed;
  }

  get size() {
    return this.#rules.size;
  }

  get settled() {
    return this.#draining ?? Promise.resolve();
  }

  add(keyValues, { requestDomain }) {
    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      if (redirect) {
        const key = ruleKey(requestDomain, redirect.regexFilter);
        this.#pending.rules.push({ key, requestDomain, redirect });
      }
    }
    this.#drain();
  }

  // Removes the rules that "lastUsed" does not remember any longer.
  expire() {
    this.#pending.expired = true;
    return this.#drain();
  }

  async clear() {
    this.#pending = { ...nothingPending(), all: true };
    await this.#drain();
  }

  // Never trusts the host with the range: a foreign id must not be removed.
  async #installed() {
    const rules = await this.#get();
    return rules.filter(
      ({ id }) => id >= this.#ids.start && id < this.#ids.end,
    );
  }

  #excludedFor({ requestDomain }) {
    const excluded = this.#excludedTopDomains(requestDomain) ?? [];
    return [...new Set([requestDomain, ...excluded])].sort();
  }

  // Returns the ids of the installed rules that are not kept.
  async #restore({ keep }) {
    this.#isRestored = false;
    await this.#lastUsed?.isReady;
    const installed = await this.#installed();
    const removeRuleIds = new Set(installed.map(({ id }) => id));
    const restored = new Map();
    for (const installedRule of keep ? installed : []) {
      const rule = restoreRule(installedRule);
      if (
        rule &&
        !restored.has(rule.key) &&
        (!this.#lastUsed || this.#lastUsed.has(rule.id))
      ) {
        restored.set(rule.key, rule);
      }
    }
    const rules = [...restored.values()];
    if (this.#lastUsed) {
      // the order of their use is lost, but not its day
      rules.sort((a, b) =>
        this.#lastUsed.get(a.id).localeCompare(this.#lastUsed.get(b.id)),
      );
    }
    this.#rules.clear();
    for (const rule of rules.slice(-this.#maxRules)) {
      this.#rules.set(rule.key, rule);
      removeRuleIds.delete(rule.id);
    }
    if (keep) {
      for (const id of removeRuleIds) {
        this.#lastUsed?.delete(id);
      }
    } else {
      this.#lastUsed?.clear();
    }
    this.#isRestored = true;
    return removeRuleIds;
  }

  #allocateId(change) {
    if (this.#rules.size >= this.#maxRules) {
      const [leastRecentlyUsed] = this.#rules.values();
      this.#rules.delete(leastRecentlyUsed.key);
      this.#lastUsed?.delete(leastRecentlyUsed.id);
      change.rules.delete(leastRecentlyUsed);
      if (leastRecentlyUsed.declared !== null) {
        change.removeRuleIds.add(leastRecentlyUsed.id);
      }
      return leastRecentlyUsed.id;
    }
    const used = new Set([...this.#rules.values()].map(({ id }) => id));
    let id = this.#ids.start;
    while (used.has(id)) {
      id += 1;
    }
    return id;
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
        this.#pending.expired ||
        this.#pending.rules.length > 0
      ) {
        const { rules, all, expired } = this.#pending;
        this.#pending = nothingPending();

        const change = {
          removeRuleIds:
            all || !this.#isRestored
              ? await this.#restore({ keep: !all })
              : new Set(),
          rules: new Set(),
        };
        if (expired && this.#lastUsed) {
          for (const rule of [...this.#rules.values()]) {
            if (!this.#lastUsed.has(rule.id)) {
              this.#rules.delete(rule.key);
              change.removeRuleIds.add(rule.id);
            }
          }
        }
        const day = new Date().toISOString().slice(0, 10);
        for (const pending of rules) {
          let rule = this.#rules.get(pending.key);
          if (rule) {
            this.#rules.delete(rule.key);
          } else {
            const id = this.#allocateId(change);
            rule = { ...pending, id, declared: null };
          }
          this.#rules.set(rule.key, rule);
          change.rules.add(rule);
          if (this.#lastUsed && this.#lastUsed.get(rule.id) !== day) {
            this.#lastUsed.set(rule.id, day);
          }
        }

        const additions = [];
        for (const rule of change.rules) {
          const excludedTopDomains = this.#excludedFor(rule);
          if (excludedTopDomains.join(' ') === rule.declared) {
            continue;
          }
          if (rule.declared !== null) {
            change.removeRuleIds.add(rule.id);
          }
          additions.push({ rule, excludedTopDomains });
        }
        await this.#apply([...change.removeRuleIds], additions);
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
          this.#rules.delete(rule.key);
          this.#lastUsed?.delete(rule.id);
        }
        await this.#apply(removeRuleIds, []);
      }
    }
  }
}
