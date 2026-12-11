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

// Of the 5000 dynamic rules of an extension that may modify requests, which
// leaves most of them to the token rules and to the host.
const DEFAULT_MAX_RULES = 1000;
const EXEMPTION_TTL = 2 * 60 * 1000;

const REMOVE_COOKIES = {
  type: 'modifyHeaders',
  requestHeaders: [{ header: 'cookie', operation: 'remove' }],
  responseHeaders: [{ header: 'set-cookie', operation: 'remove' }],
};
// Only where the pipeline decides: it skips main frames, and its listeners
// are not told about WebSockets
const SEEN_BY_PIPELINE = {
  excludedResourceTypes: ['main_frame', 'websocket'],
};

function toEntry(requestDomain) {
  return {
    key: requestDomain,
    requestDomain,
    action: REMOVE_COOKIES,
    condition: SEEN_BY_PIPELINE,
  };
}

function fromRule({ action }, requestDomain) {
  return action?.type === 'modifyHeaders' ? toEntry(requestDomain) : null;
}

/**
 * Removes the cookies that the pipeline wants gone, where no blocking
 * webRequest API can modify a request: each third party whose cookies should
 * have been removed gets a rule, which removes them from all following
 * requests to it, and from the answers. See Rules for what the host extension
 * has to provide, and for where the rules do not apply.
 *
 * The pipeline sees the headers as they were before any rule. What it decides
 * about them is therefore kept until a later event of the request shows what
 * was left of them: from the difference, the rules learn.
 *
 * The pipeline decides request by request, while a rule is for all requests
 * of a site to a third party. Once a rule had to leave a site alone, it stays
 * off it until the pipeline wanted no cookie kept there for a while:
 * otherwise, the rule would change with every other request.
 */
export default class CookieRemover {
  #report;
  // requestId -> what the pipeline decided about the headers on their way
  #expected = new Map();
  // "site:third party", for as long as the cookies are left alone there
  #exempted = new ChromeStorageMap({
    storageKey: 'wtm-request-reporting:cookie-remover:exempted',
    ttlInMs: EXEMPTION_TTL,
  });

  constructor(
    { maxRules = DEFAULT_MAX_RULES, ...options },
    { config, report },
  ) {
    this.#report = report;
    this.ready = this.#exempted.isReady;
    this.rules = new Rules({
      lastUsed: new ChromeStorageMap({
        sessionApi: chrome.storage.local,
        storageKey: 'wtm-request-reporting:cookie-rules:last-used',
      }),
      ...options,
      maxRules,
      fromRule,
      // a rule is for all hosts of a third party, the pipeline may keep the
      // cookies of some, or of all
      excludedRequestDomains: (requestDomain) =>
        (config.cookieWhitelist ?? []).filter((domain) =>
          `.${domain}`.endsWith(`.${requestDomain}`),
        ),
    });
  }

  // To be called from onBeforeSendHeaders for the cookies of a request, and
  // from onHeadersReceived for those of its answer.
  expect(state, shouldBeRemoved) {
    const [header, value] =
      state.statusCode === undefined
        ? ['cookie', state.getRequestHeader('Cookie')]
        : ['set-cookie', state.getResponseHeader('Set-Cookie')];
    if (value) {
      this.#expected.set(state.requestId, { header, state, shouldBeRemoved });
    }
  }

  forget(requestId) {
    this.#expected.delete(requestId);
  }

  // To be called from onSendHeaders for what was left of a request, and from
  // onBeforeRedirect and onResponseStarted for what was left of its answer.
  sync({ requestId, statusCode, requestHeaders, responseHeaders }) {
    const [header, headers] =
      statusCode === undefined
        ? ['cookie', requestHeaders]
        : ['set-cookie', responseHeaders];
    const expected = this.#expected.get(requestId);
    if (expected?.header !== header) {
      return;
    }
    this.forget(requestId);
    if (!headers) {
      return;
    }
    const { state, shouldBeRemoved } = expected;
    const wasRemoved = !headers.some(
      ({ name }) => name.toLowerCase() === header,
    );
    const requestDomain = state.urlParts.generalDomain;
    const topDomain = state.tabUrlParts.hostname;
    const exemption = `${topDomain}:${requestDomain}`;

    // Nothing from private tabs, neither third parties nor sites: the host
    // extension may keep the rules on disk
    if (!shouldBeRemoved) {
      if (state.isPrivate) {
        return;
      }
      if (wasRemoved) {
        this.rules.exemptRules({ requestDomain, topDomain });
      }
      if (wasRemoved || this.#exempted.has(exemption)) {
        this.#exempted.set(exemption, true);
      }
      return;
    }
    if (!state.isPrivate && !this.#exempted.has(exemption)) {
      this.rules.addEntries([toEntry(requestDomain)], topDomain);
    }

    if (!wasRemoved) {
      this.#report('cookie-detected', state);
      return;
    }
    if (header === 'cookie') {
      state.incrementStat('cookie_blocked');
      state.incrementStat('cookie_block_tp1');
    } else {
      state.incrementStat('set_cookie_blocked');
    }
    state.page.counter += 1;
    this.#report('cookie-removed', state);
  }
}
