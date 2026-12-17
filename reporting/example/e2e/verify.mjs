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

const REQUIRED_FIELDS = {
  'wtm.page': ['url', 't', 'ref', 'redirects', 'lang', 'ctry', 'activity'],
  'wtm.attrack.tp_events': null,
  'wtm.attrack.tokensv2': null,
  'wtm.attrack.keysv2': null,
};

// Actions come from the patterns file, not this repo, so they cannot be listed.
const SEARCH_CONTEXT_FIELDS = ['q', 'qurl', 'ctry'];

function looksLikeSearchMessage(message) {
  return typeof message.body?.payload?.qurl === 'string';
}

function collectStrings(value, found = []) {
  if (typeof value === 'string') {
    found.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectStrings(item, found));
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => {
      found.push(key);
      collectStrings(item, found);
    });
  }
  return found;
}

function actionOf(message) {
  return message.body?.action || message.body?.type || '<unknown>';
}

function requiredFieldsFor(message) {
  const action = actionOf(message);
  if (action in REQUIRED_FIELDS) {
    return REQUIRED_FIELDS[action];
  }
  return looksLikeSearchMessage(message) ? SEARCH_CONTEXT_FIELDS : null;
}

export function checkShapes(messages) {
  const failures = [];
  for (const message of messages) {
    const action = actionOf(message);
    const required = requiredFieldsFor(message);
    if (!required) {
      continue;
    }
    const payload = message.body?.payload || {};
    const missing = required.filter((field) => !(field in payload));
    if (missing.length > 0) {
      failures.push({
        kind: 'shape',
        seq: message.seq,
        action,
        detail: `payload is missing: ${missing.join(', ')}`,
      });
    }
  }
  return failures;
}

// Scans every string and every object key: a leak hiding in a key is still a leak.
export function checkNoLeaks(messages, mustNotAppear = []) {
  const failures = [];
  if (mustNotAppear.length === 0) {
    return failures;
  }
  for (const message of messages) {
    const haystack = collectStrings(message.body).join('\0').toLowerCase();
    for (const needle of mustNotAppear) {
      if (haystack.includes(needle.toLowerCase())) {
        failures.push({
          kind: 'leak',
          seq: message.seq,
          action: actionOf(message),
          detail: `forbidden string "${needle}" appears in an outgoing message`,
          message: message.body,
        });
      }
    }
  }
  return failures;
}

function matchesRecord(record, expectation) {
  return Object.entries(expectation).every(([pathExpr, expected]) => {
    const actual = pathExpr
      .split('.')
      .reduce((acc, key) => (acc == null ? acc : acc[key]), record);
    if (expected instanceof RegExp) {
      return typeof actual === 'string' && expected.test(actual);
    }
    if (typeof expected === 'string' && expected.startsWith('~')) {
      return typeof actual === 'string' && actual.includes(expected.slice(1));
    }
    return actual === expected;
  });
}

export function checkExpected(messages, expected = {}) {
  const failures = [];
  for (const [key, expectations] of Object.entries(expected)) {
    const exact = key.startsWith('=');
    const action = exact ? key.slice(1) : key;
    const candidates = messages.filter((m) =>
      exact ? actionOf(m) === action : actionOf(m).startsWith(action),
    );
    for (const expectation of expectations) {
      const hit = candidates.find((message) =>
        matchesRecord(message.body?.payload || {}, expectation),
      );
      if (!hit) {
        failures.push({
          kind: 'missing',
          action,
          detail: `no ${action} message matched ${JSON.stringify(expectation)}`,
          sawInstead: candidates.map((m) => m.body?.payload?.url ?? m.body),
        });
      }
    }
  }
  return failures;
}

export function checkForbiddenActions(messages, forbiddenActions = []) {
  return messages
    .filter((message) =>
      forbiddenActions.some((action) => actionOf(message).startsWith(action)),
    )
    .map((message) => ({
      kind: 'forbidden-action',
      seq: message.seq,
      action: actionOf(message),
      detail: `message action "${actionOf(
        message,
      )}" must not be sent in this scenario`,
    }));
}

// For the requests that the fixture trackers received and for the events of
// the extension, e.g. { "event": "tracker-interaction", "details.kind":
// "fingerprint-detected" }.
function checkRecords(kind, records, expected = [], forbidden = []) {
  const failures = [];
  for (const expectation of expected) {
    if (!records.some((record) => matchesRecord(record, expectation))) {
      failures.push({
        kind: `missing-${kind}`,
        detail: `no ${kind} matched ${JSON.stringify(expectation)}`,
      });
    }
  }
  for (const expectation of forbidden) {
    const hits = records.filter((record) => matchesRecord(record, expectation));
    if (hits.length > 0) {
      failures.push({
        kind: `forbidden-${kind}`,
        detail: `${hits.length} ${kind}(s) matched ${JSON.stringify(expectation)}`,
        sawInstead: hits,
      });
    }
  }
  return failures;
}

// "chromium" and "firefox" in the expectations of a scenario hold what only
// one of them does, on top of what both do: they do not modify requests by
// the same means, which shows in when a request is modified first.
const BROWSER_FAMILIES = ['chromium', 'firefox'];

export function browserFamily(userAgent = '') {
  return /Firefox\//.test(userAgent) ? 'firefox' : 'chromium';
}

// "browsers" at the top of a scenario names the only ones that it is for.
export function isForBrowser(family, scenario) {
  return !scenario.browsers || scenario.browsers.includes(family);
}

export function expectationsFor(family, expect = {}) {
  const own = expect[family] || {};
  const merged = {};
  for (const key of new Set([...Object.keys(expect), ...Object.keys(own)])) {
    if (BROWSER_FAMILIES.includes(key)) {
      continue;
    }
    if (key === 'messages') {
      merged.messages = { ...expect.messages };
      for (const [action, expectations] of Object.entries(own.messages || {})) {
        merged.messages[action] = [
          ...(merged.messages[action] || []),
          ...expectations,
        ];
      }
    } else {
      merged[key] = [...(expect[key] || []), ...(own[key] || [])];
    }
  }
  return merged;
}

export function verify(
  messages,
  expect = {},
  { requests = [], events = [] } = {},
) {
  const failures = [
    ...checkShapes(messages),
    ...checkNoLeaks(messages, expect.mustNotAppear || []),
    ...checkForbiddenActions(messages, expect.forbiddenActions || []),
    ...checkExpected(messages, expect.messages || {}),
    // a request is matched by its query parameters, its "host", "path" and
    // "cookie"
    ...checkRecords(
      'request',
      requests.map(({ host, path, query, cookie }) => ({
        ...query,
        host,
        path,
        cookie,
      })),
      expect.requests,
      expect.forbiddenRequests,
    ),
    ...checkRecords('event', events, expect.events, expect.forbiddenEvents),
  ];
  return { ok: failures.length === 0, failures };
}
