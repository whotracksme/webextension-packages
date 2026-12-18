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

import { expect } from 'chai';
import sinon from 'sinon';

import {
  anonymousHttpGet,
  replacePlaceholders,
  findPlaceholders,
  buildDependencyGraph,
} from '../src/http.js';

describe('#anonymousHttpGet with headers, where requests can be blocked', function () {
  const PAGE = 'https://site.example/page';
  const { onBeforeSendHeaders } = chrome.webRequest;
  const browsers = {
    Firefox: {
      extensionUrl: 'moz-extension://uuid/',
      own: {
        originUrl: 'moz-extension://uuid/_generated_background_page.html',
      },
      other: { originUrl: 'moz-extension://other/page.html' },
    },
    Chromium: {
      extensionUrl: 'chrome-extension://id/',
      own: { initiator: 'chrome-extension://id' },
      other: { initiator: 'chrome-extension://idx' },
    },
  };

  beforeEach(function () {
    chrome.runtime.getManifest.returns({ permissions: ['webRequestBlocking'] });
    sinon.stub(globalThis, 'fetch');
  });

  afterEach(function () {
    globalThis.fetch.restore();
    chrome.runtime.getManifest.flush();
    chrome.runtime.getURL.flush();
  });

  for (const [browser, { extensionUrl, own, other }] of Object.entries(
    browsers,
  )) {
    it(`overrides them for the requests of the extension only, until it has its answer (${browser})`, async function () {
      const request = {
        url: PAGE,
        method: 'GET',
        type: 'xmlhttprequest',
        tabId: -1,
        requestHeaders: [{ name: 'Cookie', value: 'of-the-user' }],
        ...own,
      };
      const override = { requestHeaders: [{ name: 'Cookie', value: 'a=1' }] };
      const seen = {};
      let handler;
      chrome.runtime.getURL.returns(extensionUrl);
      fetch.callsFake(async () => {
        [handler, seen.filter] = onBeforeSendHeaders.addListener.lastCall.args;
        seen.fromOthers = [
          { ...request, ...other },
          { ...request, originUrl: 'https://site.example/', initiator: PAGE },
          { ...request, originUrl: undefined, initiator: undefined },
          { ...request, url: `${PAGE}?other` },
          { ...request, method: 'POST' },
        ].map((details) => handler(details));
        // the second one after a redirect to the same URL
        seen.fromExtension = [handler(request), handler(request)];
        seen.listening = onBeforeSendHeaders.hasListener(handler);
        return new Response('<html/>');
      });

      const html = await anonymousHttpGet(PAGE, { headers: { Cookie: 'a=1' } });

      expect(html).to.equal('<html/>');
      expect(seen).to.eql({
        filter: { urls: ['https://site.example/*'], tabId: -1 },
        fromOthers: [{}, {}, {}, {}, {}],
        fromExtension: [override, override],
        listening: true,
      });
      expect(onBeforeSendHeaders.hasListener(handler)).to.be.false;
    });
  }

  it('fails if the request was made without them', async function () {
    chrome.runtime.getURL.returns('moz-extension://uuid/');
    fetch.callsFake(async () => new Response('<html/>'));

    await expect(
      anonymousHttpGet(PAGE, { headers: { Cookie: 'a=1' } }),
    ).to.be.rejected.and.eventually.include({
      name: 'UnableToOverrideHeadersError',
      isPermanentError: true,
    });
    const [handler] = onBeforeSendHeaders.addListener.lastCall.args;
    expect(onBeforeSendHeaders.hasListener(handler)).to.be.false;
  });

  it('does not take a request that failed for one without them', async function () {
    fetch.rejects(new TypeError('NetworkError'));

    await expect(
      anonymousHttpGet(PAGE, { headers: { Cookie: 'a=1' } }),
    ).to.be.rejected.and.eventually.include({
      name: 'TemporarilyUnableToFetchUrlError',
    });
  });
});

describe('#replacePlaceholders', function () {
  const emptyContext = {
    cookie: new Map(),
  };

  const cookie_x_to_y = {
    cookie: new Map([['x', 'y']]),
  };

  it('should work with empty strings', function () {
    expect(replacePlaceholders({ key: '' }, emptyContext)).to.eql({ key: '' });
  });

  it('should work with expressions without placeholders', function () {
    expect(replacePlaceholders({ key: 'foo' }, emptyContext)).to.eql({
      key: 'foo',
    });
  });

  it('should replace one placeholder in the start', function () {
    expect(
      replacePlaceholders({ key: '{{cookie:x}};bar' }, cookie_x_to_y),
    ).to.eql({ key: 'y;bar' });
  });

  it('should replace one placeholder in the middle', function () {
    expect(
      replacePlaceholders({ key: 'foo={{cookie:x}};bar' }, cookie_x_to_y),
    ).to.eql({ key: 'foo=y;bar' });
  });

  it('should replace one placeholder at the end', function () {
    expect(
      replacePlaceholders({ key: 'foo={{cookie:x}}' }, cookie_x_to_y),
    ).to.eql({ key: 'foo=y' });
  });

  it('should support multiple placeholders', function () {
    expect(
      replacePlaceholders(
        { key: 'foo={{cookie:x}};bar={{cookie:x}}' },
        cookie_x_to_y,
      ),
    ).to.eql({ key: 'foo=y;bar=y' });
  });

  describe('should support short-circut placeholders with "||"', function () {
    it('with left-side argument present', function () {
      expect(
        replacePlaceholders(
          { key: 'foo={{cookie:x||cookie:MISSING}}' },
          cookie_x_to_y,
        ),
      ).to.eql({ key: 'foo=y' });
    });

    it('with right-side argument present', function () {
      expect(
        replacePlaceholders(
          { key: 'foo={{cookie:MISSING||cookie:x}}' },
          cookie_x_to_y,
        ),
      ).to.eql({ key: 'foo=y' });
    });

    it('falling back to empty if none arguments are present', function () {
      expect(
        replacePlaceholders(
          { key: 'foo={{cookie:MISSING||cookie:ALSO_MISSING}}' },
          cookie_x_to_y,
        ),
      ).to.eql({ key: 'foo=' });
    });

    it('left-argument should win', function () {
      const ctx = {
        cookie: new Map([
          ['left', 'left-won'],
          ['right', 'right-won'],
        ]),
      };
      expect(
        replacePlaceholders({ key: 'foo={{cookie:left||cookie:right}}' }, ctx),
      ).to.eql({ key: 'foo=left-won' });
    });

    it('blank values do not win, even if present', function () {
      const ctx = {
        cookie: new Map([
          ['left', ''],
          ['right', 'right'],
        ]),
      };
      expect(
        replacePlaceholders({ key: 'foo={{cookie:left||cookie:right}}' }, ctx),
      ).to.eql({ key: 'foo=right' });
    });
  });
});

describe('#replacePlaceholders with borrowed cookies', function () {
  const ctx = {
    cookie: new Map(),
    safecookie: new Map([['aws-waf-token', 'the-token']]),
  };
  const resolve = (template) => replacePlaceholders({ C: template }, ctx).C;

  it('should resolve a borrowed cookie', function () {
    expect(resolve('t={{safecookie:aws-waf-token}}')).to.eql('t=the-token');
  });

  it('should be empty if the cookie was not borrowed', function () {
    expect(resolve('{{safecookie:cf_clearance}}')).to.eql('');
  });

  it('should take part in "||" alternatives', function () {
    expect(resolve('{{cookie:absent||safecookie:aws-waf-token}}')).to.eql(
      'the-token',
    );
  });

  it('should still reject an unsupported placeholder type', function () {
    expect(() => resolve('{{cookies:x}}')).to.throw(/Unsupported expression/);
  });
});

describe('#findPlaceholders', function () {
  it('should work with empty strings', function () {
    expect(findPlaceholders('')).to.eql([]);
  });

  it('should work when there are no placeholders', function () {
    expect(findPlaceholders('foo')).to.eql([]);
  });

  it('should find one placeholder', function () {
    expect(findPlaceholders('x={{cookie:foo}}')).to.eql(['cookie:foo']);
  });

  it('should find multiple placeholders', function () {
    expect(findPlaceholders('x={{foo}};y={{bar}}')).to.eql(['foo', 'bar']);
  });

  it('should support the reuse of placeholders', function () {
    expect(findPlaceholders('x={{foo}};y={{foo}}')).to.eql(['foo', 'foo']);
  });

  it('should support (ill-formed) empty placeholders', function () {
    expect(findPlaceholders('x={{}}')).to.eql(['']);
  });

  it('should support broken texts gracefully', function () {
    expect(findPlaceholders('x={{} }')).to.eql([]);
    expect(findPlaceholders('x={{ {{}}')).to.eql([' {{']);
    expect(findPlaceholders('x={{')).to.eql([]);
    expect(findPlaceholders('x={{foo')).to.eql([]);
    expect(findPlaceholders('}}{{')).to.eql([]);
  });

  describe('should support short-circuit evaluation with "||"', function () {
    expect(findPlaceholders('abc={{foo||bar}}')).to.eql(['foo||bar']);
  });
});

describe('#buildDependencyGraph with a prefilled context', function () {
  const borrowed = { safecookie: new Map([['aws-waf-token', 'the-token']]) };
  const nextStep = { headers: { Cookie: 't={{safecookie:aws-waf-token}}' } };

  it('should not wait for a borrowed cookie', function () {
    expect(buildDependencyGraph(nextStep, borrowed).allReady).to.eql(true);
  });

  it('should not wait for a value that an earlier step captured', function () {
    const ctx = { cookie: new Map([['FOO', 'captured by an earlier step']]) };
    expect(
      buildDependencyGraph({ headers: { Cookie: '{{cookie:FOO}}' } }, ctx)
        .allReady,
    ).to.eql(true);
  });

  it('should not wait for a borrowed cookie that is absent', function () {
    // it is fixed before the first request, so it will never arrive
    expect(
      buildDependencyGraph(nextStep, { safecookie: new Map() }).allReady,
    ).to.eql(true);
  });

  it('should still wait if another source could provide it', function () {
    const graph = buildDependencyGraph(
      { headers: { Cookie: 'x={{safecookie:absent||cookie:FOO}}' } },
      { safecookie: new Map() },
    );
    expect(graph.allReady).to.eql(false);

    graph.onChange('cookie', 'FOO', 'arrived with the response');
    expect(graph.allReady).to.eql(true);
  });

  it('should still wait for the parts that are missing', function () {
    const graph = buildDependencyGraph(
      {
        headers: {
          Cookie: 't={{safecookie:aws-waf-token}};S={{param:from-response}}',
        },
      },
      borrowed,
    );
    expect(graph.allReady).to.eql(false);

    let onReadyCalled = 0;
    graph.onReady = () => {
      onReadyCalled += 1;
    };
    graph.onChange('param', 'from-response', 'dummy value');
    expect(onReadyCalled).to.eql(1);
    expect(graph.allReady).to.eql(true);
  });
});

describe('#buildDependencyGraph with "requires"', function () {
  const noCookies = { safecookie: new Map() };

  it('should wait for a required value that no header uses', function () {
    const graph = buildDependencyGraph(
      { requires: ['{{param:from-response}}'], headers: { Cookie: 'x=1' } },
      noCookies,
    );
    expect(graph.allReady).to.eql(false);

    graph.onChange('param', 'from-response', 'arrived with the second request');
    expect(graph.allReady).to.eql(true);
  });

  it('should wait even if the step has no headers at all', function () {
    expect(
      buildDependencyGraph({ requires: ['{{param:never-seen}}'] }, noCookies)
        .allReady,
    ).to.eql(false);
  });

  it('should not wait for a required borrowed cookie that is absent', function () {
    // it can never arrive, so the step runs and fails on its own check
    expect(
      buildDependencyGraph(
        { requires: ['{{safecookie:cf_clearance}}'] },
        noCookies,
      ).allReady,
    ).to.eql(true);
  });
});

describe('#buildDependencyGraph', function () {
  it('should be immediately ready if there is no next step', function () {
    expect(buildDependencyGraph(undefined).allReady).to.eql(true);
  });

  it('should be immediately ready if there are no dependencies', function () {
    expect(buildDependencyGraph({}).allReady).to.eql(true);
    expect(
      buildDependencyGraph({
        headers: {},
      }).allReady,
    ).to.eql(true);
    expect(
      buildDependencyGraph({
        headers: {
          SomeHeader: 'some text, but no placeholder',
        },
      }).allReady,
    ).to.eql(true);
  });

  it('should not resolve immediately, but when its single dependency is resolved', function () {
    const graph = buildDependencyGraph({
      headers: {
        Cookie: 'some text, with {{cookie:FOO}} placeholder',
      },
    });
    expect(graph.allReady).to.eql(false);

    let onReadyCalled = 0;
    graph.onReady = () => {
      onReadyCalled += 1;
    };

    graph.onChange('cookie', 'FOO', 'dummy value');
    expect(onReadyCalled).to.eql(1);
    expect(graph.allReady).to.eql(true);
  });

  it('should not resolve when both dependencies are ready', function () {
    const graph = buildDependencyGraph({
      headers: {
        Cookie: 'first={{cookie:X}};second={{cookie:Y}}',
      },
    });
    expect(graph.allReady).to.eql(false);

    let onReadyCalled = 0;
    graph.onReady = () => {
      onReadyCalled += 1;
    };

    // not yet resolved, one missing
    graph.onChange('cookie', 'X', 'dummy value');
    expect(onReadyCalled).to.eql(0);
    expect(graph.allReady).to.eql(false);

    // ... but now both are ready
    graph.onChange('cookie', 'Y', 'dummy value');
    expect(onReadyCalled).to.eql(1);
    expect(graph.allReady).to.eql(true);
  });

  it('should support short-circuit "||" expressions', function () {
    const graph = buildDependencyGraph({
      headers: {
        Cookie:
          'first={{cookie:X1||cookie:X2}};second={{cookie:Y1||cookie:Y2}}',
      },
    });
    expect(graph.allReady).to.eql(false);

    let onReadyCalled = 0;
    graph.onReady = () => {
      onReadyCalled += 1;
    };

    // this resolves the first placeholder
    graph.onChange('cookie', 'X1', 'dummy value');
    expect(onReadyCalled).to.eql(0);
    expect(graph.allReady).to.eql(false);

    // this resolves the second placeholder
    graph.onChange('cookie', 'Y2', 'dummy value');
    expect(onReadyCalled).to.eql(1);
    expect(graph.allReady).to.eql(true);
  });
});
