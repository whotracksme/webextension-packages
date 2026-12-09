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

import TokenRules from './token-rules.js';
import ChromeStorageMap from '../utils/chrome-storage-map.js';

const TOKEN_RULE_TTL = 7 * 24 * 60 * 60 * 1000;

/**
 * Replaces the tokens that the pipeline finds through TokenRules, where no
 * blocking webRequest API can modify a request.
 */
export default class TokenReplacement {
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
        ttlInMs: TOKEN_RULE_TTL,
      }),
      ...options,
      excludedTopDomains: (requestDomain) => [
        ...(options.excludedTopDomains?.() ?? []),
        ...(config.compatibilityList?.[requestDomain] ?? []),
      ],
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

    const sentPairs = new Set(sent.map((keyValue) => keyValue.join('=')));
    if (keyValues.some((keyValue) => sentPairs.has(keyValue.join('=')))) {
      this.#report('fingerprint-detected', state);
      return;
    }
    state.incrementStat(`token_blocked_placeholder`);
    state.page.counter += 1;
    this.#report('fingerprint-removed', state);
  }
}
