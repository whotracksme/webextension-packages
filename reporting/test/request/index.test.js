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

import chrome from 'sinon-chrome';
import sinon from 'sinon';
import { expect } from 'chai';
import EventEmitter from 'node:events';
import { IDBFactory } from 'fake-indexeddb';

import {
  downloadScenarios,
  playScenario,
  playSnapshotScenario,
  recordSnapshot,
  readSnapshot,
} from '../helpers/scenarios.js';
import { base64ToArrayBuffer } from '../helpers/fetch-mock.js';
import FakeDNR from '../helpers/fake-dnr.js';
import testPages from './test-pages.js';

import { setLogLevel } from '../../src/logger.js';
import { truncatedHash } from '../../src/md5.js';
import RequestReporter from '../../src/request/index.js';

const config = {
  configUrl: 'config',
  remoteWhitelistUrl: 'whitelist',
  localWhitelistUrl: 'local',
};

const SCENARIO_RELEASE = '2026-12-16';

// What the recordings of that release were made with, as listed in its
// browser_<name>.json files.
const BROWSERS = {
  chrome: {
    permissions: [],
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36',
  },
  firefox: {
    permissions: ['webRequestBlocking'],
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
  },
};

describe('RequestReporter', function () {
  let permissions = [];

  before(function () {
    setLogLevel('error');
    chrome.storage.session = chrome.storage.local;
    globalThis.chrome = chrome;
    const oldFetch = globalThis.fetch;
    sinon.stub(globalThis, 'fetch').callsFake((...args) => {
      const url = args[0];
      if (url.startsWith(config.configUrl)) {
        return Promise.resolve({
          ok: true,
          async json() {
            return {};
          },
        });
      }

      if (url.startsWith(config.remoteWhitelistUrl)) {
        return Promise.resolve({
          ok: true,
          async json() {
            return {
              version: '2018-10-11',
              useDiff: false,
            };
          },
          async arrayBuffer() {
            // empty bloom filter
            return base64ToArrayBuffer('AAAAAgrdwUcnN1113w==');
          },
        });
      }

      return oldFetch(...args);
    });
  });

  beforeEach(function () {
    chrome.flush();
    chrome.storage.session.get.yields({});
    chrome.storage.local.get.yields({});
    chrome.runtime.getManifest.returns({ permissions });
    chrome.tabs.query.returns([]);
  });

  after(function () {
    chrome.flush();
    delete globalThis.chrome;
    globalThis.fetch.restore();
    setLogLevel('info');
  });

  it('flags a page served from a local IP, also during startup', async function () {
    globalThis.indexedDB = new IDBFactory();
    const clock = sinon.useFakeTimers({ shouldAdvanceTime: true });
    const reporter = new RequestReporter(config, {
      onMessageReady: () => {},
      trustedClock: {
        getTimeAsYYYYMMDD: () => '',
        getTimeAsYYYYMMDDHH: () => '',
      },
      countryProvider: { getSafeCountryCode: () => 'en' },
    });
    try {
      chrome.webRequest.onCompleted.dispatch({
        requestId: '1',
        tabId: 1,
        frameId: 0,
        type: 'main_frame',
        url: 'http://intranet.test/',
        ip: '10.0.0.1',
      });
      await reporter.init();
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'http://intranet.test/',
      });
      expect(reporter.pageStore.findPageForTab(1).isPrivateServer).to.be.true;
    } finally {
      reporter.unload();
      clock.restore();
      delete globalThis.indexedDB;
    }
  });

  context('when unloaded', function () {
    let clock;
    let reporter;

    function createReporter(options = {}) {
      return new RequestReporter(config, {
        onMessageReady: () => {},
        trustedClock: {
          getTimeAsYYYYMMDD: () => '',
          getTimeAsYYYYMMDDHH: () => '',
        },
        countryProvider: { getSafeCountryCode: () => 'en' },
        ...options,
      });
    }

    // The stats of the page, if page and request were both seen
    function requestThirdParty() {
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'https://site.test/',
      });
      chrome.webRequest.onBeforeRequest.dispatch({
        requestId: '1',
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        type: 'xmlhttprequest',
        method: 'GET',
        url: 'https://third-party.test/api',
      });
      return reporter.pageStore.findPageForTab(1)?.requestStats;
    }

    beforeEach(async function () {
      globalThis.indexedDB = new IDBFactory();
      clock = sinon.useFakeTimers({ shouldAdvanceTime: true });
      reporter = createReporter();
      await reporter.init();
      await reporter.qs_whitelist.initPromise;
    });

    afterEach(function () {
      reporter.unload();
      clock.restore();
      delete globalThis.indexedDB;
    });

    it('stops listening and leaves no timer running', async function () {
      reporter.unload();
      expect(requestThirdParty()).to.be.undefined;

      // what is left are single timers, like the pending write of a map
      await clock.tickAsync(60 * 1000);
      expect(clock.countTimers()).to.equal(0);
    });

    it('listens again once it is initialized again', async function () {
      reporter.unload();
      await reporter.init();
      expect(requestThirdParty()).to.have.keys(['third-party.test']);
    });

    it('removes the rules of an earlier run without being initialized', async function () {
      const dnr = new FakeDNR();
      const rule = (id) => ({ id, action: { type: 'block' }, condition: {} });
      await dnr.update({ addRules: [rule(7000), rule(8000), rule(9000)] });

      const restarted = createReporter({
        dnr: {
          tokenIds: { start: 7000, end: 7450 },
          cookieIds: { start: 8000, end: 9000 },
          get: dnr.get,
          update: dnr.update,
        },
      });
      await restarted.unload();
      expect([...dnr.rules.keys()]).to.deep.equal([9000]);
    });
  });

  context('with pre-recorded events', function () {
    let reporter;
    let clock;
    let dryRunMode;
    let dnrOptions;
    // only used by the reporter where it gets "dnrOptions"
    const dnr = new FakeDNR();
    const communicationEmitter = new EventEmitter();

    beforeEach(async function () {
      globalThis.indexedDB = new IDBFactory();
      clock = sinon.useFakeTimers({ shouldAdvanceTime: true });
      const trustedClock = {
        getTimeAsYYYYMMDD() {
          return '';
        },
        getTimeAsYYYYMMDDHH() {
          return '';
        },
      };
      communicationEmitter.removeAllListeners();
      reporter = new RequestReporter(config, {
        onMessageReady: (msg) => {
          communicationEmitter.emit('send', msg);
        },
        trustedClock,
        countryProvider: { getSafeCountryCode: () => 'en' },
        dryRunMode,
        dnr: dnrOptions,
      });
      await reporter.init();
      await reporter.qs_whitelist.initPromise;
      // the tab in which tests commit pages by hand
      chrome.tabs.onCreated.dispatch({ id: 1, incognito: false });
    });

    afterEach(function () {
      reporter.unload();
      reporter = undefined;
      clock.restore();
      delete globalThis.indexedDB;
    });

    // A request is sent with a cookie, and answered with one. Like in
    // Chromium: listeners see the headers before the rules, and what these
    // left of them only in a later event, which is another one for a redirect.
    function exchangeCookies(request, topDomain, statusCode = 200) {
      const sending = {
        ...request,
        requestHeaders: [{ name: 'Cookie', value: 'uid=0123456789' }],
      };
      const answer = {
        ...request,
        statusCode,
        responseHeaders: [{ name: 'Set-Cookie', value: 'uid=0123456789' }],
      };
      const answered =
        statusCode === 200 ? 'onResponseStarted' : 'onBeforeRedirect';

      const sent = reporter.onBeforeSendHeaders({ ...sending });
      const leftOfRequest = dnr.headers(sending, topDomain);
      chrome.webRequest.onSendHeaders.dispatch({
        ...sending,
        requestHeaders: leftOfRequest,
      });
      const received = reporter.onHeadersReceived({ ...answer });
      const leftOfResponse = dnr.headers(answer, topDomain);
      chrome.webRequest[answered].dispatch({
        ...answer,
        responseHeaders: leftOfResponse,
      });
      return { sent, received, leftOfRequest, leftOfResponse };
    }

    function exchangeCookiesWithThirdParty(site = 'site.test', statusCode) {
      // The fake clock starts at 0, where a third party that was never
      // visited looks like one visited just now, which keeps its cookies.
      clock.setSystemTime(new Date('2026-01-01'));
      const interactions = [];
      reporter.onTrackerInteraction = (event) => interactions.push(event);
      const documentId = `DOC_${site}`;
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId,
        url: `https://${site}/`,
      });
      const request = {
        requestId: '1',
        tabId: 1,
        frameId: 0,
        documentId,
        type: 'xmlhttprequest',
        url: 'https://third-party.test/api',
      };
      const exchange = exchangeCookies(request, site, statusCode);
      const page = reporter.pageStore.getPageForRequest({ ...request });
      return {
        ...exchange,
        interactions,
        page,
        stats: page.requestStats['third-party.test'],
      };
    }

    function visitSnapshotOn(site) {
      const interactions = [];
      reporter.onTrackerInteraction = (event) => interactions.push(event);
      playSnapshotScenario(chrome, '0001', {
        rewriteUrls: { 'onet.pl': site },
        documentIdPrefix: `${site}-`,
      });
      return interactions;
    }

    it('notes the sites of main frames for the detection of OAuth', function () {
      playSnapshotScenario(chrome, '0001');
      expect(reporter.oAuthDetector.siteActivity.get('www.onet.pl')).to.be.a(
        'number',
      );
    });

    it('keeps cookies for a site the user opened from the current one', function () {
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'https://source.test/',
      });
      chrome.webRequest.onBeforeSendHeaders.dispatch({
        requestId: '1',
        tabId: 2,
        frameId: 0,
        type: 'main_frame',
        url: 'https://visited.test/',
        requestHeaders: [{ name: 'Referer', value: 'https://source.test/' }],
      });

      chrome.webRequest.onBeforeSendHeaders.dispatch({
        requestId: '2',
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        type: 'xmlhttprequest',
        url: 'https://visited.test/api',
        requestHeaders: [{ name: 'Cookie', value: 'session=0123456789' }],
      });

      const { requestStats } = reporter.pageStore.findPageForTab(1);
      expect(requestStats['visited.test']).to.include({
        cookie_allow_trust: 1,
      });
    });

    for (const [browser, { permissions: granted, userAgent }] of Object.entries(
      BROWSERS,
    )) {
      context(`from ${browser}`, function () {
        let userAgentStub;

        // has to be in place before the reporter gets created
        before(function () {
          permissions = granted;
          userAgentStub = sinon
            .stub(globalThis.navigator, 'userAgent')
            .value(userAgent);
        });

        // Every context below is named after the scenario it replays. Getting
        // them here keeps the downloads out of the tests, where the clock is
        // a fake one and the time limit is that of a test.
        before(async function () {
          this.timeout(60000);
          await downloadScenarios({
            scenarioRelease: SCENARIO_RELEASE,
            scenarioNames: this.test.parent.suites.map(({ title }) => title),
            browser,
          });
        });

        after(function () {
          permissions = [];
          userAgentStub.restore();
        });

        function play(scenarioName) {
          return playScenario(chrome, {
            scenarioName,
            scenarioRelease: SCENARIO_RELEASE,
            browser,
          });
        }

        context('0001-empty-page', function () {
          it('detects no 3rd parties', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            expect(reporter.pageStore.checkIfEmpty()).to.be.false;
            expect(seenTabIds).to.have.property('size', 1);
            const tabId = seenTabIds.values().next().value;
            const tab = reporter.pageStore.findPageForTab(tabId);
            expect(tab.requestStats).to.be.empty;
          });
        });

        context('0002-3rd-party', function () {
          it('detects 3rd parties', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            expect(reporter.pageStore.checkIfEmpty()).to.be.false;
            expect(seenTabIds).to.have.property('size', 1);
            const tabId = seenTabIds.values().next().value;
            const tab = reporter.pageStore.findPageForTab(tabId);
            expect(tab.requestStats).to.have.keys(['script.localhost']);
          });

          it('reports 3rd parties', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            const eventPromise = new Promise((resolve) =>
              communicationEmitter.once('send', resolve),
            );
            // force stage all pages
            seenTabIds.forEach((tabId) =>
              chrome.tabs.onRemoved.dispatch(tabId),
            );
            await reporter.pageStore.flush();
            await clock.runToLast();
            const event = await eventPromise;
            expect(event).to.deep.include({
              action: 'wtm.attrack.tp_events',
            });
            expect(event.payload.data[0].tps).to.have.keys([
              'script.localhost',
            ]);
          });
        });

        context('0003-prefetch', function () {
          it('reports prefetched 3rd parties', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            const eventPromise = new Promise((resolve) =>
              communicationEmitter.once('send', resolve),
            );
            // force stage all pages
            seenTabIds.forEach((tabId) =>
              chrome.tabs.onRemoved.dispatch(tabId),
            );
            await reporter.pageStore.flush();
            await clock.runToLast();
            const event = await eventPromise;
            expect(event).to.deep.include({
              action: 'wtm.attrack.tp_events',
            });
            expect(event.payload.data[0].tps).to.have.keys([
              'subdomain.localhost',
            ]);
          });
        });

        context('0004-ping', function () {
          if (browser === 'firefox') {
            // Firefox sends pings only once the user has turned on
            // "browser.send_pings".
            it('reports no 3rd parties, as no ping gets sent', async function () {
              const events = [];
              communicationEmitter.on('send', (msg) => {
                if (msg.action === 'wtm.attrack.tp_events') {
                  events.push(msg);
                }
              });
              const { seenTabIds } = await play(this.test.parent.title);
              await clock.runToLast();
              expect(reporter.pageStore.checkIfEmpty()).to.be.false;
              seenTabIds.forEach((tabId) =>
                chrome.tabs.onRemoved.dispatch(tabId),
              );
              await reporter.pageStore.flush();
              await clock.runToLast();
              expect(events).to.be.empty;
            });
            return;
          }

          it('reports pings', async function () {
            // The ping fires from the first document (path "/") during
            // navigation to the second (path "/result"), so correct
            // documentId attribution puts ping.localhost on the source
            // page's tp_events. The `next` page, if it emits at all,
            // must not carry the ping. We collect tp_events across the
            // whole run because the source page is held at nav time and
            // its timer fires inside the first runToLast — earlier than
            // a `.once('send')` listener set up after it would catch.
            const events = [];
            communicationEmitter.on('send', (msg) => {
              if (msg.action === 'wtm.attrack.tp_events') {
                events.push(msg);
              }
            });
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            // force stage all pages
            seenTabIds.forEach((tabId) =>
              chrome.tabs.onRemoved.dispatch(tabId),
            );
            await reporter.pageStore.flush();
            await clock.runToLast();
            const sourcePathHash = truncatedHash('/');
            const successorPathHash = truncatedHash('/result');
            const sourceEvent = events.find(
              (e) => e.payload.data[0].path === sourcePathHash,
            );
            const successorEvent = events.find(
              (e) => e.payload.data[0].path === successorPathHash,
            );
            expect(sourceEvent, 'source page tp_events must fire').to.exist;
            expect(Object.keys(sourceEvent.payload.data[0].tps)).to.include(
              'ping.localhost',
            );
            // The /result page has no third parties of its own; if it
            // emits at all, it must not carry the source's ping.
            if (successorEvent) {
              expect(
                Object.keys(successorEvent.payload.data[0].tps),
              ).to.not.include('ping.localhost');
            }
          });
        });

        context('0005-preload', function () {
          it('reports 3rd parties', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            const eventPromise = new Promise((resolve) =>
              communicationEmitter.once('send', resolve),
            );
            // force stage all pages
            seenTabIds.forEach((tabId) =>
              chrome.tabs.onRemoved.dispatch(tabId),
            );
            await reporter.pageStore.flush();
            await clock.runToLast();
            const event = await eventPromise;
            expect(event).to.deep.include({
              action: 'wtm.attrack.tp_events',
            });
            expect(event.payload.data[0].tps).to.have.keys([
              'preload.localhost',
            ]);
          });
        });

        context('0006-preconnect', function () {
          it('does not attribute preconnect hints as 3rd parties', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            expect(reporter.pageStore.checkIfEmpty()).to.be.false;
            expect(seenTabIds).to.have.property('size', 1);
            const tabId = seenTabIds.values().next().value;
            const tab = reporter.pageStore.findPageForTab(tabId);
            // preconnect opens a socket but fires no webRequest, so no
            // third-party counters should accumulate.
            expect(tab.requestStats).to.be.empty;
          });
        });

        context('0007-prerender', function () {
          it('keeps prerender stats off the visible page', async function () {
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            expect(reporter.pageStore.checkIfEmpty()).to.be.false;
            // The visible localhost:8080 page has no third parties; the
            // prerendered document lives on a separate tab and is not
            // counted against the one the user is looking at. Firefox
            // does not prerender, so there is only the visible page.
            expect(seenTabIds).to.have.property(
              'size',
              browser === 'firefox' ? 1 : 2,
            );
            const visibleTabId = seenTabIds.values().next().value;
            const tab = reporter.pageStore.findPageForTab(visibleTabId);
            expect(tab.requestStats).to.be.empty;
          });
        });

        context('0008-navigation', function () {
          it('reports 3rd parties', async function () {
            // Two main-frame navigations on the same tab; each page's
            // trackers should attribute to its own document. With
            // event-driven emission (flush on SW startup / tab close),
            // both pages are emitted together once we flush; we then
            // look them up by their own hostname.
            const events = [];
            communicationEmitter.on('send', (msg) => {
              if (msg.action === 'wtm.attrack.tp_events') {
                events.push(msg);
              }
            });
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            // force stage all pages
            seenTabIds.forEach((tabId) =>
              chrome.tabs.onRemoved.dispatch(tabId),
            );
            await reporter.pageStore.flush();
            await clock.runToLast();
            const page1Event = events.find((e) =>
              Object.keys(e.payload.data[0].tps).includes('script1.localhost'),
            );
            const page2Event = events.find((e) =>
              Object.keys(e.payload.data[0].tps).includes('script2.localhost'),
            );
            expect(page1Event, 'page1 tp_events must fire').to.exist;
            expect(page2Event, 'page2 tp_events must fire').to.exist;
            // reports should belong to different pages
            expect(page1Event.payload.data[0].hostname).to.not.be.equal(
              page2Event.payload.data[0].hostname,
            );
          });
        });

        context('0009-beacon', function () {
          // Passes only with document-centric attribution. User searches
          // on search.localhost, clicks through to landing.localhost, and
          // the search document fires two beacons to beacon.localhost
          // (click handler + pagehide). Each beacon webRequest carries
          // the search document's documentId, so correct attribution
          // keeps beacon.localhost on search's tp_events. On main the
          // tabId+previous-chain logic misattributes the beacons to a
          // staged-and-dead page and silently drops them.
          it('attributes late beacon to the source document', async function () {
            const events = [];
            communicationEmitter.on('send', (msg) => {
              if (msg.action === 'wtm.attrack.tp_events') {
                events.push(msg);
              }
            });
            const { seenTabIds } = await play(this.test.parent.title);
            await clock.runToLast();
            // Force-stage remaining pages so any held documents flush.
            seenTabIds.forEach((tabId) =>
              chrome.tabs.onRemoved.dispatch(tabId),
            );
            await reporter.pageStore.flush();
            await clock.runToLast();
            const searchHostnameHash = truncatedHash('search.localhost');
            const landingHostnameHash = truncatedHash('landing.localhost');
            const searchEvent = events.find(
              (e) => e.payload.data[0].hostname === searchHostnameHash,
            );
            const landingEvent = events.find(
              (e) => e.payload.data[0].hostname === landingHostnameHash,
            );
            // The beacon originates in the search document; it must land
            // on that document's tp_events, not on the successor.
            expect(searchEvent, 'search page tp_events must fire').to.exist;
            expect(Object.keys(searchEvent.payload.data[0].tps)).to.include(
              'beacon.localhost',
            );
            if (landingEvent) {
              expect(
                Object.keys(landingEvent.payload.data[0].tps),
              ).to.not.include('beacon.localhost');
            }
          });
        });
      });
    }

    context('snapshots', function () {
      this.timeout(10000);

      function cleanupMessage(message) {
        delete message['anti-duplicates'];
        return message;
      }

      async function processRunloopUntil(timeout) {
        const start = Date.now();
        while (true) {
          const now = await clock.runToLast();
          if (now - start > timeout) {
            break;
          }
        }
      }

      for (const snapshotName of ['0001', '0003', '0005']) {
        it(snapshotName, async function () {
          const messages = [];
          communicationEmitter.addListener('send', (message) =>
            messages.push(cleanupMessage(message)),
          );
          playSnapshotScenario(chrome, snapshotName);

          // run twice to allow token telemetry to trigger. The
          // documentIdPrefix makes the replay look like a fresh
          // session so that documentId-keyed tp_events dedupe
          // doesn't suppress its reports.
          playSnapshotScenario(chrome, snapshotName, {
            rewriteUrls: {
              'onet.pl': 'wp.pl',
              'soundcloud.com': 'google.com',
              'nike.com': 'adidas.com',
            },
            documentIdPrefix: 'replay2-',
          });
          await processRunloopUntil(reporter.tokenTelemetry.NEW_ENTRY_MIN_AGE);

          /* eslint-disable no-undef */
          if (
            process.argv.includes('--record-snapshot') ||
            process.env.RECORD_SNAPSHOT
          ) {
            recordSnapshot(snapshotName, messages);
          }
          /* eslint-enable no-undef */

          const snapshot = await readSnapshot(snapshotName);
          expect(messages).to.have.lengthOf(snapshot.length);
          messages.forEach((message, index) => {
            expect(message).to.deep.equal(snapshot[index]);
          });
        });
      }
    });

    context('with blocking webRequest', function () {
      // has to be in place before the reporter gets created
      before(function () {
        permissions = ['webRequestBlocking'];
      });

      after(function () {
        permissions = [];
      });

      it('removes the cookies of third parties', function () {
        const { interactions, sent, received, page, stats } =
          exchangeCookiesWithThirdParty();

        expect(sent.requestHeaders.map(({ name }) => name)).to.not.include(
          'Cookie',
        );
        expect(received.responseHeaders).to.deep.equal([]);
        expect(interactions).to.deep.equal([
          'cookie-removed',
          'cookie-removed',
        ]);
        expect(stats).to.include({
          cookie_blocked: 1,
          cookie_block_tp1: 1,
          set_cookie_blocked: 1,
        });
        expect(page.counter).to.equal(2);
      });

      it('keeps the cookies in dry-run mode for cookies, and only then', async function () {
        await reporter.setDryRunMode({ cookies: true });
        const dryRun = exchangeCookiesWithThirdParty();
        expect(dryRun.sent).to.deep.equal({});
        expect(dryRun.received).to.deep.equal({});
        expect(dryRun.interactions).to.deep.equal([
          'cookie-detected',
          'cookie-detected',
        ]);
        expect(dryRun.page.counter).to.equal(0);

        await reporter.setDryRunMode({ tokens: true });
        const { interactions, sent } = exchangeCookiesWithThirdParty();
        expect(sent.requestHeaders.map(({ name }) => name)).to.not.include(
          'Cookie',
        );
        expect(interactions).to.deep.equal([
          'cookie-removed',
          'cookie-removed',
        ]);
      });

      it('keeps the tokens in dry-run mode for tokens, and only then', async function () {
        visitSnapshotOn('onet.pl');

        await reporter.setDryRunMode({ cookies: true });
        const replaced = visitSnapshotOn('wp.pl');
        expect(replaced).to.include('fingerprint-removed');
        expect(replaced).to.not.include('fingerprint-detected');

        await reporter.setDryRunMode({ tokens: true });
        const dryRun = visitSnapshotOn('interia.pl');
        expect(dryRun).to.include('fingerprint-detected');
        expect(dryRun).to.not.include('fingerprint-removed');
      });
    });

    context('without blocking webRequest', function () {
      const IDS = { start: 7000, end: 7450 };
      const COOKIE_IDS = { start: 8000, end: 9000 };

      // has to be in place before the reporter gets initialized
      before(function () {
        dnrOptions = {
          tokenIds: IDS,
          cookieIds: COOKIE_IDS,
          get: dnr.get,
          update: dnr.update,
        };
      });

      after(function () {
        dnrOptions = undefined;
      });

      beforeEach(function () {
        dnr.rules.clear();
        dnr.updates.length = 0;
      });

      afterEach(function () {
        delete chrome.webRequest.onBeforeRequest.dispatch;
        delete chrome.webRequest.onBeforeSendHeaders.dispatch;
      });

      // Like Chromium: rules redirect a request one rule at a time,
      // listeners see it before each redirect, and only the final URL gets
      // its headers sent.
      function applyRules({ topDomain } = {}) {
        const { onBeforeRequest, onBeforeSendHeaders } = chrome.webRequest;
        delete onBeforeRequest.dispatch;
        delete onBeforeSendHeaders.dispatch;
        const beforeRequest = onBeforeRequest.dispatch.bind(onBeforeRequest);
        const beforeSendHeaders =
          onBeforeSendHeaders.dispatch.bind(onBeforeSendHeaders);
        const sent = { rewritten: 0 };
        onBeforeRequest.dispatch = (details) => {
          let url;
          let next = details.url;
          do {
            url = next;
            beforeRequest({ ...details, url });
            next = dnr.redirectOnce(url, { topDomain });
          } while (next !== url);
        };
        onBeforeSendHeaders.dispatch = (details) => {
          const url = dnr.redirect(details.url, { topDomain });
          if (url !== details.url) {
            sent.rewritten += 1;
          }
          beforeSendHeaders({ ...details, url });
        };
        return sent;
      }

      async function visitTwoSites() {
        visitSnapshotOn('onet.pl');
        visitSnapshotOn('wp.pl');
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.be.greaterThan(0);
      }

      function excludedTopDomains() {
        return [...dnr.rules.values()].map(
          ({ condition }) => condition.excludedTopDomains,
        );
      }

      function rulesWithin({ start, end }) {
        return [...dnr.rules.keys()].filter((id) => id >= start && id < end);
      }

      it('replaces tokens through rules once they were seen on two sites', async function () {
        expect(visitSnapshotOn('onet.pl')).to.not.include.members([
          'fingerprint-detected',
          'fingerprint-removed',
        ]);
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.equal(0);

        const secondSite = visitSnapshotOn('wp.pl');
        expect(secondSite).to.include('fingerprint-detected');
        expect(secondSite).to.not.include('fingerprint-removed');
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.be.greaterThan(0);
        for (const { id, action, condition } of dnr.rules.values()) {
          expect(id).to.be.within(IDS.start, IDS.end - 1);
          expect(action.type).to.equal('redirect');
          expect(condition.requestDomains).to.have.lengthOf(1);
          expect(condition.excludedTopDomains).to.deep.equal(
            condition.requestDomains,
          );
        }

        const rules = dnr.rules.size;
        const sent = applyRules();
        const thirdSite = visitSnapshotOn('interia.pl');
        expect(thirdSite).to.include('fingerprint-removed');
        expect(thirdSite).to.not.include('fingerprint-detected');
        expect(
          thirdSite.filter((event) => event === 'fingerprint-removed'),
        ).to.have.lengthOf(sent.rewritten);
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.equal(rules);
      });

      it('installs no rules for requests that never leave', async function () {
        const { onBeforeSendHeaders } = chrome.webRequest;
        const beforeSendHeaders =
          onBeforeSendHeaders.dispatch.bind(onBeforeSendHeaders);
        // as if the host extension blocked them
        const blocked = [];
        onBeforeSendHeaders.dispatch = (details) => {
          if (details.type === 'main_frame') {
            beforeSendHeaders(details);
          } else {
            blocked.push(details);
          }
        };
        visitSnapshotOn('onet.pl');
        const secondSite = visitSnapshotOn('wp.pl');
        // nothing is kept of a request once it is over
        blocked.forEach(beforeSendHeaders);
        await reporter.dnr.tokens.rules.settled;

        expect(dnr.updates).to.be.empty;
        expect(secondSite).to.not.include.members([
          'fingerprint-detected',
          'fingerprint-removed',
        ]);
      });

      it('learns nothing from private tabs', async function () {
        await visitTwoSites();

        const { pageStore } = reporter;
        const getPageForRequest = pageStore.getPageForRequest.bind(pageStore);
        pageStore.getPageForRequest = (context) => {
          const page = getPageForRequest(context);
          if (page) {
            page.isPrivate = true;
          }
          return page;
        };
        reporter.isRequestAllowed = () => true;
        const sent = applyRules();
        visitSnapshotOn('interia.pl');
        await reporter.dnr.tokens.rules.settled;
        expect(sent.rewritten).to.be.greaterThan(0);
        expect(excludedTopDomains().flat()).to.not.include('www.interia.pl');

        await reporter.dnr.tokens.rules.clear();
        reporter.isRequestAllowed = () => false;
        expect(visitSnapshotOn('gazeta.pl')).to.include('fingerprint-detected');
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.equal(0);
      });

      it('takes the rules off a site where requests must not be modified', async function () {
        await visitTwoSites();

        reporter.isRequestAllowed = () => true;
        const sent = applyRules();
        const firstVisit = visitSnapshotOn('interia.pl');
        expect(sent.rewritten).to.be.greaterThan(0);
        // reported once the rules have answered
        await clock.tickAsync(0);
        expect(
          firstVisit.filter((event) => event === 'fingerprint-removed'),
        ).to.have.lengthOf(sent.rewritten);
        await reporter.dnr.tokens.rules.settled;

        const again = applyRules({ topDomain: 'www.interia.pl' });
        expect(visitSnapshotOn('interia.pl')).to.not.include.members([
          'fingerprint-detected',
          'fingerprint-removed',
        ]);
        expect(again.rewritten).to.equal(0);
      });

      // The rule takes the cookies of the first exchange on a site where
      // they have to be kept, and of none after it.
      async function expectCookieRuleTakenOff(site) {
        const first = exchangeCookiesWithThirdParty(site);
        expect(first.leftOfRequest).to.be.empty;
        await reporter.dnr.cookies.rules.settled;

        const again = exchangeCookiesWithThirdParty(site);
        expect(again.leftOfRequest).to.have.lengthOf(1);
        expect(again.leftOfResponse).to.have.lengthOf(1);
        expect(again.interactions).to.be.empty;
        return { first, again };
      }

      it('removes the cookies of a third party through a rule once it has seen them', async function () {
        const first = exchangeCookiesWithThirdParty();
        expect(first.sent).to.deep.equal({});
        expect(first.received).to.deep.equal({});
        expect(first.interactions).to.deep.equal([
          'cookie-detected',
          'cookie-detected',
        ]);
        expect(first.stats).to.not.have.any.keys(
          'cookie_blocked',
          'cookie_block_tp1',
          'set_cookie_blocked',
        );
        expect(first.page.counter).to.equal(0);
        await reporter.dnr.cookies.rules.settled;
        expect(rulesWithin(COOKIE_IDS)).to.have.lengthOf(1);
        expect(rulesWithin(IDS)).to.be.empty;

        const second = exchangeCookiesWithThirdParty();
        expect(second.leftOfRequest).to.be.empty;
        expect(second.leftOfResponse).to.be.empty;
        expect(second.interactions).to.deep.equal([
          'cookie-removed',
          'cookie-removed',
        ]);
        expect(second.stats).to.include({
          cookie_blocked: 1,
          cookie_block_tp1: 1,
          set_cookie_blocked: 1,
        });
        expect(second.page.counter).to.equal(2);
      });

      it('removes the cookies that a redirect sets as well', async function () {
        exchangeCookiesWithThirdParty('site.test', 302);
        await reporter.dnr.cookies.rules.settled;
        expect(rulesWithin(COOKIE_IDS)).to.have.lengthOf(1);

        const redirected = exchangeCookiesWithThirdParty('site.test', 302);
        expect(redirected.leftOfResponse).to.be.empty;
        expect(redirected.interactions).to.deep.equal([
          'cookie-removed',
          'cookie-removed',
        ]);
        expect(redirected.stats).to.include({ set_cookie_blocked: 1 });
      });

      it('takes the cookie rule off a site where requests must not be modified', async function () {
        exchangeCookiesWithThirdParty();
        await reporter.dnr.cookies.rules.settled;

        reporter.isRequestAllowed = () => true;
        const { first, again } = await expectCookieRuleTakenOff();
        expect(first.interactions).to.be.empty;
        expect(again.page.counter).to.equal(0);
      });

      it('takes the cookie rule off a site that shares its name with the third party', async function () {
        exchangeCookiesWithThirdParty();
        await reporter.dnr.cookies.rules.settled;

        await expectCookieRuleTakenOff('third-party.example');
      });

      it('takes the cookie rule off a site from which the user opened the third party', async function () {
        exchangeCookiesWithThirdParty();
        await reporter.dnr.cookies.rules.settled;

        chrome.webRequest.onBeforeSendHeaders.dispatch({
          requestId: '2',
          tabId: 2,
          frameId: 0,
          type: 'main_frame',
          url: 'https://third-party.test/',
          requestHeaders: [{ name: 'Referer', value: 'https://source.test/' }],
        });
        const { again } = await expectCookieRuleTakenOff('source.test');
        expect(again.stats).to.include({
          cookie_allow_trust: 2,
          set_cookie_allow_trust: 2,
        });

        const elsewhere = exchangeCookiesWithThirdParty();
        expect(elsewhere.interactions).to.deep.equal([
          'cookie-removed',
          'cookie-removed',
        ]);
      });

      // The pages on which blocking-webrequest.test.js has blocking listeners
      // remove the cookies.
      context('on recorded pages', function () {
        const THIRD_PARTIES = ['127.0.0.1', 'cliqztest2.de'];

        function isThirdParty({ url }) {
          return THIRD_PARTIES.includes(new URL(url).hostname);
        }

        function load(page) {
          clock.setSystemTime(new Date('2026-01-01'));
          const interactions = [];
          reporter.onTrackerInteraction = (event, state) => {
            if (event !== 'observed') {
              interactions.push({ event, url: state.url });
            }
          };
          chrome.tabs.onCreated.dispatch(page.tab);
          const committed = new Set();
          for (const request of page.onBeforeRequest) {
            if (!committed.has(request.documentId)) {
              committed.add(request.documentId);
              chrome.webNavigation.onCommitted.dispatch({
                tabId: request.tabId,
                frameId: request.frameId,
                documentId: request.documentId,
                parentDocumentId: request.parentDocumentId,
                url: request.url,
              });
            }
          }
          for (const request of page.onBeforeRequest) {
            reporter.onBeforeRequest({ ...request });
          }

          const topDomain = new URL(page.tab.url).hostname;
          const requests = page.onBeforeSendHeaders.map((recorded, index) => {
            const request = { ...recorded, requestId: `${index}` };
            const left = exchangeCookies(request, topDomain);
            chrome.webRequest.onCompleted.dispatch({ ...request });
            return {
              url: request.url,
              cookiesLeft:
                left.leftOfRequest.length + left.leftOfResponse.length,
            };
          });
          return { requests, interactions };
        }

        // for the cookies of each request to a third party, and of its answer
        function reported(event, requests) {
          return requests.filter(isThirdParty).flatMap(({ url }) => [
            { event, url },
            { event, url },
          ]);
        }

        for (const [name, page] of Object.entries(testPages)) {
          context(name, function () {
            it('removes the cookies of third parties, and of nobody else', async function () {
              const first = load(page);
              expect(first.interactions).to.not.be.empty;
              expect(first.interactions).to.deep.equal(
                reported('cookie-detected', first.requests),
              );
              await reporter.dnr.cookies.rules.settled;

              const again = load(page);
              expect(again.interactions).to.deep.equal(
                reported('cookie-removed', again.requests),
              );
              for (const request of again.requests) {
                expect(request.cookiesLeft, request.url).to.equal(
                  isThirdParty(request) ? 0 : 2,
                );
              }
            });

            it('learns nothing while cookies are not to be removed', async function () {
              reporter.config.cookieEnabled = false;
              const { interactions } = load(page);
              await reporter.dnr.cookies.rules.settled;
              expect(interactions).to.be.empty;
              expect(dnr.updates).to.be.empty;
            });
          });
        }
      });

      it('removes only the rules of what is in dry-run mode', async function () {
        await visitTwoSites();
        exchangeCookiesWithThirdParty();
        await reporter.dnr.cookies.rules.settled;
        expect(rulesWithin(COOKIE_IDS)).to.have.lengthOf(1);

        await reporter.setDryRunMode({ cookies: true });
        expect(rulesWithin(COOKIE_IDS)).to.be.empty;
        expect(rulesWithin(IDS)).to.not.be.empty;
        const { interactions } = exchangeCookiesWithThirdParty();
        expect(interactions).to.deep.equal([
          'cookie-detected',
          'cookie-detected',
        ]);
        applyRules();
        expect(visitSnapshotOn('interia.pl')).to.include('fingerprint-removed');
        expect(rulesWithin(COOKIE_IDS)).to.be.empty;

        await reporter.setDryRunMode({ tokens: true });
        expect(rulesWithin(IDS)).to.be.empty;
        exchangeCookiesWithThirdParty();
        await reporter.dnr.cookies.rules.settled;
        expect(rulesWithin(COOKIE_IDS)).to.have.lengthOf(1);
        const dryRun = visitSnapshotOn('gazeta.pl');
        expect(dryRun).to.include('fingerprint-detected');
        expect(dryRun).to.not.include('fingerprint-removed');
        expect(rulesWithin(IDS)).to.be.empty;
      });

      context('without ids for the rules that remove cookies', function () {
        before(function () {
          delete dnrOptions.cookieIds;
        });

        after(function () {
          dnrOptions.cookieIds = COOKIE_IDS;
        });

        it('leaves cookies alone, and does not count them as removed', function () {
          const { interactions, sent, received, page, stats } =
            exchangeCookiesWithThirdParty();

          expect(sent).to.deep.equal({});
          expect(received).to.deep.equal({});
          expect(interactions).to.deep.equal([
            'cookie-detected',
            'cookie-detected',
          ]);
          expect(stats).to.not.have.any.keys(
            'cookie_blocked',
            'cookie_block_tp1',
            'set_cookie_blocked',
          );
          expect(page.counter).to.equal(0);
          expect(dnr.updates).to.be.empty;
        });
      });

      it('removes the rules while in dry-run mode, and adds them again after it', async function () {
        await visitTwoSites();

        await reporter.setDryRunMode(true);
        expect(dnr.rules.size).to.equal(0);
        const dryRun = visitSnapshotOn('interia.pl');
        expect(dryRun).to.include('fingerprint-detected');
        expect(dryRun).to.not.include('fingerprint-removed');
        expect(dnr.rules.size).to.equal(0);

        await reporter.setDryRunMode(false);
        visitSnapshotOn('gazeta.pl');
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.be.greaterThan(0);
      });

      it('removes the rules when its caches are cleared', async function () {
        await visitTwoSites();

        reporter.clearCache();
        await reporter.dnr.tokens.rules.settled;
        expect(dnr.rules.size).to.equal(0);
      });

      it('removes the rules on unload', async function () {
        await visitTwoSites();

        await reporter.unload();
        expect(dnr.rules.size).to.equal(0);
        expect(reporter.dnr).to.be.undefined;
      });

      context(
        'with sites of the host extension that must stay unmodified',
        function () {
          let sites;

          before(function () {
            sites = ['interia.pl'];
            dnrOptions.excludedTopDomains = () => sites;
          });

          after(function () {
            delete dnrOptions.excludedTopDomains;
          });

          it('keeps the rules off them, also when they change', async function () {
            await visitTwoSites();
            for (const excluded of excludedTopDomains()) {
              expect(excluded).to.include('interia.pl');
            }

            sites = ['interia.pl', 'gazeta.pl'];
            await reporter.refreshRules();
            for (const excluded of excludedTopDomains()) {
              expect(excluded).to.include.members(['interia.pl', 'gazeta.pl']);
            }
          });
        },
      );

      function expectTokensLeftAlone() {
        visitSnapshotOn('onet.pl');
        const interactions = [];
        const pages = new Set();
        reporter.onTrackerInteraction = (event, { page }) => {
          interactions.push(event);
          pages.add(page);
        };
        playSnapshotScenario(chrome, '0001', {
          rewriteUrls: { 'onet.pl': 'wp.pl' },
          documentIdPrefix: 'wp.pl-',
        });

        expect(interactions).to.include('fingerprint-detected');
        expect(interactions).to.not.include('fingerprint-removed');
        for (const { counter, requestStats } of pages) {
          expect(counter).to.equal(0);
          for (const stats of Object.values(requestStats)) {
            expect(stats).to.not.have.property('token_blocked_placeholder');
          }
        }
      }

      context('without rules that replace tokens', function () {
        let withRules;

        before(function () {
          withRules = dnrOptions;
          dnrOptions = undefined;
        });

        after(function () {
          dnrOptions = withRules;
        });

        it('leaves tokens alone, and does not count them as replaced', function () {
          expectTokensLeftAlone();
        });
      });

      context('without ids for the rules that replace tokens', function () {
        before(function () {
          delete dnrOptions.tokenIds;
        });

        after(function () {
          dnrOptions.tokenIds = IDS;
        });

        it('leaves tokens alone, and does not count them as replaced', function () {
          expectTokensLeftAlone();
          expect(reporter.dnr.tokens).to.be.undefined;
          expect(reporter.dnr.cookies).to.not.be.undefined;
        });
      });

      context('in dry-run mode', function () {
        before(function () {
          dryRunMode = true;
        });

        after(function () {
          dryRunMode = undefined;
        });

        it('installs no rules', function () {
          visitSnapshotOn('onet.pl');
          visitSnapshotOn('wp.pl');
          exchangeCookiesWithThirdParty();
          expect(reporter.dnr.tokens).to.be.undefined;
          expect(reporter.dnr.cookies).to.be.undefined;
          expect(dnr.updates).to.be.empty;
        });

        it('removes the rules of an earlier run', async function () {
          const rule = (id) => ({
            id,
            action: { type: 'block' },
            condition: {},
          });
          await dnr.update({ addRules: [rule(IDS.start), rule(IDS.end)] });

          const restarted = new RequestReporter(config, {
            onMessageReady: () => {},
            trustedClock: {
              getTimeAsYYYYMMDD: () => '',
              getTimeAsYYYYMMDDHH: () => '',
            },
            countryProvider: { getSafeCountryCode: () => 'en' },
            dnr: dnrOptions,
            dryRunMode: true,
          });
          await restarted.init();
          restarted.unload();
          expect([...dnr.rules.keys()]).to.deep.equal([IDS.end]);
        });
      });
    });
  });
});
