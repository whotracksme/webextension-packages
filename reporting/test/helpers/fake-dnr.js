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

// Like the browser, a rule that names no resource types is for all but
// main frames.
function matchesCondition(condition, hostname, topDomain, type) {
  const excludedTypes = condition.excludedResourceTypes ?? ['main_frame'];
  return (
    (condition.resourceTypes?.includes(type) ??
      !excludedTypes.includes(type)) &&
    matchesDomain(hostname, condition.requestDomains || []) &&
    !matchesDomain(hostname, condition.excludedRequestDomains || []) &&
    !matchesDomain(topDomain, condition.excludedTopDomains || [])
  );
}

// Chromium compiles a regex with at most 2KB. Measured in Chromium 150 for
// the two shapes of a token rule: what counts is the number of literal
// characters, no matter which ones.
function exceedsRegexMemoryLimit(regexFilter) {
  const literals = regexFilter.replace(/\\(.)/g, '$1').length;
  return regexFilter.endsWith('([&;#?]|$)') ? literals > 111 : literals > 110;
}

export default class FakeDNR {
  rules = new Map();
  updates = [];
  isRegexValid = () => true;

  get = async () => structuredClone([...this.rules.values()]);

  // Like the real API, a single invalid rule rejects the whole update.
  update = async ({ addRules = [], removeRuleIds = [] }) => {
    this.updates.push(structuredClone({ addRules, removeRuleIds }));
    const rules = new Map(this.rules);
    for (const id of removeRuleIds) {
      rules.delete(id);
    }
    for (const rule of addRules) {
      const { regexFilter } = rule.condition;
      if (regexFilter && !this.isRegexValid(regexFilter)) {
        throw new Error(`Rule with id ${rule.id} has an invalid regexFilter.`);
      }
      if (regexFilter && exceedsRegexMemoryLimit(regexFilter)) {
        throw new Error(`Rule with id ${rule.id} exceeds the 2KB regex limit.`);
      }
      if (rules.has(rule.id)) {
        throw new Error(`Rule with id ${rule.id} does not have a unique ID.`);
      }
      rules.set(rule.id, structuredClone(rule));
    }
    this.rules = rules;
  };

  redirect(url, options) {
    const next = this.redirectOnce(url, options);
    return next === url ? url : this.redirect(next, options);
  }

  // Like the browser, a single redirect applies one rule to its first match.
  redirectOnce(url, { topDomain = '' } = {}) {
    const { hostname } = new URL(url);
    for (const { action, condition } of this.rules.values()) {
      if (
        !action.redirect?.regexSubstitution ||
        !matchesCondition(condition, hostname, topDomain)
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

  // What the rules leave of the headers of a request, or of those of its
  // answer if it has "responseHeaders".
  headers({ url, type, requestHeaders, responseHeaders }, topDomain = '') {
    const of = responseHeaders ? 'responseHeaders' : 'requestHeaders';
    const headers = responseHeaders ?? requestHeaders;
    const { hostname } = new URL(url);
    const removed = new Set();
    for (const { action, condition } of this.rules.values()) {
      if (
        action.type === 'modifyHeaders' &&
        matchesCondition(condition, hostname, topDomain, type)
      ) {
        for (const { header, operation } of action[of] || []) {
          if (operation === 'remove') {
            removed.add(header.toLowerCase());
          }
        }
      }
    }
    return headers.filter(({ name }) => !removed.has(name.toLowerCase()));
  }
}
