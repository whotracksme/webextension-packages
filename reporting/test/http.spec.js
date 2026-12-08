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

import {
  decodeHtml,
  replacePlaceholders,
  findPlaceholders,
  buildDependencyGraph,
} from '../src/http.js';

describe('#decodeHtml', function () {
  // "Привет" (Russian) in Windows-1251 and in UTF-8
  const WINDOWS_1251 = [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2];
  const UTF_8 = [...new TextEncoder().encode('Привет')];

  // builds a page from ASCII text and raw bytes
  function page(...parts) {
    const toBytes = (x) =>
      typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : x;
    return new Uint8Array(parts.flatMap(toBytes));
  }

  // The title of a page after decoding. In the page, the title is "Привет"
  // in the given encoding. So it was decoded right if it is "Привет" again.
  function title(encoded, { head = '', contentType = 'text/html' } = {}) {
    const bytes = page(head, '<title>', encoded, '</title></head>');
    return /<title>(.*)<\/title>/.exec(decodeHtml(bytes, contentType))?.[1];
  }

  it('should expect UTF-8 by default', function () {
    expect(title(UTF_8)).to.eql('Привет');
    expect(title(UTF_8, { contentType: null })).to.eql('Привет');
    expect(title(WINDOWS_1251)).to.not.eql('Привет');
  });

  it('should use the charset from the HTTP header', function () {
    for (const contentType of [
      'text/html; charset=windows-1251',
      'text/html;charset="Windows-1251"',
      "TEXT/HTML; CHARSET = 'cp1251'",
      'text/html; boundary=x; charset=windows-1251; charset=utf-8',
    ]) {
      expect(title(WINDOWS_1251, { contentType }), contentType).to.eql(
        'Привет',
      );
    }
  });

  it('should use the charset from a <meta> tag', function () {
    for (const head of [
      '<meta charset="windows-1251">',
      "<META CHARSET='Windows-1251' />",
      '<meta data-x="a > b" charset=cp1251/>',
      '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">',
      '<meta content=text/html;charset=windows-1251 http-equiv=content-type>',
      '<meta charset="windows-1251"><meta charset="utf-8">',
      // far into the head
      `<style>${'p {} '.repeat(1000)}</style><meta charset="windows-1251">`,
    ]) {
      expect(title(WINDOWS_1251, { head }), head).to.eql('Привет');
    }
  });

  it('should ignore what only looks like a <meta> tag', function () {
    for (const head of [
      '<!-- <meta charset="windows-1251"> -->',
      '<script>var s = \'<meta charset="windows-1251">\';</script>',
      '<style>/* <meta charset="windows-1251"> */</style>',
      '<meta name="description" content="about charset=windows-1251">',
      '<meta http-equiv="refresh" content="5; charset=windows-1251">',
      '<meta data-charset="windows-1251">',
      '<metadata charset="windows-1251">',
      // far into the body
      `</head><body>${'text '.repeat(300)}<meta charset="windows-1251">`,
    ]) {
      expect(title(UTF_8, { head }), head).to.eql('Привет');
      expect(
        title(UTF_8, { head: `${head}<meta charset="utf-8">` }),
        head,
      ).to.eql('Привет');
    }
  });

  it('should ignore a parameter in the HTTP header that only looks like the charset', function () {
    const contentType = 'text/html; xcharset=windows-1251';
    expect(title(UTF_8, { contentType })).to.eql('Привет');
  });

  it('should prefer the HTTP header to a <meta> tag (like browsers do)', function () {
    const head = '<meta charset="utf-8">';
    const contentType = 'text/html; charset=windows-1251';
    expect(title(WINDOWS_1251, { head, contentType })).to.eql('Привет');
  });

  it('should prefer a byte order mark (like browsers do)', function () {
    const utf8 = page([0xef, 0xbb, 0xbf], '<title>', UTF_8, '</title>');
    expect(decodeHtml(utf8, 'text/html; charset=windows-1251')).to.eql(
      '<title>Привет</title>',
    );

    const utf16 = page([0xff, 0xfe], [0x3c, 0, 0x1f, 0x04, 0x3e, 0]); // "<П>"
    expect(decodeHtml(utf16, 'text/html')).to.eql('<П>');
  });

  it('should use the encoding of an XML declaration, but prefer a <meta> tag', function () {
    const head = '<?xml version="1.0" encoding="windows-1251"?>';
    expect(title(WINDOWS_1251, { head })).to.eql('Привет');
    expect(title(UTF_8, { head: `${head}<meta charset="utf-8">` })).to.eql(
      'Привет',
    );
  });

  it('should not believe a <meta> tag that says UTF-16 (like browsers)', function () {
    expect(title(UTF_8, { head: '<meta charset="utf-16">' })).to.eql('Привет');
    expect(title(UTF_8, { head: '<meta charset="unicode">' })).to.eql('Привет');
  });

  it('should read "x-user-defined" in a <meta> tag as Windows-1252 (like browsers)', function () {
    const head = '<meta charset="x-user-defined">';
    expect(title([0xfc], { head })).to.eql('ü');
  });

  it('should skip an unknown charset', function () {
    const head = '<meta charset="windows-1251">';
    const contentType = 'text/html; charset=no-such-charset';
    expect(title(WINDOWS_1251, { head, contentType })).to.eql('Привет');
    expect(title(UTF_8, { contentType })).to.eql('Привет');
    expect(
      title(UTF_8, {
        head: '<meta charset="no-such-charset"><meta charset="utf-8">',
      }),
    ).to.eql('Привет');
  });

  it('should support other scripts', function () {
    // "日本語" (Japanese) in Shift_JIS, "한국어" (Korean) in EUC-KR
    const head = (charset) => `<meta charset="${charset}">`;
    expect(
      title([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea], { head: head('Shift_JIS') }),
    ).to.eql('日本語');
    expect(
      title([0xc7, 0xd1, 0xb1, 0xb9, 0xbe, 0xee], { head: head('euc-kr') }),
    ).to.eql('한국어');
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
