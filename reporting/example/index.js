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
import './setup.js';
// Must stay above the src/ import: Logger binds console.* in its constructor.
import { attachConsoleSink } from './e2e/console-capture.js';
import { UrlReporter, RequestReporter, setLogLevel } from '../src/index.js';
import { createStorage, createTrustedClock } from './storage.js';
import E2EBridge, {
  createCommands,
  pipeJobEventsToHub,
} from './e2e/control.js';

(chrome.action || chrome.browserAction).onClicked.addListener(() => {
  chrome.tabs.create({
    active: true,
    url: chrome.runtime.getURL('inspector/index.html'),
  });
});

setLogLevel('debug');

const bridge = new E2EBridge({ hubUrl: 'ws://127.0.0.1:7878/ws' });
attachConsoleSink((level, text) => bridge.captureConsole(level, text));

const trustedClock = createTrustedClock();

// Stubbed: an end-to-end run exercises message construction, not quorum itself.
const quorumControl = {
  mode: 'always',
  setMode(mode) {
    if (!['always', 'never'].includes(mode)) {
      throw new Error(`unsupported quorum mode: ${mode}`);
    }
    this.mode = mode;
  },
  describe() {
    return { mode: this.mode, real: false };
  },
  verdict() {
    return this.mode === 'always';
  },
};

const communication = {
  send(msg) {
    bridge.captureMessage('url-reporter', msg);
    console.log('[DRY-RUN] send message:', msg);
  },
  sendInstant(msg) {
    const result = quorumControl.verdict();
    bridge.captureMessage('quorum', msg, { stubbedResult: result });
    console.warn('[Communication instant]', msg);
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ result }),
    });
  },
  trustedClock,
};

const config = {
  url: {
    ALLOWED_COUNTRY_CODES: ['de'],
    PATTERNS_URL:
      'https://cdn2.ghostery.com/staging-patterns/wtm-chrome-desktop/patterns.json',
    CONFIG_URL: 'https://api.ghostery.net/api/v1/config',
  },
  request: {
    configUrl: 'https://cdn.ghostery.com/antitracking/config.json',
    remoteWhitelistUrl: 'https://cdn.ghostery.com/antitracking/whitelist/2',
    localWhitelistUrl: '/base/assets/request',
  },
};

function connectDatabase(namespace) {
  return createStorage(namespace);
}

// The reporter decides which tokens to replace and which cookies to remove,
// but the extension applies the rules: ids, budgets and the kind of rules
// are its own business. Dynamic rules outlive the browser session, so a
// request is modified in the first one after a restart, too.
const TOKEN_RULE_IDS = { start: 10000, end: 10450 };
const COOKIE_RULE_IDS = { start: 11000, end: 12000 };

function isWithin({ start, end }, id) {
  return id >= start && id < end;
}
// Where the user of a host extension paused it, for example. The reporter
// has to hear of them twice: it asks for every request, and rules are in
// place before a request is made.
const unmodifiedSites = new Set();

const urlReporter = new UrlReporter({
  config: config.url,
  storage: connectDatabase('urlreporter'),
  connectDatabase,
  communication,
});

const requestReporter = new RequestReporter(config.request, {
  isRequestAllowed: (state) => unmodifiedSites.has(state.tabUrlParts?.hostname),
  // Firefox modifies requests in its blocking webRequest listeners instead
  dnr: chrome.declarativeNetRequest && {
    tokenIds: TOKEN_RULE_IDS,
    cookieIds: COOKIE_RULE_IDS,
    get: () => chrome.declarativeNetRequest.getDynamicRules(),
    update: (change) => chrome.declarativeNetRequest.updateDynamicRules(change),
    excludedTopDomains: () => unmodifiedSites,
  },
  onTrackerInteraction: (kind, state) => {
    if (kind === 'observed') {
      return;
    }
    // without the query: on real sites it carries the tokens
    const details = {
      kind,
      tracker: state.urlParts.hostname,
      site: state.tabUrlParts?.hostname,
    };
    bridge.captureEvent('tracker-interaction', details);
    console.log('[tracker-interaction]', details);
  },
  onMessageReady: (msg) => {
    bridge.captureMessage('request-reporter', msg);
    console.log('[DRY-RUN] request-reporter message ready:', msg);
  },
  countryProvider: urlReporter.countryProvider,
  trustedClock,
});

// Tells which rule the browser applied to which request. Needs the
// declarativeNetRequestFeedback permission and an unpacked extension.
chrome.declarativeNetRequest?.onRuleMatchedDebug?.addListener(
  ({ request, rule }) => {
    const details = {
      ruleId: rule.ruleId,
      rulesetId: rule.rulesetId,
      isTokenRule:
        rule.rulesetId === '_dynamic' && isWithin(TOKEN_RULE_IDS, rule.ruleId),
      isCookieRule:
        rule.rulesetId === '_dynamic' && isWithin(COOKIE_RULE_IDS, rule.ruleId),
      url: request.url.split(/[?;#]/)[0],
      type: request.type,
      tabId: request.tabId,
    };
    bridge.captureEvent('rule-matched', details);
    console.log('[rule-matched]', details);
  },
);

pipeJobEventsToHub(urlReporter.jobScheduler, bridge);
bridge.registerCommands(
  createCommands({
    urlReporter,
    requestReporter,
    quorumControl,
    bridge,
    unmodifiedSites,
  }),
);
bridge.connect();

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'mousedown') {
    requestReporter.recordClick(
      request.event,
      request.context,
      request.href,
      sender,
    );
  } else if (request.action === 'debug') {
    (async () => {
      const tabs = await chrome.tabs.query({});
      // pages are found by the document they belong to
      const frames = await Promise.all(
        tabs.map((tab) =>
          chrome.webNavigation
            .getFrame({ tabId: tab.id, frameId: 0 })
            .catch(() => null),
        ),
      );

      sendResponse({
        tabs: frames
          .map(
            (frame) =>
              frame?.documentId &&
              requestReporter.pageStore.getPageForRequest({
                documentId: frame.documentId,
              }),
          )
          .filter(Boolean),
      });
    })();

    return true;
  }
});

(async () => {
  await bridge.fetchFromHubWhenOffline();
  await urlReporter.init();
  await requestReporter.init();
})();

globalThis.urlReporter = urlReporter;
globalThis.requestReporter = requestReporter;
globalThis.e2eBridge = bridge;
