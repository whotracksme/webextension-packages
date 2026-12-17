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
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A stand-in for a site that checks the browser of a visitor before it
// answers: for the dynamic double-fetch, which has to get through such a
// check without the cookies of the user. See "The check site" in README.md.

const pagesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'pages',
  'check',
);

const HTML = { 'Content-Type': 'text/html; charset=utf-8' };
const NO_STORE = { 'Cache-Control': 'no-store' };
const NOT_FRAMEABLE = { ...HTML, ...NO_STORE, 'X-Frame-Options': 'SAMEORIGIN' };
const PIXEL = Buffer.from(
  'R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
  'base64',
);

const file = (name) => fs.readFileSync(path.join(pagesDir, name));

let sessions = 0;
let bounces = 0;

function page(req, url) {
  const mode = url.searchParams.get('mode') || 'check';
  const headers = { ...NOT_FRAMEABLE };
  if (url.searchParams.has('csp')) {
    headers['Content-Security-Policy'] =
      "frame-ancestors 'self'; img-src 'self' data:";
  }

  // The page that a visitor gets who asked too often
  if (mode === 'blocked') {
    return [429, file('blocked.html'), headers];
  }
  if (mode === 'blocked-redirect' || mode === 'leaves-site') {
    const { port } = new URL(`http://${req.headers.host}`);
    const Location =
      mode === 'blocked-redirect'
        ? '/check/slow-down'
        : `http://elsewhere.localhost:${port}/check/page?mode=plain`;
    return [302, '', { ...headers, Location }];
  }

  const cookies = req.headers.cookie || '';
  const hasToken =
    cookies.includes('CHECK_TOKEN=') || url.searchParams.has('check_token');
  if (
    mode === 'plain' ||
    (mode === 'check' && cookies.includes('CHECK_SESSION=') && hasToken)
  ) {
    return [200, file('content.html'), headers];
  }

  // "loop" is a check that never passes
  sessions += 1;
  const cookie = 'Path=/; SameSite=Lax; Max-Age=3600';
  return [
    200,
    file('challenge.html'),
    {
      ...headers,
      'Set-Cookie': [
        `CHECK_SESSION=session-${sessions}; HttpOnly; ${cookie}`,
        `CHECK_EXTRA=extra-${sessions}; ${cookie}`,
      ],
    },
  ];
}

function account(url) {
  const headers = { ...NOT_FRAMEABLE };
  if (url.searchParams.get('step') === 'seed') {
    const cookie = 'Path=/; SameSite=Lax; Max-Age=3600';
    headers['Set-Cookie'] = [
      `user_session=wtm-e2e-user-session; HttpOnly; ${cookie}`,
      `user_pref=wtm-e2e-user-pref; ${cookie}`,
    ];
  }
  return [200, file('account.html'), headers];
}

export function serveCheckSite(req, url, record) {
  if (!url.pathname.startsWith('/check/')) {
    return null;
  }
  const name = url.pathname.slice('/check/'.length);
  // A page asks its own site without permission: the site has none to give
  if (req.method === 'OPTIONS') {
    return [204, '', { Allow: 'GET, POST, OPTIONS' }];
  }
  if (req.method !== 'GET' && !(req.method === 'POST' && name === 'api')) {
    return null;
  }
  record(req, url);

  switch (name) {
    case 'page':
      return page(req, url);
    case 'slow-down':
      return [429, file('blocked.html'), { ...HTML, ...NO_STORE }];
    case 'account':
      return account(url);
    case 'api': {
      // "bounce" answers with a redirect first: to the same address (every
      // other time, as the requests cannot be told apart) or to a longer one
      const bounce = url.searchParams.get('bounce');
      const again = bounce === 'same' && (bounces += 1) % 2 === 1;
      if (again || (bounce === 'longer' && !url.searchParams.has('hop'))) {
        const Location = url.pathname + url.search + (again ? '' : '&hop=2');
        return [302, '', { Location, ...NO_STORE }];
      }
      // Tells the page which cookies its request came with
      return [
        200,
        JSON.stringify({
          cookie: req.headers.cookie || '',
          items: ['wtm-e2e-item-1', 'wtm-e2e-item-2'],
        }),
        { 'Content-Type': 'application/json', ...NO_STORE },
      ];
    }
    case 'report':
      return [204, '', NO_STORE];
    case 'px':
      return [200, PIXEL, { 'Content-Type': 'image/gif', ...NO_STORE }];
    case 'content.js':
    case 'probe.js':
      return [
        200,
        file(name),
        { 'Content-Type': 'text/javascript; charset=utf-8', ...NO_STORE },
      ];
    default:
      return [404, { error: 'no such fixture' }];
  }
}
