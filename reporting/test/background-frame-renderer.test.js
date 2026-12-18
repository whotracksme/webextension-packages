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
  MAX_DOCUMENTS,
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

function connect(session, { name = 'doublefetch:frame', sender = {} } = {}) {
  const port = {
    name,
    sender: sender && { url: PAGE, ...sender },
    posted: [],
    isDisconnected: false,
    onMessage: createEvent(),
    onDisconnect: createEvent(),
    postMessage: (message) => port.posted.push(message),
    disconnect: () => {
      port.isDisconnected = true;
    },
  };
  session.onConnect(port);
  return port;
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
      expect(session.documents).to.equal(0);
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

    it('lets documents be framed whichever of their policies forbids it', function () {
      const session = createSession();
      const policyFor = (policies) =>
        valuesOf(
          received(session, {
            responseHeaders: [h('Content-Security-Policy', policies)],
          }),
          'Content-Security-Policy',
        );

      // two headers, as the browser hands them over
      expect(policyFor("a 'self', frame-ancestors 'none'")).to.eql([
        `a 'self',, ${POLICY}`,
      ]);
      expect(
        policyFor("a 'self'; frame-ancestors 'self', b *; Frame-Ancestors *"),
      ).to.eql([`a 'self', b *, ${POLICY}`]);
    });
  });

  describe('documents of the frame', function () {
    it('counts and judges documents only', function () {
      const session = createSession();

      for (let i = 0; i <= MAX_DOCUMENTS; i += 1) {
        expect(sent(session, API)).to.eql([]);
      }
      expect(received(session, { ...API, statusCode: 429 })).to.be.an('array');
      expect(session.documents).to.equal(0);
    });
  });

  describe('the origin that the sandbox takes away', function () {
    const fromSandbox = [
      h('Origin', 'null'),
      h('Sec-Fetch-Site', 'cross-site'),
    ];
    const allowOrigin = (value) => h('Access-Control-Allow-Origin', value);

    it('asks sites the way a page of the site does', function () {
      const session = createSession();
      const sameOrigin = h('Sec-Fetch-Site', 'same-origin');
      const asked = (overrides) =>
        sent(session, { ...API, requestHeaders: fromSandbox, ...overrides });

      expect(asked()).to.eql([sameOrigin]);
      expect(asked({ method: 'POST' })).to.eql([
        h('Origin', ORIGIN),
        sameOrigin,
      ]);
      expect(asked(ELSEWHERE)).to.eql([h('Origin', ORIGIN), fromSandbox[1]]);
    });

    it('lets the page read the answers of its own site', function () {
      const session = createSession();
      const preflight = { ...API, requestId: '5', method: 'OPTIONS' };
      const allowed = [allowOrigin('null')];
      allowed.push(h('Access-Control-Allow-Credentials', 'true'));

      expect(
        received(session, {
          ...API,
          responseHeaders: [
            h('X-Total', '2'),
            allowOrigin('https://x.example'),
          ],
        }),
      ).to.eql([
        h('X-Total', '2'),
        h('Cache-Control', 'no-store'),
        ...allowed,
        h('Access-Control-Expose-Headers', 'X-Total, Cache-Control'),
      ]);

      sent(session, {
        ...preflight,
        requestHeaders: [
          h('Access-Control-Request-Method', 'POST'),
          h('Access-Control-Request-Headers', 'content-type'),
        ],
      });
      expect(received(session, preflight)).to.include.deep.members([
        h('Access-Control-Allow-Methods', 'POST'),
        h('Access-Control-Allow-Headers', 'content-type'),
      ]);
    });

    it('leaves it to other sites whether the page may read their answers', function () {
      const session = createSession();
      const allowedFor = (value) =>
        received(session, {
          ...ELSEWHERE,
          responseHeaders: [allowOrigin(value)],
        })[0].value;

      expect(allowedFor(ORIGIN)).to.equal('null');
      expect(allowedFor('*')).to.equal('*');
      expect(allowedFor('https://x.example')).to.equal('https://x.example');
    });
  });

  describe('the content script', function () {
    it('is not listened to in the pages of the user', function () {
      const session = createSession();
      const strangers = [
        { tab: { id: 3 } },
        { url: 'https://other.example/' },
        { url: `${ORIGIN}.evil.example/` },
        { frameId: 8 },
        null,
      ];

      for (const sender of strangers) {
        const port = connect(session, { sender });
        expect(port.isDisconnected, JSON.stringify(sender)).to.be.true;
        expect(port.onMessage.listeners).to.be.empty;
      }
      expect(connect(session, { name: 'other' }).isDisconnected).to.be.false;
      expect(session.port).to.be.null;
    });

    it('is asked for the cookies of scripts before a request is sent', async function () {
      const session = createSession({ headers: { Cookie: 'a=1' } });
      const before = connect(session);
      const port = connect(session);
      before.onDisconnect.emit(before);

      expect(sent(session, ELSEWHERE)).to.eql([]);
      const pending = session.onBeforeSendHeaders(request());
      const [{ id }] = port.posted;
      port.onMessage.emit({ type: 'cookie', cookie: 'token=t1; path=/' });
      port.onMessage.emit({ type: 'synced', id });

      expect(before.posted).to.be.empty;
      expect(port.posted).to.eql([{ type: 'sync', id }]);
      expect((await pending).requestHeaders).to.eql([
        h('Cookie', 'a=1; token=t1'),
      ]);
    });

    it('is not waited for if it does not answer, or is gone', async function () {
      const session = createSession();
      const port = connect(session);
      let count = 0;
      const send = () =>
        session.onBeforeSendHeaders(request()).then(() => {
          count += 1;
        });

      send();
      await clock.tickAsync(999);
      expect(count).to.equal(0);
      await clock.tickAsync(1);
      expect(count).to.equal(1);

      send();
      port.onDisconnect.emit(port);
      await clock.tickAsync(0);
      expect(count).to.equal(2);
      expect(session.port).to.be.null;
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
          onConnect: createEvent(),
        },
        webRequest: {
          onBeforeSendHeaders: createEvent(),
          onHeadersReceived: createEvent(),
        },
        scripting: {
          registerContentScripts: sinon.stub().resolves(),
          unregisterContentScripts: sinon.stub().resolves(),
        },
      };
    });

    afterEach(function () {
      Object.assign(globalThis, globals);
    });

    const listenerCounts = () => [
      chrome.webRequest.onBeforeSendHeaders.listeners.length,
      chrome.webRequest.onHeadersReceived.listeners.length,
      chrome.runtime.onConnect.listeners.length,
    ];

    it('is supported with a document, blocking listeners and content scripts', function () {
      const { document } = globalThis;
      const { runtime, scripting } = chrome;
      const withoutIt = [
        () => delete globalThis.document,
        () => delete chrome.scripting,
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
        Object.assign(chrome, { scripting });
        Object.assign(runtime, { getFrameId, getManifest });
      }
    });

    it('fails a step whose page cannot be rendered', async function () {
      await expect(
        withBackgroundFrame(PAGE, {}, async (pendingFailure) => {
          chrome.webRequest.onHeadersReceived.emit(
            request({ statusCode: 429 }),
          );
          return pendingFailure;
        }),
      ).to.be.rejectedWith(/429/);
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
      expect(listenerCounts()).to.eql([0, 0, 0]);
      sinon.assert.callOrder(
        chrome.scripting.unregisterContentScripts,
        chrome.scripting.registerContentScripts,
        chrome.scripting.unregisterContentScripts,
      );
    });

    it('does not load a page that it cannot keep apart', async function () {
      const callback = sinon.spy();
      const failures = [
        () => chrome.scripting.registerContentScripts.rejects(new Error('x')),
        () => {
          chrome.runtime.getFrameId = () => -1;
        },
      ];

      for (const fail of failures) {
        fail();
        await expect(withBackgroundFrame(PAGE, {}, callback)).to.be.rejected;
        clock.tick(LATER);

        expect(callback).to.not.have.been.called;
        expect(frame.src).to.be.undefined;
        expect(frame.isAttached).to.be.false;
        expect(listenerCounts()).to.eql([0, 0, 0]);
      }
    });
  });
});
