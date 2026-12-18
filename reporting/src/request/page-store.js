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

import logger from '../logger.js';
import { parse } from '../utils/url.js';
import ChromeStorageMap from './utils/chrome-storage-map.js';

const PAGE_TTL = 1000 * 60 * 60; // 1 hour

const BFCACHE_TTL_MS = 10 * 60 * 1000;
// Min gap between sweeps driven by webNavigation.onCompleted, so a
// burst of navigations doesn't trigger N tabs.query/getAllFrames
// roundtrips back-to-back.
const FLUSH_THROTTLE_MS = 30 * 1000;
// A closing tab's pagehide beacons can arrive after tabs.onRemoved.
const TAB_GONE_FLUSH_DELAY_MS = 2 * 1000;

// Nothing of a private tab is stored, so a tab that the browser has not
// described yet counts as private.
const UNKNOWN_TAB = { isPrivate: true, active: false };

const withoutFragment = (url) => url.split('#')[0];

const PAGE_LOADING_STATE = {
  COMMITTED: 'committed',
  COMPLETE: 'complete',
};

function makePageActive(page, active) {
  if (active && page.activeFrom === 0) {
    page.activeFrom = Date.now();
  } else if (!active && page.activeFrom > 0) {
    page.activeTime += Date.now() - page.activeFrom;
    page.activeFrom = 0;
  }
}

function createPage({ tabId, documentId, url, adblocker, isPrivate, active }) {
  return {
    id: tabId,
    documentId,
    documentIds: [documentId],
    url,
    isPrivate: !!isPrivate,
    isPrivateServer: false,
    created: Date.now(),
    destroyed: null,
    // Wall-clock instant at which the next sweep should stage this
    // page. null while the page is live; set to `now + BFCACHE_TTL_MS`
    // when a sweep first finds no live doc; 0 when the tab is
    // closed/discarded; cleared on bfcache restore.
    stageAfter: null,
    state: PAGE_LOADING_STATE.COMMITTED,
    activeTime: 0,
    activeFrom: active ? Date.now() : 0,
    requestStats: {},
    annotations: {},
    counter: 0,
    adblocker,
  };
}

// rootDocumentId -> page. Pages of ordinary tabs are persisted across SW
// restarts, those of private tabs are kept in memory only.
class Pages {
  #persisted = new ChromeStorageMap({
    storageKey: 'wtm-request-reporting:page-store:pages',
    ttlInMs: PAGE_TTL,
  });
  #inMemory = new Map();

  get isReady() {
    return this.#persisted.isReady;
  }

  get(documentId) {
    return this.#inMemory.get(documentId) ?? this.#persisted.get(documentId);
  }

  set(documentId, page) {
    if (page.isPrivate) {
      this.#persisted.delete(documentId);
      this.#inMemory.set(documentId, page);
    } else {
      this.#inMemory.delete(documentId);
      this.#persisted.set(documentId, page);
    }
  }

  delete(documentId) {
    this.#inMemory.delete(documentId);
    this.#persisted.delete(documentId);
  }

  values() {
    return [...this.#persisted.values(), ...this.#inMemory.values()];
  }

  countNonExpiredKeys() {
    return this.#persisted.countNonExpiredKeys() + this.#inMemory.size;
  }
}

export default class PageStore {
  #notifyPageStageListeners;
  #pages;
  // Any documentId (root or sub-frame) -> owning page. Rebuilt on init.
  #documentIndex;
  // tabId -> { isPrivate, active }; used at commit time so a new page
  // inherits the current tab's flags.
  #tabContext;
  // tabId -> main-frame URL whose response came from a local IP.
  #pendingPrivateServers = new Map();
  #lastFlush = 0;
  // analog to urlReporter (optional pause integration)
  #pauseState;

  constructor({ notifyPageStageListeners, pauseState }) {
    this.#pages = new Pages();
    this.#documentIndex = new Map();
    this.#tabContext = new Map();
    this.#notifyPageStageListeners = notifyPageStageListeners;
    this.#pauseState = pauseState;
  }

  #adblockerStateFor(url) {
    if (!this.#pauseState) return undefined;
    const { hostname } = parse(url);
    return {
      paused: this.#pauseState.isHostnamePaused(hostname),
      mode: this.#pauseState.getFilteringMode(),
    };
  }

  async init() {
    await this.#pages.isReady;
    for (const page of this.#pages.values()) {
      if (page.isPrivate) {
        // persisted by a version that stored the pages of private tabs
        this.#pages.set(page.documentId, page);
      }
      for (const docId of page.documentIds) {
        this.#documentIndex.set(docId, page);
      }
    }
    // Seed tabContext before subscribing so a concurrent onCommitted
    // can't create a page with default isPrivate/active flags.
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      this.#onTabCreated(tab);
    }
    chrome.tabs.onCreated.addListener(this.#onTabCreated);
    chrome.tabs.onUpdated.addListener(this.#onTabUpdated);
    chrome.tabs.onRemoved.addListener(this.#onTabRemoved);
    chrome.tabs.onActivated.addListener(this.#onTabActivated);
    chrome.webNavigation.onCommitted.addListener(this.#onNavigationCommitted);
    chrome.webNavigation.onCompleted.addListener(this.#onNavigationCompleted);
    // Not available on Firefox Android.
    chrome.windows?.onFocusChanged?.addListener(this.#onWindowFocusChanged);
    await this.#restorePrivatePages(tabs);
  }

  // The pages of private tabs do not survive a restart of the SW, unlike
  // their documents, which the browser still lists. Without a page, the
  // requests of these documents would go unprotected until they navigate.
  async #restorePrivatePages(tabs) {
    for (const tab of tabs) {
      if (!tab.incognito) continue;
      let frames;
      try {
        frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
      } catch (e) {
        logger.debug('PageStore: getAllFrames failed for tab', tab.id, e);
      }
      const main = frames?.find((frame) => frame.frameId === 0);
      if (!main?.documentId || this.#documentIndex.has(main.documentId)) {
        continue;
      }
      const page = createPage({
        tabId: tab.id,
        documentId: main.documentId,
        url: main.url,
        adblocker: this.#adblockerStateFor(main.url),
        isPrivate: true,
        active: tab.active,
      });
      page.committedAt = Date.now();
      for (const { documentId, documentLifecycle } of frames) {
        if (documentId && documentLifecycle !== 'prerender') {
          this.#indexDocument(page, documentId);
        }
      }
      this.#pages.set(page.documentId, page);
    }
  }

  unload() {
    this.#documentIndex.clear();
    this.#tabContext.clear();
    chrome.tabs.onCreated.removeListener(this.#onTabCreated);
    chrome.tabs.onUpdated.removeListener(this.#onTabUpdated);
    chrome.tabs.onRemoved.removeListener(this.#onTabRemoved);
    chrome.tabs.onActivated.removeListener(this.#onTabActivated);
    chrome.webNavigation.onCommitted.removeListener(
      this.#onNavigationCommitted,
    );
    chrome.webNavigation.onCompleted.removeListener(
      this.#onNavigationCompleted,
    );
    chrome.windows?.onFocusChanged?.removeListener(this.#onWindowFocusChanged);
  }

  checkIfEmpty() {
    // this operation can potentially be expensive
    return this.#pages.countNonExpiredKeys() === 0;
  }

  // Test helper: returns the first stored page for `tabId`.
  findPageForTab(tabId) {
    for (const page of this.#pages.values()) {
      if (page.id === tabId) return page;
    }
    return undefined;
  }

  // Stage pages whose tab is gone or whose docs have been absent
  // from the live set for BFCACHE_TTL_MS.
  async flush() {
    const live = await this.#collectLiveDocumentIds();
    const now = Date.now();
    this.#lastFlush = now;
    for (const page of this.#pages.values()) {
      if (page.documentIds.some((d) => live.has(d))) {
        if (page.stageAfter !== null) {
          page.stageAfter = null;
          this.#pages.set(page.documentId, page);
        }
      } else if (page.stageAfter === null) {
        page.stageAfter = now + BFCACHE_TTL_MS;
        this.#pages.set(page.documentId, page);
      } else if (now >= page.stageAfter) {
        this.#stagePage(page);
      }
    }
  }

  async #collectLiveDocumentIds() {
    const live = new Set();
    for (const tab of await chrome.tabs.query({})) {
      try {
        const frames = await chrome.webNavigation.getAllFrames({
          tabId: tab.id,
        });
        for (const frame of frames) {
          if (frame.documentId) live.add(frame.documentId);
        }
      } catch (e) {
        // Tab can disappear between tabs.query and getAllFrames.
        // Skip it — its docs will look gone, which is fine.
        logger.debug('PageStore: getAllFrames failed for tab', tab.id, e);
      }
    }
    return live;
  }

  #stagePage(page) {
    for (const docId of page.documentIds) {
      this.#documentIndex.delete(docId);
    }
    this.#pages.delete(page.documentId);
    const snapshot = structuredClone(page);
    makePageActive(snapshot, false);
    snapshot.destroyed = Date.now();
    this.#notifyPageStageListeners(snapshot);
  }

  #indexDocument(page, documentId) {
    if (!page.documentIds.includes(documentId)) {
      page.documentIds.push(documentId);
    }
    this.#documentIndex.set(documentId, page);
  }

  #setTabActive(tabId, active) {
    const ctx = this.#tabContext.get(tabId);
    if (ctx) ctx.active = active;
    for (const page of this.#pages.values()) {
      if (page.id === tabId) {
        makePageActive(page, active);
        this.#pages.set(page.documentId, page);
      }
    }
  }

  #onTabCreated = (tab) => {
    this.#tabContext.set(tab.id, {
      isPrivate: !!tab.incognito,
      active: !!tab.active,
    });
  };

  #onTabUpdated = (tabId, info, tab) => {
    if (info.discarded) {
      // Memory-discarded tab: docs are gone but onRemoved won't fire
      // until the user closes the tab.
      this.#markTabGone(tabId);
      return;
    }
    const ctx = {
      isPrivate: !!tab.incognito,
      active: !!tab.active,
    };
    this.#tabContext.set(tabId, ctx);
    for (const page of this.#pages.values()) {
      if (page.id === tabId) {
        page.isPrivate = ctx.isPrivate;
        makePageActive(page, ctx.active);
        this.#pages.set(page.documentId, page);
      }
    }
  };

  #onTabRemoved = (tabId) => {
    this.#tabContext.delete(tabId);
    this.#markTabGone(tabId);
  };

  #markTabGone(tabId) {
    for (const page of this.#pages.values()) {
      if (page.id === tabId) {
        page.stageAfter = 0;
        this.#pages.set(page.documentId, page);
      }
    }
    // Tab close is a definitive end-of-life signal; flush soon (no
    // throttle) so the page emits before the SW can suspend.
    setTimeout(() => {
      this.flush().catch((e) =>
        logger.debug('PageStore: flush after tab gone failed', e),
      );
    }, TAB_GONE_FLUSH_DELAY_MS);
  }

  #onTabActivated = ({ previousTabId, tabId }) => {
    if (previousTabId) {
      this.#setTabActive(previousTabId, false);
    } else {
      for (const otherTabId of this.#tabContext.keys()) {
        if (otherTabId !== tabId) this.#setTabActive(otherTabId, false);
      }
    }
    this.#setTabActive(tabId, true);
  };

  #onWindowFocusChanged = async (focusedWindowId) => {
    for (const { id, windowId } of await chrome.tabs.query({ active: true })) {
      this.#setTabActive(id, windowId === focusedWindowId);
    }
  };

  #onNavigationCommitted = ({
    frameId,
    tabId,
    documentId,
    parentDocumentId,
    url,
  }) => {
    if (!documentId) return;
    if (frameId !== 0) {
      if (this.#documentIndex.has(documentId)) return;
      const owner =
        parentDocumentId && this.#documentIndex.get(parentDocumentId);
      if (!owner) return;
      this.#indexDocument(owner, documentId);
      this.#pages.set(owner.documentId, owner);
      return;
    }
    // Main-frame. Reuse an existing record for a bfcache re-commit
    // so accumulated stats survive forward/back navigation; preserve
    // its state, since onCompleted is not guaranteed to re-fire on
    // restore and we'd otherwise downgrade a complete page back to
    // committed and silently drop it at staging.
    let page = this.#pages.get(documentId);
    if (!page) {
      const ctx = this.#tabContext.get(tabId) ?? UNKNOWN_TAB;
      const adblocker = this.#adblockerStateFor(url);
      page = createPage({ tabId, documentId, url, adblocker, ...ctx });
    }
    page.url = url;
    page.stageAfter = null;
    page.committedAt = Date.now();
    if (this.#pendingPrivateServers.get(tabId) === withoutFragment(url)) {
      page.isPrivateServer = true;
    }
    this.#pendingPrivateServers.delete(tabId);
    this.#indexDocument(page, documentId);
    this.#pages.set(documentId, page);
  };

  #onNavigationCompleted = ({ frameId, documentId }) => {
    if (frameId !== 0) return;
    const page = this.#pages.get(documentId);
    if (page) {
      page.state = PAGE_LOADING_STATE.COMPLETE;
      this.#pages.set(documentId, page);
    }
    if (Date.now() - this.#lastFlush < FLUSH_THROTTLE_MS) return;
    this.flush().catch((e) => logger.debug('PageStore: flush failed', e));
  };

  // Main-frame responses carry no documentId. Chromium completes the
  // response before the document commits; Firefox may commit first.
  markPrivateServer({ tabId, url }) {
    const target = withoutFragment(url);
    for (const page of this.#pages.values()) {
      if (page.id === tabId && withoutFragment(page.url) === target) {
        page.isPrivateServer = true;
        this.#pages.set(page.documentId, page);
      }
    }
    this.#pendingPrivateServers.set(tabId, target);
  }

  // The caller mutates the returned page's stats in place, so every
  // hit is re-set to get those changes persisted.
  getPageForRequest(details) {
    const page = this.#findPageForRequest(details);
    if (page) this.#pages.set(page.documentId, page);
    return page;
  }

  #findPageForRequest({
    tabId,
    frameId,
    type,
    documentId,
    parentDocumentId,
    documentLifecycle,
    documentUrl,
    originUrl,
  }) {
    // Prerender docs were never seen by the user.
    if (documentLifecycle === 'prerender') return null;
    if (documentId) {
      const direct = this.#documentIndex.get(documentId);
      if (direct) return direct;
    }
    // Sub-frame request can fire before its own onCommitted, or
    // without a documentId (iframe HTML fetch). Fall back to parent.
    if (parentDocumentId) {
      const owner = this.#documentIndex.get(parentDocumentId);
      if (owner) {
        if (documentId) {
          this.#indexDocument(owner, documentId);
        }
        return owner;
      }
    }
    // Firefox sends some requests (e.g. from workers) with neither id.
    // Only same-site ones are attributed, so requests of a document
    // that is navigating away cannot land on its successor.
    if (!documentId && type !== 'main_frame' && frameId === 0) {
      const site = parse(documentUrl || originUrl)?.generalDomain;
      let top = null;
      for (const page of this.#pages.values()) {
        if (
          page.id === tabId &&
          (!top || page.committedAt >= top.committedAt)
        ) {
          top = page;
        }
      }
      if (site && parse(top?.url)?.generalDomain === site) return top;
    }
    return null;
  }
}
