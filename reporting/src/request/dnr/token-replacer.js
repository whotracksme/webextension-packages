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
import ChromeStorageMap from '../utils/chrome-storage-map.js';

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

function toEntry(requestDomain, { regexFilter, regexSubstitution }) {
  return {
    key: `${requestDomain} ${regexFilter}`,
    requestDomain,
    action: { type: 'redirect', redirect: { regexSubstitution } },
    condition: { regexFilter, isUrlFilterCaseSensitive: true },
  };
}

function fromRule({ action, condition }, requestDomain) {
  const regexSubstitution = action?.redirect?.regexSubstitution;
  const { regexFilter } = condition;
  return regexSubstitution && regexFilter
    ? toEntry(requestDomain, { regexFilter, regexSubstitution })
    : null;
}

/**
 * Each token is turned into a rule, which replaces it under the same key in
 * all following requests to the tracker it was sent to. See Rules for what
 * the host extension has to provide, and for where the rules do not apply.
 */
export class TokenRules extends Rules {
  #placeHolder;

  constructor({ placeHolder, maxRules = DEFAULT_MAX_RULES, ...options }) {
    super({ ...options, maxRules, fromRule });
    this.#placeHolder = placeHolder;
  }

  /**
   * To be called for each request that left with tokens that should have
   * been replaced: "topDomain" is the site that it was sent from.
   */
  add(keyValues, { requestDomain, topDomain }) {
    const entries = keyValues
      .map((keyValue) => buildTokenRedirect(keyValue, this.#placeHolder))
      .filter(Boolean)
      .map((redirect) => toEntry(requestDomain, redirect));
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
      matches: ({ condition }) =>
        patterns.some((pattern) => condition.regexFilter.startsWith(pattern)),
    });
  }
}

/**
 * Replaces the tokens that the pipeline finds through TokenRules, where no
 * blocking webRequest API can modify a request.
 */
export default class TokenReplacer {
  #config;
  #report;
  // requestId -> "key=value" -> [key, value]
  #tokensToReplace = new Map();

  constructor(options, { config, report }) {
    this.#config = config;
    this.#report = report;
    this.rules = new TokenRules({
      placeHolder: config.placeHolder,
      lastUsed: new ChromeStorageMap({
        sessionApi: chrome.storage.local,
        storageKey: 'wtm-request-reporting:token-rules:last-used',
      }),
      ...options,
    });
  }

  // To be called from onBeforeRequest. Each rule redirects the request once,
  // and it comes back here with the tokens that are left.
  collect(state) {
    const tokens = this.#tokensToReplace.get(state.requestId) || new Map();
    for (const keyValue of state.badTokens) {
      tokens.set(keyValue.join('='), keyValue);
    }
    this.#tokensToReplace.set(state.requestId, tokens);
  }

  forget(requestId) {
    this.#tokensToReplace.delete(requestId);
  }

  // To be called from onBeforeSendHeaders. Rules replace tokens after
  // onBeforeRequest has seen the request, so only here it is known what was
  // sent. Requests that the host extension blocked do not get this far, and
  // thus do not use up rules.
  sync(state) {
    const tokens = this.#tokensToReplace.get(state.requestId);
    this.forget(state.requestId);
    const placeHolder = this.#config.placeHolder;
    if (!tokens && !state.url.includes(`=${placeHolder}`)) {
      return;
    }
    const sent = state.urlParts.extractKeyValues().params;
    const context = {
      requestDomain: state.urlParts.generalDomain,
      topDomain: state.tabUrlParts.hostname,
    };
    const replacedKeys = sent
      .filter(([, value]) => value === placeHolder)
      .map(([key]) => key);

    // Nothing from private tabs, neither tokens nor sites: the host extension
    // may keep the rules on disk
    if (!tokens) {
      // The pipeline did not ask for it: the rules have to leave this site alone
      if (!state.isPrivate) {
        this.rules.exempt(replacedKeys, context).then((wasReplaced) => {
          if (wasReplaced) {
            this.#report('fingerprint-removed', state);
          }
        });
      }
      return;
    }

    const keyValues = [...tokens.values()];
    if (!state.isPrivate) {
      this.rules.add(keyValues, context);
      const askedKeys = new Set(keyValues.map(([key]) => key));
      this.rules.exempt(
        replacedKeys.filter((key) => !askedKeys.has(key)),
        context,
      );
    }

    if (sent.some((keyValue) => tokens.has(keyValue.join('=')))) {
      this.#report('fingerprint-detected', state);
      return;
    }
    state.incrementStat(`token_blocked_placeholder`);
    state.page.counter += 1;
    this.#report('fingerprint-removed', state);
  }
}
