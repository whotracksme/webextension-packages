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

// Chromium compiles a regex with at most 2KB. Measured in Chromium 150 for
// the two shapes of a token rule: what counts is the number of literal
// characters, no matter which ones.
function exceedsRegexMemoryLimit(regexFilter) {
  const literals = regexFilter.replace(/\\(.)/g, '$1').length;
  return regexFilter.endsWith('([&;#?]|$)') ? literals > 111 : literals > 110;
}

/**
 * In-memory stand-in for the rules of chrome.declarativeNetRequest, with the
 * "get" and "update" that a host extension passes to TokenRules. Like the
 * real API, an update is atomic: a single invalid rule rejects it.
 */
export default class FakeDNR {
  rules = new Map();
  updates = [];
  // condition properties that the simulated browser does not know yet
  unknownConditions = [];
  isRegexValid = () => true;

  get = async () => structuredClone([...this.rules.values()]);

  update = async ({ addRules = [], removeRuleIds = [] }) => {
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
      const { regexFilter } = rule.condition;
      if (regexFilter && !this.isRegexValid(regexFilter)) {
        throw new Error(`Rule with id ${rule.id} has an invalid regexFilter.`);
      }
      if (regexFilter && exceedsRegexMemoryLimit(regexFilter)) {
        throw new Error(
          `Rule with id ${rule.id} was skipped as the "regexFilter" value exceeded the 2KB memory limit when compiled.`,
        );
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
  // The top domain is the site in the address bar, in whichever frame the
  // request was made.
  redirectOnce(url, { topDomain = '' } = {}) {
    const { hostname } = new URL(url);
    for (const { action, condition } of this.rules.values()) {
      if (
        !action.redirect?.regexSubstitution ||
        !matchesDomain(hostname, condition.requestDomains || []) ||
        matchesDomain(topDomain, condition.excludedTopDomains || [])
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
