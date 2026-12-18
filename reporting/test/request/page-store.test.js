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
import { mock, useFakeTimers } from 'sinon';
import { expect } from 'chai';

import PageStore from '../../src/request/page-store.js';

describe('PageStore', function () {
  before(function () {
    chrome.storage.session = chrome.storage.local;
    globalThis.chrome = chrome;
  });

  beforeEach(function () {
    chrome.flush();
    chrome.storage.session.get.yields({});
    // the tab in which the tests commit their pages
    chrome.tabs.query.returns([{ id: 1, incognito: false }]);
    chrome.webNavigation.getAllFrames.resolves([]);
  });

  after(function () {
    chrome.flush();
    delete globalThis.chrome;
  });

  it('starts with empty store', async function () {
    const store = new PageStore({});
    await store.init();
    expect(store.checkIfEmpty()).to.be.true;
  });

  context('documentId attribution', function () {
    async function commit(store, { tabId, documentId, url }) {
      chrome.webNavigation.onCommitted.dispatch({
        tabId,
        frameId: 0,
        documentId,
        url,
      });
      chrome.webNavigation.onCompleted.dispatch({
        tabId,
        frameId: 0,
        documentId,
      });
    }

    it('resolves a request to the page owning its documentId', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      const tabId = 1;
      const documentId = 'DOC-1';
      await commit(store, {
        tabId,
        documentId,
        url: 'https://source.test/',
      });
      const page = store.getPageForRequest({
        tabId,
        frameId: 0,
        documentId,
        type: 'script',
        url: 'https://tracker.test/a.js',
      });
      expect(page).to.include({ url: 'https://source.test/', documentId });
    });

    it('keeps the document available so late beacons attribute to the source', async function () {
      const listener = mock();
      const store = new PageStore({ notifyPageStageListeners: listener });
      await store.init();
      const tabId = 1;
      const sourceDoc = 'DOC_SOURCE';
      const landingDoc = 'DOC_LANDING';

      await commit(store, {
        tabId,
        documentId: sourceDoc,
        url: 'https://source.test/',
      });
      // Navigate to landing — source is NOT emitted, just kept in
      // storage alongside the new document.
      await commit(store, {
        tabId,
        documentId: landingDoc,
        url: 'https://landing.test/',
      });
      expect(listener).to.not.have.been.called;

      // A late beacon carrying the source document's documentId
      // resolves to the source page, not to landing.
      const beaconPage = store.getPageForRequest({
        tabId,
        frameId: 0,
        documentId: sourceDoc,
        type: 'ping',
        url: 'https://analytics.test/beacon',
      });
      expect(beaconPage).to.not.be.null;
      expect(beaconPage.documentId).to.equal(sourceDoc);
      expect(beaconPage.url).to.equal('https://source.test/');
    });

    it('bfcache re-commit does not create a second record for the same documentId', async function () {
      const listener = mock();
      const store = new PageStore({ notifyPageStageListeners: listener });
      await store.init();
      const tabId = 1;
      const sourceDoc = 'DOC_SOURCE';
      const landingDoc = 'DOC_LANDING';

      await commit(store, {
        tabId,
        documentId: sourceDoc,
        url: 'https://source.test/',
      });
      await commit(store, {
        tabId,
        documentId: landingDoc,
        url: 'https://landing.test/',
      });
      // Back button — source's documentId re-commits.
      await commit(store, {
        tabId,
        documentId: sourceDoc,
        url: 'https://source.test/',
      });
      // The source page was never emitted on the way out, nothing
      // has been reported yet.
      expect(listener).to.not.have.been.called;
      // The store has exactly one page per unique documentId, not
      // a duplicated record from the re-commit.
      const resolved = store.getPageForRequest({
        tabId,
        frameId: 0,
        documentId: sourceDoc,
        type: 'script',
        url: 'https://t.test/a.js',
      });
      expect(resolved.documentId).to.equal(sourceDoc);
    });

    it('drops requests from a non-active document (prerender)', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      const page = store.getPageForRequest({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_PRERENDER',
        documentLifecycle: 'prerender',
        type: 'script',
        url: 'https://tracker.test/a.js',
      });
      expect(page).to.be.null;
    });

    it('falls back to parentDocumentId for a sub-frame request whose commit has not fired yet', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      const tabId = 1;
      const rootDoc = 'DOC_ROOT';
      await commit(store, {
        tabId,
        documentId: rootDoc,
        url: 'https://parent.test/',
      });
      // Sub-frame webRequest fires BEFORE its own onCommitted.
      const page = store.getPageForRequest({
        tabId,
        frameId: 5,
        documentId: 'DOC_SUB',
        parentDocumentId: rootDoc,
        type: 'sub_frame',
        url: 'https://iframe.test/',
      });
      expect(page).to.not.be.null;
      expect(page.documentId).to.equal(rootDoc);
    });

    // Shape of a Firefox worker request: neither documentId nor
    // parentDocumentId, documentUrl is the worker script.
    it('attributes a same-site request without document ids to the top-level page', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      await commit(store, {
        tabId: 1,
        documentId: 'DOC_A',
        url: 'https://news.test/article',
      });
      const page = store.getPageForRequest({
        tabId: 1,
        frameId: 0,
        type: 'xmlhttprequest',
        url: 'https://tracker.test/id?uid=1',
        documentUrl: 'https://news.test/worker.js',
      });
      expect(page).to.include({ documentId: 'DOC_A' });
    });

    it('does not attribute id-less requests of another site or main frames', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      await commit(store, {
        tabId: 1,
        documentId: 'DOC_A',
        url: 'https://news.test/article',
      });
      await commit(store, {
        tabId: 1,
        documentId: 'DOC_B',
        url: 'https://shop.test/',
      });
      const request = { tabId: 1, frameId: 0, url: 'https://tracker.test/' };
      expect(
        store.getPageForRequest({
          ...request,
          type: 'xmlhttprequest',
          documentUrl: 'https://news.test/article',
        }),
      ).to.be.null;
      expect(
        store.getPageForRequest({
          ...request,
          type: 'main_frame',
          originUrl: 'https://shop.test/',
        }),
      ).to.be.null;
    });
  });

  context('private servers', function () {
    function commit(url) {
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url,
      });
    }

    it('flags the page when the response completes before the commit', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      store.markPrivateServer({ tabId: 1, url: 'http://intranet.test/' });
      commit('http://intranet.test/');
      expect(store.findPageForTab(1).isPrivateServer).to.be.true;
    });

    it('flags the page when the document commits before the response completes', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      commit('http://intranet.test/#top');
      store.markPrivateServer({ tabId: 1, url: 'http://intranet.test/' });
      expect(store.findPageForTab(1).isPrivateServer).to.be.true;
    });
  });

  it('persists stats that change after the last page update', async function () {
    chrome.storage.session.set.yields();
    const clock = useFakeTimers({
      now: Date.now(),
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
    });
    try {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'https://a.test/',
      });
      await clock.tickAsync(2000);
      const writes = chrome.storage.session.set.callCount;
      const page = store.getPageForRequest({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        type: 'image',
        url: 'https://t.test/pixel',
      });
      page.requestStats['t.test'] = { c: 1 };
      await clock.tickAsync(2000);
      expect(chrome.storage.session.set.callCount).to.be.above(writes);
    } finally {
      clock.restore();
    }
  });

  context('flushing', function () {
    async function commit(store, { tabId, documentId, url }) {
      chrome.webNavigation.onCommitted.dispatch({
        tabId,
        frameId: 0,
        documentId,
        url,
      });
    }

    it('stages a page when its tab is removed', async function () {
      const listener = mock();
      const store = new PageStore({ notifyPageStageListeners: listener });
      await store.init();
      await commit(store, {
        tabId: 1,
        documentId: 'DOC_A',
        url: 'https://example.test/',
      });
      chrome.tabs.onRemoved.dispatch(1);
      await store.flush();
      expect(listener).to.have.been.calledOnce;
      expect(listener.firstCall.args[0].documentId).to.equal('DOC_A');
    });

    // Firefox delivers a closing tab's pagehide beacon after
    // tabs.onRemoved, with tabId -1 and the document's id.
    it('keeps the pages of a removed tab resolvable until the delayed flush', async function () {
      const clock = useFakeTimers({
        now: Date.now(),
        toFake: ['Date', 'setTimeout'],
      });
      try {
        const listener = mock();
        const store = new PageStore({ notifyPageStageListeners: listener });
        await store.init();
        await commit(store, {
          tabId: 1,
          documentId: 'DOC_A',
          url: 'https://a.test/',
        });
        chrome.tabs.onRemoved.dispatch(1);
        const page = store.getPageForRequest({
          tabId: -1,
          frameId: 0,
          documentId: 'DOC_A',
          type: 'beacon',
          url: 'https://t.test/collect',
        });
        expect(page).to.include({ url: 'https://a.test/' });
        expect(listener).to.not.have.been.called;
        await clock.tickAsync(2000);
        expect(listener).to.have.been.calledOnce;
      } finally {
        clock.restore();
      }
    });

    it('stages a page when its tab is memory-discarded', async function () {
      const listener = mock();
      const store = new PageStore({ notifyPageStageListeners: listener });
      await store.init();
      await commit(store, {
        tabId: 1,
        documentId: 'DOC_A',
        url: 'https://example.test/',
      });
      chrome.tabs.onUpdated.dispatch(1, { discarded: true }, { id: 1 });
      await store.flush();
      expect(listener).to.have.been.calledOnce;
    });

    it('keeps a page across navigations until the bfcache TTL elapses', async function () {
      const listener = mock();
      const store = new PageStore({ notifyPageStageListeners: listener });
      await store.init();
      const tabId = 1;
      await commit(store, {
        tabId,
        documentId: 'DOC_A',
        url: 'https://a.test/',
      });
      // User navigates to B; A may still come back via bfcache.
      await commit(store, {
        tabId,
        documentId: 'DOC_B',
        url: 'https://b.test/',
      });
      // Browser only reports B as live now.
      chrome.webNavigation.getAllFrames.resolves([{ documentId: 'DOC_B' }]);
      chrome.tabs.query.returns([{ id: tabId }]);

      // First sweep marks A as cached but doesn't stage it.
      await store.flush();
      expect(listener).to.not.have.been.called;

      // Second sweep within TTL — still alive.
      await store.flush();
      expect(listener).to.not.have.been.called;
    });

    it('clears stageAfter on bfcache restore', async function () {
      const listener = mock();
      const store = new PageStore({ notifyPageStageListeners: listener });
      await store.init();
      const tabId = 1;
      await commit(store, {
        tabId,
        documentId: 'DOC_A',
        url: 'https://a.test/',
      });
      await commit(store, {
        tabId,
        documentId: 'DOC_B',
        url: 'https://b.test/',
      });
      chrome.webNavigation.getAllFrames.resolves([{ documentId: 'DOC_B' }]);
      chrome.tabs.query.returns([{ id: tabId }]);
      // A enters cached state.
      await store.flush();
      expect(store.findPageForTab(tabId).documentId).to.equal('DOC_A');
      // Bfcache restore re-commits A; marker must clear so a stale
      // sweep can't stage it.
      await commit(store, {
        tabId,
        documentId: 'DOC_A',
        url: 'https://a.test/',
      });
      const restored = store.getPageForRequest({
        tabId,
        frameId: 0,
        documentId: 'DOC_A',
        type: 'script',
        url: 'https://t.test/a.js',
      });
      expect(restored.stageAfter).to.equal(null);
    });

    it('preserves COMPLETE state across bfcache re-commit', async function () {
      const store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
      const tabId = 1;
      // First load fully completes.
      chrome.webNavigation.onCommitted.dispatch({
        tabId,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'https://a.test/',
      });
      chrome.webNavigation.onCompleted.dispatch({
        tabId,
        frameId: 0,
        documentId: 'DOC_A',
      });
      // Bfcache restore re-commits A without a fresh onCompleted.
      chrome.webNavigation.onCommitted.dispatch({
        tabId,
        frameId: 0,
        documentId: 'DOC_A',
        url: 'https://a.test/',
      });
      // State must stay COMPLETE so the page still emits at staging.
      expect(store.findPageForTab(tabId).state).to.equal('complete');
    });
  });

  context('private tabs', function () {
    const STORAGE_KEY = 'wtm-request-reporting:page-store:pages';
    const URL = 'https://site.test/';
    let clock;
    let store;

    function commit() {
      chrome.webNavigation.onCommitted.dispatch({
        tabId: 1,
        frameId: 0,
        documentId: 'DOC_A',
        url: URL,
      });
    }

    function pageOfRequest(documentId = 'DOC_A') {
      return store.getPageForRequest({
        tabId: 1,
        frameId: 0,
        documentId,
        type: 'script',
        url: 'https://tracker.test/a.js',
      });
    }

    async function storedPages() {
      await clock.tickAsync(2000);
      const { lastCall } = chrome.storage.session.set;
      return lastCall
        ? Object.values(lastCall.args[0][STORAGE_KEY].entries)
        : [];
    }

    // Reads session storage, so only once the test has set it up
    async function start() {
      store = new PageStore({ notifyPageStageListeners: () => {} });
      await store.init();
    }

    beforeEach(function () {
      // chrome.flush() keeps the calls of earlier tests
      chrome.storage.session.set.resetHistory();
      chrome.storage.session.set.yields();
      clock = useFakeTimers({
        now: Date.now(),
        toFake: ['Date', 'setTimeout', 'clearTimeout'],
      });
    });

    afterEach(function () {
      clock.restore();
    });

    it('keeps the page of a private tab, but not in session storage', async function () {
      chrome.tabs.query.returns([{ id: 1, incognito: true }]);
      await start();
      commit();
      pageOfRequest().requestStats['tracker.test'] = { c: 1 };

      expect(pageOfRequest()).to.deep.include({
        url: URL,
        isPrivate: true,
        requestStats: { 'tracker.test': { c: 1 } },
      });
      expect(await storedPages()).to.deep.equal([]);
      expect(chrome.storage.session.set).to.not.have.been.called;
    });

    it('takes a tab for private until the browser has described it', async function () {
      chrome.tabs.query.returns([]);
      await start();
      commit();

      expect(pageOfRequest().isPrivate).to.be.true;
      expect(await storedPages()).to.deep.equal([]);
    });

    it('stores the page once the browser describes its tab as ordinary', async function () {
      chrome.tabs.query.returns([]);
      await start();
      commit();
      chrome.tabs.onUpdated.dispatch(
        1,
        { status: 'complete' },
        { id: 1, incognito: false },
      );

      expect(pageOfRequest().isPrivate).to.be.false;
      expect((await storedPages()).map((page) => page.url)).to.deep.equal([
        URL,
      ]);
    });

    it('takes the page of a private tab out of session storage, where an earlier version put it', async function () {
      const page = (documentId, isPrivate) => ({
        id: 1,
        documentId,
        documentIds: [documentId],
        url: URL,
        isPrivate,
      });
      const expiry = Date.now() + 60 * 1000;
      chrome.storage.session.get.yields({
        [STORAGE_KEY]: {
          entries: {
            DOC_A: page('DOC_A', true),
            DOC_B: page('DOC_B', false),
          },
          ttl: { DOC_A: expiry, DOC_B: expiry },
        },
      });
      await start();

      expect((await storedPages()).map((p) => p.documentId)).to.deep.equal([
        'DOC_B',
      ]);
      expect(pageOfRequest('DOC_A')).to.include({ isPrivate: true });
      expect(pageOfRequest('DOC_B')).to.include({ isPrivate: false });
    });

    context('after a restart of the background', function () {
      beforeEach(function () {
        chrome.tabs.query.returns([
          { id: 1, incognito: true, active: true },
          { id: 2, incognito: false },
        ]);
        chrome.webNavigation.getAllFrames.withArgs({ tabId: 1 }).resolves([
          { frameId: 0, documentId: 'DOC_A', url: URL },
          { frameId: 7, documentId: 'DOC_FRAME', url: 'https://frame.test/' },
          {
            frameId: 9,
            documentId: 'DOC_PRERENDER',
            documentLifecycle: 'prerender',
            url: 'https://next.test/',
          },
        ]);
      });

      it('has the pages of private tabs again, from the documents that are open', async function () {
        await start();

        for (const documentId of ['DOC_A', 'DOC_FRAME']) {
          expect(pageOfRequest(documentId)).to.include({
            id: 1,
            url: URL,
            isPrivate: true,
          });
        }
        expect(pageOfRequest('DOC_PRERENDER')).to.be.null;
        expect(await storedPages()).to.deep.equal([]);
      });

      it('asks for the documents of private tabs only', async function () {
        await start();

        expect(chrome.webNavigation.getAllFrames).to.have.been.calledOnceWith({
          tabId: 1,
        });
      });

      it('leaves a private tab without a page when its documents cannot be listed', async function () {
        chrome.webNavigation.getAllFrames
          .withArgs({ tabId: 1 })
          .rejects(new Error('No tab with id: 1'));
        await start();

        expect(pageOfRequest()).to.be.null;
      });
    });
  });
});
