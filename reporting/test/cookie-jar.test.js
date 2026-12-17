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

import { expect } from 'chai';

import CookieJar from '../src/cookie-jar.js';

describe('CookieJar', function () {
  it('starts with the given cookies', function () {
    expect(String(new CookieJar())).to.equal('');
    expect(String(new CookieJar({ a: '1', b: '2' }))).to.equal('a=1; b=2');
    expect(String(CookieJar.fromHeader(undefined))).to.equal('');
    expect(String(CookieJar.fromHeader('a=1; b=x=y;c=3 '))).to.equal(
      'a=1; b=x=y; c=3',
    );
    expect(String(CookieJar.fromHeader('a=1; ; flag; =2; a=3'))).to.equal(
      'a=3',
    );
  });

  it('keeps the name and the value of a cookie without its attributes', function () {
    const jar = new CookieJar({ id: 'old', other: '1' });

    jar.set('id=abc=def; Path=/; Domain=.example.com; Secure; SameSite=Lax');
    jar.set('theme=dark');

    expect(String(jar)).to.equal('id=abc=def; other=1; theme=dark');
  });

  it('removes an expired cookie', function () {
    const later = new Date(Date.now() + 60000).toUTCString();
    const jar = new CookieJar({ a: '1', b: '2', c: '3', d: '4' });

    jar.set('a=; Max-Age=0');
    jar.set('b=deleted; expires=Thu, 01 Jan 1970 00:00:00 GMT');
    jar.set(`c=5; expires=${later}; Max-Age=60`);
    jar.set('d=6; expires=whenever; Max-Age=soon');

    expect(String(jar)).to.equal('c=5; d=6');
  });

  it('ignores a value which is not a cookie', function () {
    const jar = new CookieJar({ a: '1' });

    for (const value of ['', '=value', ' =value', 'no-value', undefined]) {
      jar.set(value);
    }

    expect(String(jar)).to.equal('a=1');
  });
});
