/**
 * WhoTracks.Me
 * https://ghostery.com/whotracksme
 *
 * Copyright 2017-present Ghostery GmbH. All rights reserved.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0
 */

function matchesDomain(hostname, domains) {
  return domains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
}

/**
 * In-memory stand-in for the session rules of chrome.declarativeNetRequest.
 * Like the real API, an update is atomic: a single invalid rule rejects it.
 */
export default class FakeDNR {
  rules = new Map();
  updates = [];
  // condition properties that the simulated browser does not know yet
  unknownConditions = [];
  isRegexValid = () => true;

  getSessionRules = async () => structuredClone([...this.rules.values()]);

  updateSessionRules = async ({ addRules = [], removeRuleIds = [] }) => {
    this.updates.push(structuredClone({ addRules, removeRuleIds }));
    const rules = new Map(this.rules);
    for (const id of removeRuleIds) {
      rules.delete(id);
    }
    for (const rule of addRules) {
      for (const property of this.unknownConditions) {
        if (property in rule.condition) {
          throw new TypeError(`Unexpected property: '${property}'.`);
        }
      }
      if (!this.isRegexValid(rule.condition.regexFilter)) {
        throw new Error(`Rule with id ${rule.id} has an invalid regexFilter.`);
      }
      if (rules.has(rule.id)) {
        throw new Error(`Rule with id ${rule.id} does not have a unique ID.`);
      }
      rules.set(rule.id, structuredClone(rule));
    }
    this.rules = rules;
  };

  // Follows the redirects that the rules would trigger for a sub-resource.
  redirect(url, options) {
    const next = this.redirectOnce(url, options);
    return next === url ? url : this.redirect(next, options);
  }

  // Like the browser, a single redirect applies one rule to its first match.
  redirectOnce(url, { topDomain } = {}) {
    const { hostname } = new URL(url);
    for (const { action, condition } of this.rules.values()) {
      if (
        !matchesDomain(hostname, condition.requestDomains) ||
        matchesDomain(topDomain || '', condition.excludedTopDomains || []) ||
        matchesDomain(topDomain || '', condition.excludedInitiatorDomains || [])
      ) {
        continue;
      }
      const regex = new RegExp(condition.regexFilter);
      if (regex.test(url)) {
        const substitution = action.redirect.regexSubstitution
          .replace(/\$/g, '$$$$')
          .replace(/\\(\\|\d)/g, (_, c) => (c === '\\' ? '\\' : `$${c}`));
        return url.replace(regex, substitution);
      }
    }
    return url;
  }
}
