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

// The lowest one, at which a rule never overrules the host: a block rule
// wins over a redirect of equal priority, and an allow rule keeps the headers
// of a request as they are.
const PRIORITY = 1;

function nothingPending() {
  return { changes: [], all: false, refreshed: false };
}

function sortedDomains(domains) {
  return [...new Set(domains)].sort();
}

// The part of a condition that changes while a rule is in place.
function exclusions(topDomains = [], requestDomains = []) {
  return {
    excludedTopDomains: sortedDomains(topDomains),
    ...(requestDomains.length > 0 && {
      excludedRequestDomains: sortedDomains(requestDomains),
    }),
  };
}

/**
 * Without a blocking webRequest API, a request cannot be modified by the
 * listener that inspects it. Instead, what the listener finds is turned into
 * declarativeNetRequest rules, which modify all following requests to the
 * tracker it was sent to. What a rule does is up to the kind of rules:
 * "toRule" returns the action of a rule and what its condition needs on top
 * of the tracker, and "fromRule" what is to be known about a rule that is in
 * place, or nothing if it is none of this kind.
 *
 * The host extension applies the rules with "get" and "update", as it may
 * have rules of its own: "ids" are those from start up to (not including)
 * end that nothing else uses.
 *
 * Requests are never modified on the site of the tracker itself, nor on the
 * sites that "excludedTopDomains" returns for its domain, nor if they go to
 * one of the "excludedRequestDomains" of its domain. A rule outlives the
 * request that created it, so it also learns about the sites on which a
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
export default class Rules {
  #ids;
  #get;
  #update;
  #excludedTopDomains;
  #excludedRequestDomains;
  #maxRules;
  #lastUsed;
  #toRule;
  #fromRule;
  // key -> rule, least recently used first. Changed only while draining: the
  // rules in place have to be known first.
  #rules = new Map();
  #isRestored = false;
  // not to be tried again by this service worker
  #rejected = new Set();
  #pending = nothingPending();
  #draining = null;

  constructor({
    ids,
    get,
    update,
    excludedTopDomains = () => [],
    excludedRequestDomains = () => [],
    maxRules,
    lastUsed,
    toRule,
    fromRule,
  }) {
    if (!(ids?.start >= 1 && ids.end > ids.start)) {
      throw new Error('Rules require their own range of rule ids');
    }
    if (typeof get !== 'function' || typeof update !== 'function') {
      throw new Error('Rules require "get" and "update" to be applied');
    }
    this.#ids = ids;
    this.#get = get;
    this.#update = update;
    this.#excludedTopDomains = excludedTopDomains;
    this.#excludedRequestDomains = excludedRequestDomains;
    this.#maxRules = Math.max(1, Math.min(maxRules, ids.end - ids.start));
    this.#lastUsed = lastUsed;
    this.#toRule = toRule;
    this.#fromRule = fromRule;
  }

  get size() {
    return this.#rules.size;
  }

  get settled() {
    return this.#draining ?? Promise.resolve();
  }

  /**
   * To be called for each request that should have been modified: every
   * entry is a rule to be in place for its "requestDomain", known by its
   * "key", and "topDomain" is the site that the request was sent from.
   */
  addEntries(entries, topDomain) {
    for (const entry of entries) {
      if (!this.#rejected.has(entry.key)) {
        this.#pending.changes.push({ ...entry, topDomain });
      }
    }
    this.#drain();
  }

  /**
   * To be called when a request was modified although it should not have
   * been: the rules of the tracker that "matches" picks leave its site alone
   * from then on.
   *
   * @returns {Promise<boolean>} true if there are such rules
   */
  async exemptRules({ requestDomain, topDomain, matches = () => true }) {
    const exemption = { requestDomain, topDomain, matches, found: false };
    this.#pending.changes.push(exemption);
    await this.#drain();
    return exemption.found;
  }

  // To be called when the excluded domains are other ones than before.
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

  #alwaysExcluded(requestDomain) {
    return [requestDomain, ...(this.#excludedTopDomains(requestDomain) ?? [])];
  }

  #exclusionsFor({ requestDomain, excluded }) {
    return exclusions(
      [...this.#alwaysExcluded(requestDomain), ...excluded],
      this.#excludedRequestDomains(requestDomain) ?? [],
    );
  }

  #restoreRule({ id, action, condition }) {
    const [requestDomain] = condition?.requestDomains ?? [];
    const restored =
      requestDomain && this.#fromRule({ action, condition }, requestDomain);
    if (!restored) {
      return null;
    }
    const { excludedTopDomains, excludedRequestDomains } = condition;
    return {
      ...restored,
      id,
      requestDomain,
      excluded: new Set(excludedTopDomains),
      declared: JSON.stringify(
        exclusions(excludedTopDomains, excludedRequestDomains),
      ),
    };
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
      const rule = keep && this.#restoreRule(installedRule);
      if (rule && !this.#rules.has(rule.key)) {
        // what is left are the sites that the rule has learned about
        for (const domain of this.#alwaysExcluded(rule.requestDomain)) {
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
          if (pending.matches) {
            for (const rule of this.#rules.values()) {
              if (
                rule.requestDomain === pending.requestDomain &&
                pending.matches(rule)
              ) {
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
          // the request should be modified on this site, whatever was learned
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
          const excluded = this.#exclusionsFor(rule);
          const declared = JSON.stringify(excluded);
          if (declared === rule.declared) {
            continue;
          }
          if (rule.declared !== null) {
            change.removeRuleIds.add(rule.id);
          }
          additions.push({ rule, excluded, declared });
        }
        await this.#apply([...change.removeRuleIds], additions);
      }
    } catch (e) {
      logger.warn('[Rules] Failed to update the rules', e);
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
        addRules: additions.map(({ rule, excluded }) => {
          const { action, condition } = this.#toRule(rule);
          return {
            id: rule.id,
            priority: PRIORITY,
            action,
            condition: {
              ...condition,
              requestDomains: [rule.requestDomain],
              ...excluded,
            },
          };
        }),
      });
      for (const { rule, declared } of additions) {
        rule.declared = declared;
      }
    } catch (e) {
      logger.warn('[Rules] Failed to update the rules', e);
      if (additions.length === 1 && removeRuleIds.length === 0) {
        const [{ rule }] = additions;
        this.#rules.delete(rule.key);
        if (this.#rejected.size >= this.#maxRules) {
          this.#rejected.clear();
        }
        this.#rejected.add(rule.key);
      } else if (additions.length > 0) {
        // a single invalid rule rejects the whole update, removals included
        await this.#apply(removeRuleIds, []);
        for (const addition of additions) {
          await this.#apply([], [addition]);
        }
      }
    }
  }
}
