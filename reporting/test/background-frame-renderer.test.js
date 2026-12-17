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

import sinon from 'sinon';
import { expect } from 'chai';

import {
  FrameSession,
  isBackgroundFrameSupported,
  withBackgroundFrame,
} from '../src/background-frame-renderer.js';
import { setLogLevel } from '../src/logger.js';

const ORIGIN = 'https://site.example';
const PAGE = `${ORIGIN}/page?id=1`;
const API = { type: 'xmlhttprequest', url: `${ORIGIN}/api` };
const ELSEWHERE = { type: 'script', url: 'https://cdn.example/lib.js' };
const FRAME_ID = 7;
const POLICY = 'connect-src http: https: data: blob:';

const h = (name, value) => ({ name, value });
const USER_COOKIE = h('Cookie', 'session=of-the-user');

const createSession = (options) =>
  new FrameSession({ url: PAGE, frameId: FRAME_ID, ...options });

const request = (overrides) => ({
  requestId: '1',
  frameId: FRAME_ID,
  type: 'sub_frame',
  method: 'GET',
  url: PAGE,
  requestHeaders: [],
  statusCode: 200,
  responseHeaders: [],
  ...overrides,
});
const sent = (session, overrides) =>
  session.onBeforeSendHeaders(request(overrides)).requestHeaders;
const received = (session, overrides) =>
  session.onHeadersReceived(request(overrides)).responseHeaders;
const valuesOf = (headers, name) =>
  headers
    .filter((header) => header.name.toLowerCase() === name.toLowerCase())
    .map((header) => header.value);

function createEvent() {
  const listeners = [];
  return {
    listeners,
    addListener: (listener) => listeners.push(listener),
    removeListener: (listener) =>
      listeners.splice(listeners.indexOf(listener), 1),
    emit: (...args) => listeners.map((listener) => listener(...args)),
  };
}

describe('background-frame-renderer', function () {
  let clock;

  before(function () {
    setLogLevel('off');
  });

  after(function () {
    setLogLevel('info');
  });

  beforeEach(function () {
    clock = sinon.useFakeTimers();
  });

  afterEach(function () {
    clock.restore();
  });

  describe('requests of the frame', function () {
    it('leaves the requests of others alone', function () {
      const session = createSession({ headers: { Cookie: 'a=1' } });
      const other = request({ frameId: 8, requestHeaders: [USER_COOKIE] });

      expect(session.onBeforeSendHeaders(other)).to.eql({});
      expect(session.onHeadersReceived(other)).to.eql({});
    });

    it('sends the cookies of the step instead of those of the user', function () {
      const accept = h('Accept', 'text/html');
      const requestHeaders = [
        accept,
        USER_COOKIE,
        h('authorization', 'Basic x'),
      ];
      const nested = { frameId: 9, frameAncestors: [{ frameId: FRAME_ID }] };
      const withCookies = createSession({ headers: { cookie: 'a=1; b=2' } });

      expect(sent(withCookies, { requestHeaders })).to.eql([
        accept,
        h('Cookie', 'a=1; b=2'),
      ]);
      expect(sent(createSession(), { requestHeaders })).to.eql([accept]);
      // a frame or a worker of the page asks as the page does
      expect(sent(withCookies, { ...API, ...nested, requestHeaders })).to.eql([
        accept,
        h('Cookie', 'a=1; b=2'),
      ]);
      expect(sent(withCookies, { ...ELSEWHERE, requestHeaders })).to.eql([
        accept,
      ]);
    });

    it('sends the other headers of the step with documents only', function () {
      const session = createSession({ headers: { 'Accept-Language': 'de' } });
      const requestHeaders = [h('accept-language', 'pl')];

      expect(sent(session, { requestHeaders })).to.eql([
        h('Accept-Language', 'de'),
      ]);
      expect(sent(session, { ...API, requestHeaders })).to.eql(requestHeaders);
    });

    it('keeps what answers set in the jar, and out of the browser', function () {
      const session = createSession({ headers: { Cookie: 'a=1' } });
      const responseHeaders = [
        h('Set-Cookie', 'session=s1; HttpOnly\na=; Max-Age=0'),
        h('set-cookie', 'other=o1; Secure'),
      ];

      expect(received(session, { responseHeaders })).to.eql([
        h('Cache-Control', 'no-store'),
        h('Content-Security-Policy', POLICY),
      ]);
      expect(String(session.jar)).to.equal('session=s1; other=o1');

      // nothing of other sites
      const elsewhere = { ...ELSEWHERE, responseHeaders };
      expect(valuesOf(received(session, elsewhere), 'Set-Cookie')).to.eql([]);
      expect(String(session.jar)).to.equal('session=s1; other=o1');
    });

    it('loads the document, scripts and their requests, and nothing else', function () {
      const session = createSession();
      const url = `${ORIGIN}/x`;

      for (const type of ['script', 'xmlhttprequest']) {
        expect(sent(session, { type, url }), type).to.eql([]);
      }
      for (const type of ['image', 'stylesheet', 'font', 'media', 'beacon']) {
        expect(sent(session, { type, url }), type).to.be.undefined;
      }
      expect(sent(session, { type: 'websocket', url: 'wss://site.example/x' }))
        .to.be.undefined;
      expect(
        session.onBeforeSendHeaders(
          request({ frameId: 9, frameAncestors: [{ frameId: FRAME_ID }] }),
        ),
      ).to.eql({ cancel: true });
    });

    it('keeps answers out of the cache, and lets documents be framed', function () {
      const session = createSession();
      const responseHeaders = [
        h('Cache-Control', 'public, max-age=3600'),
        h('Expires', 'Thu, 01 Jan 2099 00:00:00 GMT'),
        h('X-Frame-Options', 'SAMEORIGIN'),
        h('Content-Security-Policy', "a 'self'; frame-ancestors 'none'; b *"),
      ];

      for (let i = 0; i < 2; i += 1) {
        expect(received(session, { responseHeaders })).to.eql([
          h('Cache-Control', 'no-store'),
          h('Content-Security-Policy', `a 'self'; b *, ${POLICY}`),
        ]);
      }
      expect(received(session, { ...ELSEWHERE, responseHeaders })).to.eql([
        ...responseHeaders.slice(2),
        h('Cache-Control', 'no-store'),
      ]);
    });
  });

  describe('in a background page', function () {
    // Long after a frame is gone, by any measure of the renderer
    const LATER = 60 * 1000;
    let frame;
    let globals;

    beforeEach(function () {
      globals = { document: globalThis.document, chrome: globalThis.chrome };
      frame = {
        attributes: {},
        setAttribute: (name, value) => {
          frame.attributes[name] = value;
        },
        remove: () => {
          frame.isAttached = false;
        },
      };
      globalThis.document = {
        body: {
          appendChild: (element) => {
            element.isAttached = true;
          },
        },
        createElement: () => frame,
      };
      globalThis.chrome = {
        runtime: {
          getFrameId: (element) => (element === frame ? FRAME_ID : -1),
          getManifest: () => ({ permissions: ['webRequestBlocking'] }),
        },
        webRequest: {
          onBeforeSendHeaders: createEvent(),
          onHeadersReceived: createEvent(),
        },
      };
    });

    afterEach(function () {
      Object.assign(globalThis, globals);
    });

    const listenerCounts = () => [
      chrome.webRequest.onBeforeSendHeaders.listeners.length,
      chrome.webRequest.onHeadersReceived.listeners.length,
    ];

    it('is supported with a document and blocking listeners', function () {
      const { document } = globalThis;
      const { runtime } = chrome;
      const withoutIt = [
        () => delete globalThis.document,
        () => delete runtime.getFrameId,
        () => {
          runtime.getManifest = () => ({ permissions: ['webRequest'] });
        },
      ];

      expect(isBackgroundFrameSupported()).to.be.true;
      for (const remove of withoutIt) {
        const { getFrameId, getManifest } = runtime;
        remove();
        expect(isBackgroundFrameSupported(), String(remove)).to.be.false;
        Object.assign(globalThis, { document });
        Object.assign(runtime, { getFrameId, getManifest });
      }
    });

    it('takes no more requests for a frame that is gone, and leaves nothing behind', async function () {
      await withBackgroundFrame(PAGE, {}, async () => {});
      const { onBeforeSendHeaders, onHeadersReceived } = chrome.webRequest;
      const late = { ...API, requestHeaders: [USER_COOKIE] };

      expect(frame.attributes).to.eql({ sandbox: 'allow-scripts' });
      expect(frame.isAttached).to.be.false;
      expect(onBeforeSendHeaders.emit(request(late))).to.eql([
        { cancel: true },
      ]);
      expect(onBeforeSendHeaders.emit(request({ frameId: 8 }))).to.eql([{}]);
      expect(
        onHeadersReceived.emit(
          request({ ...API, responseHeaders: [h('Set-Cookie', 'late=1')] }),
        )[0].responseHeaders,
      ).to.not.deep.include(h('Set-Cookie', 'late=1'));

      clock.tick(LATER);
      expect(listenerCounts()).to.eql([0, 0]);
    });

    it('does not load a page that it cannot keep apart', async function () {
      const callback = sinon.spy();
      chrome.runtime.getFrameId = () => -1;

      await expect(withBackgroundFrame(PAGE, {}, callback)).to.be.rejected;
      clock.tick(LATER);

      expect(callback).to.not.have.been.called;
      expect(frame.src).to.be.undefined;
      expect(frame.isAttached).to.be.false;
      expect(listenerCounts()).to.eql([0, 0]);
    });
  });
});
