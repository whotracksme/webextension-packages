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
import {
  PermanentlyUnableToFetchUrlError,
  RateLimitedByServerError,
} from './errors.js';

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
 *
 * A page without an origin is a broken page. Its requests to its own site are
 * therefore answered as if it had the origin of that site, and the content
 * script (background-frame/doublefetch/sandbox.js) stands in for the cookies
 * and the storage that scripts expect.
 */

const SANDBOX_JS = 'background-frame/doublefetch/sandbox.js';
const CONTENT_SCRIPT_ID = 'wtm-doublefetch-frame';

// Shared with sandbox.js, and with offscreen/doublefetch/capture.js, which
// reads the rendered page here as well
const FRAME_NAME = 'wtm-doublefetch-frame';
const PORT_NAME = 'doublefetch:frame';

const FRAME_SANDBOX = 'allow-scripts';
const FRAME_POLICY = 'connect-src http: https: data: blob:';

// A page that checks the browser loads itself again once the check has
// passed. One that keeps loading never passes, and repeating a check is what
// gets a browser blocked.
export const MAX_DOCUMENTS = 3;

// The document, and what its scripts make of it
const LOADED_TYPES = ['sub_frame', 'script', 'xmlhttprequest'];
const CREDENTIAL_HEADERS = ['cookie', 'authorization'];

const COOKIE_SYNC_TIMEOUT = 1000;

// Pages send requests while they are closed, which the browser would send
// with the cookies of the user: listeners outlive the frame by this long.
const STRAGGLER_TIMEOUT = 10 * 1000;

const nameOf = (header) => header.name.toLowerCase();

// Several policies come joined by a comma, each with directives of its own
function withoutFrameAncestors(policies) {
  return policies
    .split(',')
    .map((policy) =>
      policy
        .split(';')
        .filter((directive) => !/^\s*frame-ancestors(\s|$)/i.test(directive))
        .join(';'),
    )
    .join(',');
}

// What the listeners of one rendering decide
export class FrameSession {
  #reject;
  #pendingSyncs = new Map();
  #lastSyncId = 0;
  #preflights = new Map();

  documents = 0;
  port = null;
  isClosed = false;

  constructor({ url, frameId, headers, treat429AsPermanentError = false }) {
    this.url = url;
    this.origin = new URL(url).origin;
    this.frameId = frameId;
    this.treat429AsPermanentError = treat429AsPermanentError;

    const given = Object.entries(headers || {}).map(([name, value]) => ({
      name,
      value,
    }));
    const isCookie = (header) => nameOf(header) === 'cookie';
    this.jar = CookieJar.fromHeader(given.find(isCookie)?.value);
    this.documentHeaders = given.filter((header) => !isCookie(header));

    // Never resolves, but rejects once the page cannot be rendered anymore.
    this.failure = new Promise((resolve, reject) => {
      this.#reject = reject;
    });
    this.failure.catch(() => {});
  }

  #fail(error) {
    logger.warn('Rendering in the background frame failed:', this.url, error);
    this.#reject(error);
    return { cancel: true };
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

  // Scripts report the cookies that they write through the port, and a page
  // can write one and load itself again right away. Nothing orders that
  // message and the request, but messages of one port keep their order: once
  // the page has answered, everything that it sent before has arrived.
  #cookiesOfScriptsArrived(port) {
    return new Promise((resolve) => {
      this.#lastSyncId += 1;
      const id = this.#lastSyncId;
      const done = () => {
        clearTimeout(timer);
        this.#pendingSyncs.delete(id);
        resolve();
      };
      const timer = setTimeout(done, COOKIE_SYNC_TIMEOUT);
      this.#pendingSyncs.set(id, done);
      try {
        port.postMessage({ type: 'sync', id });
      } catch {
        done();
      }
    });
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
      // The page has no origin, and says so. Sites are told the one that
      // they know instead, the way a page that is not sandboxed tells them:
      // not at all when it reads from its own site.
      if (name === 'origin' && header.value === 'null') {
        if (!isSameOrigin || !['GET', 'HEAD'].includes(details.method)) {
          requestHeaders.push({ name: header.name, value: this.origin });
        }
      } else if (name === 'sec-fetch-site' && isSameOrigin) {
        requestHeaders.push({ name: header.name, value: 'same-origin' });
      } else {
        requestHeaders.push(header);
      }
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

    const isSameOrigin = this.#isSameOrigin(details);
    if (isDocument) {
      // The jar and the content script are for the site of the step
      if (!isSameOrigin) {
        return this.#fail(
          new PermanentlyUnableToFetchUrlError(
            `Unable to render ${this.url}: the page left the site (for ${new URL(details.url).origin})`,
          ),
        );
      }
      this.documents += 1;
      if (this.documents > MAX_DOCUMENTS) {
        return this.#fail(
          new PermanentlyUnableToFetchUrlError(
            `Unable to render ${this.url}: the page keeps loading again (limit: ${MAX_DOCUMENTS} documents)`,
          ),
        );
      }
    }

    // What the browser asks permission for is what the answer has to allow
    if (details.method === 'OPTIONS' && isSameOrigin) {
      const requested = (name) =>
        details.requestHeaders.find((header) => nameOf(header) === name)?.value;
      const method = requested('access-control-request-method');
      if (method) {
        this.#preflights.set(details.requestId, {
          method,
          headers: requested('access-control-request-headers'),
        });
      }
    }

    const rewrite = () => ({
      requestHeaders: this.#requestHeadersFor(details),
    });
    return isSameOrigin && this.port
      ? this.#cookiesOfScriptsArrived(this.port).then(rewrite)
      : rewrite();
  }

  // The browser lets the page read an answer only if the answer allows it
  // for the origin of the page (CORS), which is none ("null").
  #withAnswerAllowed(details, responseHeaders) {
    if (!this.#isSameOrigin(details)) {
      // Allowed by the site that answered, for the origin that it was told
      return responseHeaders.map((header) =>
        nameOf(header) === 'access-control-allow-origin' &&
        header.value === this.origin
          ? { ...header, value: 'null' }
          : header,
      );
    }

    // The own site of a page has nothing to allow
    const allowed = responseHeaders.filter(
      (header) => !nameOf(header).startsWith('access-control-'),
    );
    const names = allowed.map(({ name }) => name).join(', ');
    allowed.push(
      { name: 'Access-Control-Allow-Origin', value: 'null' },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
      { name: 'Access-Control-Expose-Headers', value: names },
    );
    const preflight = this.#preflights.get(details.requestId);
    if (preflight) {
      this.#preflights.delete(details.requestId);
      allowed.push({
        name: 'Access-Control-Allow-Methods',
        value: preflight.method,
      });
      if (preflight.headers) {
        allowed.push({
          name: 'Access-Control-Allow-Headers',
          value: preflight.headers,
        });
      }
    }
    return allowed;
  }

  onHeadersReceived(details) {
    if (!this.#isFromFrame(details)) {
      return {};
    }
    const isDocument = this.#isDocument(details);
    if (isDocument && details.statusCode === 429) {
      // Loading the page for a visitor who asked too often is more requests
      const msg = `Unable to render ${this.url}: the server answered with 429 (too many requests) for ${details.url}`;
      return this.#fail(
        this.treat429AsPermanentError
          ? new PermanentlyUnableToFetchUrlError(msg)
          : new RateLimitedByServerError(msg),
      );
    }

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
      return { responseHeaders };
    }
    return {
      responseHeaders: this.#withAnswerAllowed(details, responseHeaders),
    };
  }

  // The content script is registered for the whole site, so it also runs in
  // the pages that the user has open. Those are not listened to.
  onConnect(port) {
    if (port.name !== PORT_NAME) {
      return;
    }
    const { sender } = port;
    if (
      sender?.tab ||
      !sender?.url?.startsWith(`${this.origin}/`) ||
      (sender.frameId !== undefined && sender.frameId !== this.frameId)
    ) {
      logger.warn('Ignoring a port that is not of the background frame');
      port.disconnect();
      return;
    }

    this.port = port;
    port.onDisconnect.addListener(() => {
      if (this.port === port) {
        this.port = null;
      }
      [...this.#pendingSyncs.values()].forEach((done) => done());
    });
    port.onMessage.addListener((message) => {
      if (message?.type === 'cookie') {
        this.jar.set(message.cookie);
      } else if (message?.type === 'synced') {
        this.#pendingSyncs.get(message.id)?.();
      }
    });
  }
}

export function isBackgroundFrameSupported() {
  return (
    typeof document !== 'undefined' &&
    !!document.body &&
    typeof chrome?.runtime?.getFrameId === 'function' &&
    !!chrome?.webRequest?.onBeforeSendHeaders &&
    !!chrome?.webRequest?.onHeadersReceived &&
    !!chrome.runtime
      .getManifest()
      .permissions?.includes('webRequestBlocking') &&
    !!chrome?.scripting?.registerContentScripts
  );
}

/**
 * Loads the URL in a frame, and calls "asyncCallback" while it is there, with
 * a promise that never resolves, but rejects if the page cannot be rendered.
 */
export async function withBackgroundFrame(
  url,
  { headers, treat429AsPermanentError },
  asyncCallback,
) {
  const { runtime, scripting, webRequest } = chrome;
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
    const session = new FrameSession({
      url,
      frameId,
      headers,
      treat429AsPermanentError,
    });

    const onBeforeSendHeaders = (details) =>
      session.onBeforeSendHeaders(details);
    const onHeadersReceived = (details) => session.onHeadersReceived(details);
    const onConnect = (port) => session.onConnect(port);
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
    runtime.onConnect.addListener(onConnect);
    cleanups.unshift(() => {
      session.isClosed = true;
      runtime.onConnect.removeListener(onConnect);
      setTimeout(() => {
        webRequest.onBeforeSendHeaders.removeListener(onBeforeSendHeaders);
        webRequest.onHeadersReceived.removeListener(onHeadersReceived);
      }, STRAGGLER_TIMEOUT);
    });

    // A leftover of a background that was stopped while rendering
    await scripting
      .unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] })
      .catch(() => {});
    const { protocol, hostname } = new URL(url);
    await scripting.registerContentScripts([
      {
        id: CONTENT_SCRIPT_ID,
        // Note: match patterns have no port, so this covers any port on the host.
        matches: [`${protocol}//${hostname}/*`],
        js: [SANDBOX_JS],
        runAt: 'document_start',
        allFrames: true,
        persistAcrossSessions: false,
      },
    ]);
    cleanups.push(() =>
      scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] }),
    );

    frame.src = url;

    return await asyncCallback(session.failure);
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
