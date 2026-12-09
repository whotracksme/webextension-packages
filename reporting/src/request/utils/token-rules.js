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

function replacesKeys(rule, { requestDomain, patterns }) {
  return (
    rule.requestDomain === requestDomain &&
    patterns.some((pattern) => rule.redirect.regexFilter.startsWith(pattern))
  );
}

function nothingPending() {
  return { changes: [], all: false, refreshed: false };
}

function restoreRule({ id, action, condition }) {
  const regexSubstitution = action?.redirect?.regexSubstitution;
  const regexFilter = condition?.regexFilter;
  const [requestDomain] = condition?.requestDomains ?? [];
  if (!regexSubstitution || !regexFilter || !requestDomain) {
    return null;
  }
  const excludedTopDomains = condition.excludedTopDomains ?? [];
  return {
    id,
    key: ruleKey(requestDomain, regexFilter),
    requestDomain,
    redirect: { regexFilter, regexSubstitution },
    excluded: new Set(excludedTopDomains),
    declared: [...excludedTopDomains].sort().join(' '),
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
 * sites that "excludedTopDomains" returns for its domain. A rule outlives
 * the request that created it, so it also learns about the sites on which a
 * request should not have been modified: they are part of the rule, and
 * survive with it.
 *
 * The rules outlive the service worker: those of an earlier run are read
 * back before the first change, and kept.
 *
 * Once there are as many rules as allowed, a new one replaces the least
 * recently used one. If "lastUsed" is given (a Map, or a map that forgets
 * its entries after a while), it gets the day on which each rule was last
 * used: after a restart, the rules are then replaced in the order of these
 * days, starting with those that it does not know.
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
  // not to be tried again by this service worker
  #rejected = new Set();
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

  /**
   * To be called for each request that left with tokens that should have
   * been replaced: "topDomain" is the site that it was sent from.
   */
  add(keyValues, { requestDomain, topDomain }) {
    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      const key = redirect && ruleKey(requestDomain, redirect.regexFilter);
      if (key && !this.#rejected.has(key)) {
        this.#pending.changes.push({ key, requestDomain, topDomain, redirect });
      }
    }
    this.#drain();
  }

  /**
   * To be called when values were replaced under these keys although the
   * request should not have been modified.
   *
   * @returns {Promise<boolean>} true if rules of the tracker replace values
   * of the keys
   */
  async exempt(keys, { requestDomain, topDomain }) {
    const exemption = {
      requestDomain,
      topDomain,
      patterns: keys.map(keyPattern),
      found: false,
    };
    this.#pending.changes.push(exemption);
    await this.#drain();
    return exemption.found;
  }

  // To be called when "excludedTopDomains" returns other sites than before.
  refresh() {
    this.#pending.refreshed = true;
    return this.#drain();
  }

  async clear() {
    this.#rejected.clear();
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

  #excludedFor({ requestDomain, excluded }) {
    const everywhere = this.#excludedTopDomains(requestDomain) ?? [];
    return [...new Set([requestDomain, ...everywhere, ...excluded])].sort();
  }

  // Returns the ids of the installed rules that are not kept.
  async #restore({ keep }) {
    this.#isRestored = false;
    await this.#lastUsed?.isReady;
    const installed = await this.#installed();
    if (this.#lastUsed) {
      // the order of their use is lost, but not its day
      const day = ({ id }) => this.#lastUsed.get(id) ?? '';
      installed.sort((a, b) => day(a).localeCompare(day(b)));
    }
    const removeRuleIds = new Set();
    this.#rules.clear();
    for (const installedRule of installed) {
      const rule = keep && restoreRule(installedRule);
      if (rule && !this.#rules.has(rule.key)) {
        // what is left are the sites that the rule has learned about
        for (const domain of this.#excludedFor({ ...rule, excluded: [] })) {
          rule.excluded.delete(domain);
        }
        this.#rules.set(rule.key, rule);
      } else {
        removeRuleIds.add(installedRule.id);
      }
    }
    while (this.#rules.size > this.#maxRules) {
      const [leastRecentlyUsed] = this.#rules.values();
      this.#rules.delete(leastRecentlyUsed.key);
      removeRuleIds.add(leastRecentlyUsed.id);
    }
    if (!keep) {
      this.#lastUsed?.clear();
    }
    this.#isRestored = true;
    return removeRuleIds;
  }

  #allocateId(change) {
    if (this.#rules.size >= this.#maxRules) {
      const [leastRecentlyUsed] = this.#rules.values();
      this.#rules.delete(leastRecentlyUsed.key);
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
        this.#pending.refreshed ||
        this.#pending.changes.length > 0
      ) {
        const { changes, all, refreshed } = this.#pending;
        this.#pending = nothingPending();

        const isRestoring = !all && !this.#isRestored;
        const change = {
          removeRuleIds:
            all || isRestoring
              ? await this.#restore({ keep: !all })
              : new Set(),
          rules: new Set(),
        };
        if (refreshed || isRestoring) {
          for (const rule of this.#rules.values()) {
            change.rules.add(rule);
          }
        }
        const day = new Date().toISOString().slice(0, 10);
        for (const pending of changes) {
          if (pending.patterns) {
            for (const rule of this.#rules.values()) {
              if (replacesKeys(rule, pending)) {
                pending.found = true;
                rule.excluded.add(pending.topDomain);
                change.rules.add(rule);
              }
            }
            continue;
          }
          const { topDomain, ...added } = pending;
          let rule = this.#rules.get(added.key);
          if (rule) {
            this.#rules.delete(rule.key);
          } else {
            const id = this.#allocateId(change);
            rule = { ...added, id, excluded: new Set(), declared: null };
          }
          // the token should be replaced on this site, whatever was learned
          for (const domain of rule.excluded) {
            if (`.${topDomain}`.endsWith(`.${domain}`)) {
              rule.excluded.delete(domain);
            }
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
        this.#rules.delete(rule.key);
        if (this.#rejected.size >= this.#maxRules) {
          this.#rejected.clear();
        }
        this.#rejected.add(rule.key);
        logger.warn('[TokenRules] Failed to add a rule', e);
      }
    }
  }
}
