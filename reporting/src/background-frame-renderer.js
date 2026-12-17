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

import logger from './logger.js';
import CookieJar from './cookie-jar.js';

/**
 * Renders the page of a dynamic double-fetch step in a frame of the
 * background page, for browsers without offscreen documents.
 *
 * To the browser, such a frame is the same site as the tabs of the user, with
 * their cookies and their storage. Three things keep the page away from them:
 *
 * 1. The sandbox gives the page an origin of its own, for which the browser
 *    has neither cookies nor storage, whatever a script tries.
 * 2. Every request of the frame is sent with the cookies of a jar instead,
 *    which lives for one rendering. Answers store their cookies there and
 *    never in the browser, and none of them is kept in its cache.
 * 3. A policy forbids WebSockets, which listeners only see with a permission
 *    of its own.
 */

// Shared with offscreen/doublefetch/capture.js, which reads the rendered page
// here as well
const FRAME_NAME = 'wtm-doublefetch-frame';

const FRAME_SANDBOX = 'allow-scripts';
const FRAME_POLICY = 'connect-src http: https: data: blob:';

// The document, and what its scripts make of it
const LOADED_TYPES = ['sub_frame', 'script', 'xmlhttprequest'];
const CREDENTIAL_HEADERS = ['cookie', 'authorization'];

// Pages send requests while they are closed, which the browser would send
// with the cookies of the user: listeners outlive the frame by this long.
const STRAGGLER_TIMEOUT = 10 * 1000;

const nameOf = (header) => header.name.toLowerCase();

function withoutFrameAncestors(policy) {
  return policy
    .split(';')
    .filter((directive) => !/^\s*frame-ancestors(\s|$)/i.test(directive))
    .join(';');
}

// What the listeners of one rendering decide
export class FrameSession {
  isClosed = false;

  constructor({ url, frameId, headers }) {
    this.origin = new URL(url).origin;
    this.frameId = frameId;

    const given = Object.entries(headers || {}).map(([name, value]) => ({
      name,
      value,
    }));
    const isCookie = (header) => nameOf(header) === 'cookie';
    this.jar = CookieJar.fromHeader(given.find(isCookie)?.value);
    this.documentHeaders = given.filter((header) => !isCookie(header));
  }

  // Frames and workers of the page make requests of their own
  #isFromFrame({ frameId, frameAncestors }) {
    return (
      frameId === this.frameId ||
      !!frameAncestors?.some((ancestor) => ancestor.frameId === this.frameId)
    );
  }

  #isDocument({ type, frameId }) {
    return type === 'sub_frame' && frameId === this.frameId;
  }

  #isSameOrigin({ url }) {
    return new URL(url).origin === this.origin;
  }

  #requestHeadersFor(details) {
    const isDocument = this.#isDocument(details);
    const isSameOrigin = this.#isSameOrigin(details);
    const replaced = isDocument ? this.documentHeaders.map(nameOf) : [];

    const requestHeaders = [];
    for (const header of details.requestHeaders) {
      const name = nameOf(header);
      if (CREDENTIAL_HEADERS.includes(name) || replaced.includes(name)) {
        continue;
      }
      requestHeaders.push(header);
    }

    if (isDocument) {
      requestHeaders.push(...this.documentHeaders);
    }
    const cookie = isSameOrigin ? String(this.jar) : '';
    if (cookie) {
      requestHeaders.push({ name: 'Cookie', value: cookie });
    }
    return requestHeaders;
  }

  onBeforeSendHeaders(details) {
    if (!this.#isFromFrame(details)) {
      return {};
    }
    const isDocument = this.#isDocument(details);
    if (
      this.isClosed ||
      !LOADED_TYPES.includes(details.type) ||
      (details.type === 'sub_frame' && !isDocument)
    ) {
      return { cancel: true };
    }

    return { requestHeaders: this.#requestHeadersFor(details) };
  }

  onHeadersReceived(details) {
    if (!this.#isFromFrame(details)) {
      return {};
    }
    const isDocument = this.#isDocument(details);
    const isSameOrigin = this.#isSameOrigin(details);
    const responseHeaders = [];
    let policy = FRAME_POLICY;
    for (const header of details.responseHeaders) {
      switch (nameOf(header)) {
        case 'cache-control':
        case 'expires':
          break;
        case 'set-cookie':
          // Multiple headers come joined by a new line
          if (isSameOrigin) {
            header.value.split('\n').forEach((cookie) => this.jar.set(cookie));
          }
          break;
        case 'x-frame-options':
          if (!isDocument) {
            responseHeaders.push(header);
          }
          break;
        case 'content-security-policy':
          if (isDocument) {
            // A comma separates policies, which all apply
            policy = `${withoutFrameAncestors(header.value)}, ${policy}`;
          } else {
            responseHeaders.push(header);
          }
          break;
        default:
          responseHeaders.push(header);
      }
    }
    responseHeaders.push({ name: 'Cache-Control', value: 'no-store' });

    if (isDocument) {
      responseHeaders.push({ name: 'Content-Security-Policy', value: policy });
    }
    return { responseHeaders };
  }
}

export function isBackgroundFrameSupported() {
  return (
    typeof document !== 'undefined' &&
    !!document.body &&
    typeof chrome?.runtime?.getFrameId === 'function' &&
    !!chrome?.webRequest?.onBeforeSendHeaders &&
    !!chrome?.webRequest?.onHeadersReceived &&
    !!chrome.runtime.getManifest().permissions?.includes('webRequestBlocking')
  );
}

// Loads the URL in a frame, and calls "asyncCallback" while it is there.
export async function withBackgroundFrame(url, { headers }, asyncCallback) {
  const { runtime, webRequest } = chrome;
  const cleanups = [];
  try {
    // An empty frame makes no request, but has the ID that tells its requests
    // apart from all others: listening comes before loading.
    const frame = document.createElement('iframe');
    frame.name = FRAME_NAME;
    frame.setAttribute('sandbox', FRAME_SANDBOX);
    // The size of a desktop window, for the layout that a tab would have
    frame.width = 1280;
    frame.height = 800;
    document.body.appendChild(frame);
    cleanups.push(() => frame.remove());

    const frameId = runtime.getFrameId(frame);
    if (!(frameId > 0)) {
      throw new Error(`Unexpected ID of the background frame: ${frameId}`);
    }
    const session = new FrameSession({ url, frameId, headers });

    const onBeforeSendHeaders = (details) =>
      session.onBeforeSendHeaders(details);
    const onHeadersReceived = (details) => session.onHeadersReceived(details);
    // WebSockets as well, for extensions that are allowed to see them
    webRequest.onBeforeSendHeaders.addListener(
      onBeforeSendHeaders,
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      ['blocking', 'requestHeaders'],
    );
    webRequest.onHeadersReceived.addListener(
      onHeadersReceived,
      { urls: ['http://*/*', 'https://*/*'] },
      ['blocking', 'responseHeaders'],
    );
    cleanups.unshift(() => {
      session.isClosed = true;
      setTimeout(() => {
        webRequest.onBeforeSendHeaders.removeListener(onBeforeSendHeaders);
        webRequest.onHeadersReceived.removeListener(onHeadersReceived);
      }, STRAGGLER_TIMEOUT);
    });

    frame.src = url;

    return await asyncCallback();
  } finally {
    for (const cleanup of cleanups) {
      try {
        await cleanup();
      } catch (e) {
        logger.warn('Unexpected error while cleaning up resources:', e);
      }
    }
  }
}
