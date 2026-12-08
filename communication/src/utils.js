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

/**
 * Time limit for requests to the server.
 *
 * Why a limit at all: "fetch" has none. If the server accepts a request
 * but does not answer, the caller waits forever. Callers that work in
 * sequence (the job scheduler in "reporting") stop with it.
 *
 * Why not shorter: the typical cause is an overloaded server, which
 * answers late rather than never. A request that times out counts as
 * failed and is sent again later. If the server did get it, it now has
 * the message twice, and the extra requests come at the worst time.
 * The limit must stay well above the slowest answer that we still expect.
 *
 * Why not longer: Chrome stops an idle service worker 30 seconds after
 * its last event, together with its open requests. A longer limit would
 * only have an effect while the worker stays busy.
 */
export const REQUEST_TIMEOUT_IN_MS = 30 * 1000;

/**
 * Use case: when running object through JSON.stringify, it
 * should not be distinguishable in which order the object keys
 * where added.
 */
export function sortObjectKeys(obj) {
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  const sortByKeys = (x, y) => {
    if (x[0] === y[0]) return 0;
    return x[0] < y[0] ? -1 : 1;
  };
  return Object.fromEntries(
    Object.entries(obj)
      .sort(sortByKeys)
      .map(([k, v]) => [k, sortObjectKeys(v)]),
  );
}
