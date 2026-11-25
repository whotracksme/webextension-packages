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

// 1333 and 1334 are taken by ../../http.js
const DEFAULT_RULE_ID_START = 2000;
// Half of the session budget for regex rules
// (chrome.declarativeNetRequest.MAX_NUMBER_OF_REGEX_RULES).
const DEFAULT_MAX_RULES = 500;
// At equal priority a block rule wins over a redirect. Staying at the lowest
// priority guarantees that a token rule never lets a request through that
// the host extension wants to block.
const DEFAULT_PRIORITY = 1;
// Chromium rejects a regex that compiles to more than 2KB; a literal reaches
// that at about 110 characters.
const MAX_LITERAL_LENGTH = 100;

function escapeRegex(text) {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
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
  const prefix = `([?&;]${escapeRegex(key)}=)`;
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

function ruleKey(regexFilter, excludedTopDomains) {
  return [regexFilter, ...[...excludedTopDomains].sort()].join(' ');
}

function trackerKey(requestDomain, regexFilter) {
  return `${requestDomain} ${regexFilter}`;
}

/**
 * Without a blocking webRequest API, a request cannot be modified by the
 * listener that inspects it. Instead, each token that the pipeline classified
 * as a user identifier is turned into a declarativeNetRequest session rule,
 * which replaces it under the same key in all following requests to the
 * trackers it was sent to.
 *
 * Trackers share the rule of a token as long as the same sites are excluded
 * for them, which keeps the number of rules close to the number of tokens.
 *
 * The session rules are the only persisted state: they survive a restart of
 * the service worker, and are gone when the browser closes.
 */
export default class TokenRules {
  #placeHolder;
  #idStart;
  #maxRules;
  #priority;
  // "regexFilter excludedTopDomain ..." -> rule, least recently used first
  #rules = new Map();
  // "requestDomain regexFilter" -> the rule that covers the tracker
  #trackers = new Map();
  // The id space is shared with the host extension, thus only ids of rules
  // that the browser got from here are ever removed.
  #declaredIds = new Set();
  #foreignIds = new Set();
  #queue = Promise.resolve();
  // topDomains conditions require Chromium 145
  #topDomainsSupported = true;

  static isSupported() {
    const dnr = globalThis.chrome?.declarativeNetRequest;
    return (
      typeof dnr?.updateSessionRules === 'function' &&
      typeof dnr?.getSessionRules === 'function'
    );
  }

  constructor({
    placeHolder,
    idStart = DEFAULT_RULE_ID_START,
    maxRules = DEFAULT_MAX_RULES,
    priority = DEFAULT_PRIORITY,
  }) {
    this.#placeHolder = placeHolder;
    this.#idStart = idStart;
    this.#maxRules = maxRules;
    this.#priority = priority;
  }

  get size() {
    return this.#rules.size;
  }

  // Resolves once all pending changes reached the browser.
  get settled() {
    return this.#queue;
  }

  async init() {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    for (const { id, action, condition } of rules) {
      if (id < this.#idStart || id >= this.#idStart + this.#maxRules) {
        continue;
      }
      if (
        !action.redirect?.regexSubstitution ||
        !condition.regexFilter ||
        !condition.requestDomains?.length
      ) {
        logger.warn('[TokenRules] Ignoring unexpected session rule:', id);
        this.#foreignIds.add(id);
        continue;
      }
      this.#declaredIds.add(id);
      if (condition.excludedInitiatorDomains) {
        this.#topDomainsSupported = false;
      }
      const rule = this.#addRule(
        id,
        {
          regexFilter: condition.regexFilter,
          regexSubstitution: action.redirect.regexSubstitution,
        },
        new Set(
          condition.excludedTopDomains || condition.excludedInitiatorDomains,
        ),
      );
      for (const requestDomain of condition.requestDomains) {
        rule.requestDomains.add(requestDomain);
        rule.enforcedDomains.add(requestDomain);
        this.#trackers.set(
          trackerKey(requestDomain, condition.regexFilter),
          rule,
        );
      }
    }
  }

  /**
   * To be called for each request in which the tokens should have been
   * replaced.
   *
   * @param {Array} keyValues [key, token] pairs of the request
   * @returns {boolean} true if rules were already in place for all tokens
   */
  ensure(keyValues, { requestDomain, topDomain, excludedTopDomains = [] }) {
    const change = { removeRuleIds: new Set(), rules: new Set() };
    let enforced = true;

    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      if (redirect === null) {
        enforced = false;
        continue;
      }
      const current = this.#trackers.get(
        trackerKey(requestDomain, redirect.regexFilter),
      );
      if (
        !current?.enforcedDomains.has(requestDomain) ||
        current.excludedTopDomains.has(topDomain)
      ) {
        enforced = false;
      }
      const excluded = new Set(current?.excludedTopDomains);
      excluded.delete(topDomain);
      for (const domain of excludedTopDomains) {
        excluded.add(domain);
      }
      this.#assign(change, redirect, requestDomain, excluded);
    }

    this.#apply(change);
    return enforced;
  }

  /**
   * To be called when the tokens were found in a context where requests must
   * not be modified. Rules outlive the request that created them, thus they
   * have to learn about such contexts.
   */
  exempt(keyValues, { requestDomain, topDomain }) {
    const change = { removeRuleIds: new Set(), rules: new Set() };
    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      const current =
        redirect &&
        this.#trackers.get(trackerKey(requestDomain, redirect.regexFilter));
      if (
        !current ||
        current.failed ||
        current.excludedTopDomains.has(topDomain)
      ) {
        continue;
      }
      this.#assign(
        change,
        redirect,
        requestDomain,
        new Set([...current.excludedTopDomains, topDomain]),
      );
    }
    this.#apply(change);
  }

  clear() {
    this.#rules.clear();
    this.#trackers.clear();
    return this.#apply({
      removeRuleIds: new Set(
        Array.from({ length: this.#maxRules }, (_, i) => this.#idStart + i),
      ),
      rules: new Set(),
    });
  }

  #addRule(id, redirect, excludedTopDomains) {
    const rule = {
      id,
      key: ruleKey(redirect.regexFilter, excludedTopDomains),
      redirect,
      excludedTopDomains,
      requestDomains: new Set(),
      // the request domains of the rule as the browser has it
      enforcedDomains: new Set(),
    };
    this.#rules.set(rule.key, rule);
    return rule;
  }

  #assign(change, redirect, requestDomain, excludedTopDomains) {
    const key = ruleKey(redirect.regexFilter, excludedTopDomains);
    const tracker = trackerKey(requestDomain, redirect.regexFilter);
    const current = this.#trackers.get(tracker);
    if (current && current.key !== key) {
      current.requestDomains.delete(requestDomain);
      this.#trackers.delete(tracker);
      if (current.requestDomains.size === 0) {
        this.#drop(change, current);
      } else {
        this.#redeclare(change, current);
      }
    }

    let rule = this.#rules.get(key);
    if (rule) {
      this.#rules.delete(key);
      this.#rules.set(key, rule);
    } else {
      rule = this.#addRule(
        this.#allocateId(change),
        redirect,
        excludedTopDomains,
      );
    }
    if (!rule.requestDomains.has(requestDomain)) {
      rule.requestDomains.add(requestDomain);
      this.#trackers.set(tracker, rule);
      this.#redeclare(change, rule);
    }
  }

  #allocateId(change) {
    if (this.#rules.size + this.#foreignIds.size >= this.#maxRules) {
      const [leastRecentlyUsed] = this.#rules.values();
      this.#drop(change, leastRecentlyUsed);
      return leastRecentlyUsed.id;
    }
    const used = new Set(this.#foreignIds);
    for (const { id } of this.#rules.values()) {
      used.add(id);
    }
    let id = this.#idStart;
    while (used.has(id)) {
      id += 1;
    }
    return id;
  }

  #drop(change, rule) {
    this.#rules.delete(rule.key);
    for (const requestDomain of rule.requestDomains) {
      this.#trackers.delete(
        trackerKey(requestDomain, rule.redirect.regexFilter),
      );
    }
    change.rules.delete(rule);
    change.removeRuleIds.add(rule.id);
  }

  #redeclare(change, rule) {
    if (!rule.failed) {
      change.rules.add(rule);
      change.removeRuleIds.add(rule.id);
    }
  }

  #declare(rule) {
    const condition = {
      regexFilter: rule.redirect.regexFilter,
      isUrlFilterCaseSensitive: true,
      domainType: 'thirdParty',
      requestDomains: [...rule.requestDomains],
    };
    if (rule.excludedTopDomains.size > 0) {
      condition.excludedTopDomains = [...rule.excludedTopDomains];
    }
    return {
      id: rule.id,
      priority: this.#priority,
      action: {
        type: 'redirect',
        redirect: { regexSubstitution: rule.redirect.regexSubstitution },
      },
      condition,
    };
  }

  #apply({ removeRuleIds, rules }) {
    if (removeRuleIds.size === 0 && rules.size === 0) {
      return this.#queue;
    }
    const update = {
      removeRuleIds: [...removeRuleIds],
      additions: Array.from(rules, (rule) => ({
        rule,
        declaration: this.#declare(rule),
      })),
    };
    this.#queue = this.#queue.then(() => this.#update(update));
    return this.#queue;
  }

  async #update({ removeRuleIds, additions }) {
    const ownIds = removeRuleIds.filter((id) => this.#declaredIds.has(id));
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: ownIds,
        addRules: additions.map(({ declaration }) =>
          this.#topDomainsSupported
            ? declaration
            : withoutTopDomains(declaration),
        ),
      });
      for (const id of ownIds) {
        this.#declaredIds.delete(id);
      }
      for (const { rule, declaration } of additions) {
        rule.enforcedDomains = new Set(declaration.condition.requestDomains);
        this.#declaredIds.add(rule.id);
      }
    } catch (e) {
      if (additions.length === 0) {
        logger.warn('[TokenRules] Failed to remove session rules', e);
      } else if (
        this.#topDomainsSupported &&
        /excludedTopDomains/.test(e?.message)
      ) {
        this.#topDomainsSupported = false;
        await this.#update({ removeRuleIds, additions });
      } else if (additions.length > 1 || ownIds.length > 0) {
        // a single invalid rule rejects the whole update, removals included
        await this.#update({ removeRuleIds, additions: [] });
        for (const addition of additions) {
          await this.#update({ removeRuleIds: [], additions: [addition] });
        }
      } else {
        const [{ rule }] = additions;
        rule.failed = true;
        rule.enforcedDomains = new Set();
        logger.warn('[TokenRules] Failed to add session rule', e);
      }
    }
  }
}

// Approximation for browsers without support for topDomains: requests coming
// from a third-party frame of an excluded site will still be modified.
function withoutTopDomains(rule) {
  const { excludedTopDomains, ...condition } = rule.condition;
  if (!excludedTopDomains) {
    return rule;
  }
  return {
    ...rule,
    condition: { ...condition, excludedInitiatorDomains: excludedTopDomains },
  };
}
