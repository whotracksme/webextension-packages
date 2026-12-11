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
  playScenario,
  playSnapshotScenario,
  recordSnapshot,
  readSnapshot,
} from '../helpers/scenarios.js';
import { base64ToArrayBuffer } from '../helpers/fetch-mock.js';
import FakeDNR from '../helpers/fake-dnr.js';

import { setLogLevel } from '../../src/logger.js';
import { truncatedHash } from '../../src/md5.js';
import RequestReporter from '../../src/request/index.js';

const config = {
  configUrl: 'config',
  remoteWhitelistUrl: 'whitelist',
  localWhitelistUrl: 'local',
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

  context('with pre-recorded events', function () {
    let reporter;
    let clock;
    let dryRunMode;
    let dnrOptions;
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
    });

    afterEach(function () {
      reporter.unload();
      reporter = undefined;
      clock.restore();
      delete globalThis.indexedDB;
    });

    // A third party is sent a cookie, and answers with one.
    function exchangeCookiesWithThirdParty() {
      // The fake clock starts at 0, where a third party that was never
      // visited looks like one visited just now, which keeps its cookies.
      clock.setSystemTime(new Date('2026-01-01'));
      const interactions = [];
      reporter.onTrackerInteraction = (event) => interactions.push(event);
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'https://site.test/',
      });
      const request = {
        requestId: '1',
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        type: 'xmlhttprequest',
        url: 'https://third-party.test/api',
      };
      const sent = reporter.onBeforeSendHeaders({
        ...request,
        requestHeaders: [{ name: 'Cookie', value: 'uid=0123456789' }],
      });
      const received = reporter.onHeadersReceived({
        ...request,
        statusCode: 200,
        responseHeaders: [{ name: 'Set-Cookie', value: 'uid=0123456789' }],
      });
      const page = reporter.pageStore.findPageForTab(1);
      return {
        interactions,
        sent,
        received,
        page,
        stats: page.requestStats['third-party.test'],
      };
    }

    it('notes the sites of main frames for the detection of OAuth', function () {
      playSnapshotScenario(chrome, '0001');
      expect(reporter.oAuthDetector.siteActivitiy.get('www.onet.pl')).to.be.a(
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

    context('0001-empty-page', function () {
      it('detects no 3rd parties', async function () {
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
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
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        expect(reporter.pageStore.checkIfEmpty()).to.be.false;
        expect(seenTabIds).to.have.property('size', 1);
        const tabId = seenTabIds.values().next().value;
        const tab = reporter.pageStore.findPageForTab(tabId);
        expect(tab.requestStats).to.have.keys(['script.localhost']);
      });

      it('reports 3rd parties', async function () {
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        const eventPromise = new Promise((resolve) =>
          communicationEmitter.once('send', resolve),
        );
        // force stage all pages
        seenTabIds.forEach((tabId) => chrome.tabs.onRemoved.dispatch(tabId));
        await reporter.pageStore.flush();
        await clock.runToLast();
        const event = await eventPromise;
        expect(event).to.deep.include({
          action: 'wtm.attrack.tp_events',
        });
        expect(event.payload.data[0].tps).to.have.keys(['script.localhost']);
      });
    });

    context('0003-prefetch', function () {
      it('reports prefetched 3rd parties', async function () {
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        const eventPromise = new Promise((resolve) =>
          communicationEmitter.once('send', resolve),
        );
        // force stage all pages
        seenTabIds.forEach((tabId) => chrome.tabs.onRemoved.dispatch(tabId));
        await reporter.pageStore.flush();
        await clock.runToLast();
        const event = await eventPromise;
        expect(event).to.deep.include({
          action: 'wtm.attrack.tp_events',
        });
        expect(event.payload.data[0].tps).to.have.keys(['subdomain.localhost']);
      });
    });

    context('0004-ping', function () {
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
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        // force stage all pages
        seenTabIds.forEach((tabId) => chrome.tabs.onRemoved.dispatch(tabId));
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
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        const eventPromise = new Promise((resolve) =>
          communicationEmitter.once('send', resolve),
        );
        // force stage all pages
        seenTabIds.forEach((tabId) => chrome.tabs.onRemoved.dispatch(tabId));
        await reporter.pageStore.flush();
        await clock.runToLast();
        const event = await eventPromise;
        expect(event).to.deep.include({
          action: 'wtm.attrack.tp_events',
        });
        expect(event.payload.data[0].tps).to.have.keys(['preload.localhost']);
      });
    });

    context('0006-preconnect', function () {
      it('does not attribute preconnect hints as 3rd parties', async function () {
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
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
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        expect(reporter.pageStore.checkIfEmpty()).to.be.false;
        // The visible localhost:8080 page has no third parties; the
        // prerendered document lives on a separate tab and is not
        // counted against the one the user is looking at.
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
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        // force stage all pages
        seenTabIds.forEach((tabId) => chrome.tabs.onRemoved.dispatch(tabId));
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
        const { seenTabIds } = await playScenario(chrome, {
          scenarioName: this.test.parent.title,
          scenarioRelease: '2026-04-23',
        });
        await clock.runToLast();
        // Force-stage remaining pages so any held documents flush.
        seenTabIds.forEach((tabId) => chrome.tabs.onRemoved.dispatch(tabId));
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
          expect(Object.keys(landingEvent.payload.data[0].tps)).to.not.include(
            'beacon.localhost',
          );
        }
      });
    });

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
    });

    context('without blocking webRequest', function () {
      const IDS = { start: 7000, end: 7450 };
      let dnr;

      // has to be in place before the reporter gets initialized
      before(function () {
        dnr = new FakeDNR();
        dnrOptions = { ids: IDS, get: dnr.get, update: dnr.update };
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

      function visitSnapshotOn(site) {
        const interactions = [];
        reporter.onTrackerInteraction = (event) => interactions.push(event);
        playSnapshotScenario(chrome, '0001', {
          rewriteUrls: { 'onet.pl': site },
          documentIdPrefix: `${site}-`,
        });
        return interactions;
      }

      async function visitTwoSites() {
        visitSnapshotOn('onet.pl');
        visitSnapshotOn('wp.pl');
        await reporter.dnr.rules.settled;
        expect(dnr.rules.size).to.be.greaterThan(0);
      }

      function excludedTopDomains() {
        return [...dnr.rules.values()].map(
          ({ condition }) => condition.excludedTopDomains,
        );
      }

      it('replaces tokens through rules once they were seen on two sites', async function () {
        expect(visitSnapshotOn('onet.pl')).to.not.include.members([
          'fingerprint-detected',
          'fingerprint-removed',
        ]);
        await reporter.dnr.rules.settled;
        expect(dnr.rules.size).to.equal(0);

        const secondSite = visitSnapshotOn('wp.pl');
        expect(secondSite).to.include('fingerprint-detected');
        expect(secondSite).to.not.include('fingerprint-removed');
        await reporter.dnr.rules.settled;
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
        await reporter.dnr.rules.settled;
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
        await reporter.dnr.rules.settled;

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
        await reporter.dnr.rules.settled;
        expect(sent.rewritten).to.be.greaterThan(0);
        expect(excludedTopDomains().flat()).to.not.include('www.interia.pl');

        await reporter.dnr.rules.clear();
        reporter.isRequestAllowed = () => false;
        expect(visitSnapshotOn('gazeta.pl')).to.include('fingerprint-detected');
        await reporter.dnr.rules.settled;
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
        await reporter.dnr.rules.settled;

        const again = applyRules({ topDomain: 'www.interia.pl' });
        expect(visitSnapshotOn('interia.pl')).to.not.include.members([
          'fingerprint-detected',
          'fingerprint-removed',
        ]);
        expect(again.rewritten).to.equal(0);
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
        await reporter.dnr.rules.settled;
        expect(dnr.rules.size).to.be.greaterThan(0);
      });

      it('removes the rules when its caches are cleared', async function () {
        await visitTwoSites();

        reporter.clearCache();
        await reporter.dnr.rules.settled;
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
            await reporter.refreshTokenRules();
            for (const excluded of excludedTopDomains()) {
              expect(excluded).to.include.members(['interia.pl', 'gazeta.pl']);
            }
          });
        },
      );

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
          expect(reporter.dnr).to.be.undefined;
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
