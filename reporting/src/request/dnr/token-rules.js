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

import Rules from './rules.js';

// The 1000 regex rules of an extension are one budget for its dynamic and
// session rules together, which leaves room for 500 rules of the host.
const DEFAULT_MAX_RULES = 450;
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

function toRule({ redirect: { regexFilter, regexSubstitution } }) {
  return {
    action: { type: 'redirect', redirect: { regexSubstitution } },
    condition: { regexFilter, isUrlFilterCaseSensitive: true },
  };
}

function fromRule({ action, condition }, requestDomain) {
  const regexSubstitution = action?.redirect?.regexSubstitution;
  const regexFilter = condition.regexFilter;
  if (!regexSubstitution || !regexFilter) {
    return null;
  }
  return {
    key: ruleKey(requestDomain, regexFilter),
    redirect: { regexFilter, regexSubstitution },
  };
}

/**
 * Each token is turned into a rule, which replaces it under the same key in
 * all following requests to the tracker it was sent to. See Rules for what
 * the host extension has to provide, and for where the rules do not apply.
 */
export default class TokenRules extends Rules {
  #placeHolder;

  constructor({ placeHolder, maxRules = DEFAULT_MAX_RULES, ...options }) {
    super({ ...options, maxRules, toRule, fromRule });
    this.#placeHolder = placeHolder;
  }

  /**
   * To be called for each request that left with tokens that should have
   * been replaced: "topDomain" is the site that it was sent from.
   */
  add(keyValues, { requestDomain, topDomain }) {
    const entries = [];
    for (const keyValue of keyValues) {
      const redirect = buildTokenRedirect(keyValue, this.#placeHolder);
      if (redirect) {
        const key = ruleKey(requestDomain, redirect.regexFilter);
        entries.push({ key, requestDomain, redirect });
      }
    }
    this.addEntries(entries, topDomain);
  }

  /**
   * To be called when values were replaced under these keys although the
   * request should not have been modified.
   *
   * @returns {Promise<boolean>} true if rules of the tracker replace values
   * of the keys
   */
  exempt(keys, { requestDomain, topDomain }) {
    const patterns = keys.map(keyPattern);
    return this.exemptRules({
      requestDomain,
      topDomain,
      matches: ({ redirect }) =>
        patterns.some((pattern) => redirect.regexFilter.startsWith(pattern)),
    });
  }
}
