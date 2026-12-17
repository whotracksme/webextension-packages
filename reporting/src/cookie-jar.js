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

function isExpired(attributes) {
  return attributes.some((attribute) => {
    const [name, value = ''] = attribute.split('=');

    switch (name.trim().toLowerCase()) {
      case 'max-age':
        return Number(value) <= 0;
      case 'expires':
        return new Date(value).getTime() <= Date.now();
      default:
        return false;
    }
  });
}

function splitPair(pair) {
  const separator = pair.indexOf('=');
  const name = pair.slice(0, Math.max(separator, 0)).trim();
  return name ? [name, pair.slice(separator + 1).trim()] : null;
}

/**
 * Keeps the cookies of one site for the time a single page is rendered, so
 * the attributes that limit where a cookie is sent are ignored.
 *
 * Note: background-frame/doublefetch/sandbox.js has to be self-contained and
 * comes with a copy of these rules.
 */
export default class CookieJar {
  #cookies;

  constructor(cookies = {}) {
    this.#cookies = new Map(Object.entries(cookies));
  }

  // Takes the value of a Cookie header
  static fromHeader(header = '') {
    const jar = new CookieJar();
    for (const pair of String(header).split(';')) {
      const cookie = splitPair(pair);
      if (cookie) {
        jar.#cookies.set(...cookie);
      }
    }
    return jar;
  }

  // Takes the value of a Set-Cookie header, or of an assignment to
  // document.cookie
  set(cookie) {
    const [pair, ...attributes] = String(cookie).split(';');
    const [name, value] = splitPair(pair) || [];
    if (!name) {
      return;
    }

    if (isExpired(attributes)) {
      this.#cookies.delete(name);
    } else {
      this.#cookies.set(name, value);
    }
  }

  toString() {
    return [...this.#cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }
}
