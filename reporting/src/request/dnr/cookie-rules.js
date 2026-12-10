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

import Rules from './rules.js';

// Of the 5000 dynamic rules of an extension that may modify requests, which
// leaves most of them to the token rules and to the host.
const DEFAULT_MAX_RULES = 1000;

const REMOVE_COOKIES = {
  type: 'modifyHeaders',
  requestHeaders: [{ header: 'cookie', operation: 'remove' }],
  responseHeaders: [{ header: 'set-cookie', operation: 'remove' }],
};

function toEntry(requestDomain) {
  return { key: requestDomain, requestDomain, action: REMOVE_COOKIES };
}

function fromRule({ action }, requestDomain) {
  return action?.type === 'modifyHeaders' ? toEntry(requestDomain) : null;
}

/**
 * Each third party whose cookies should have been removed gets a rule, which
 * removes them from all following requests to it, and from the answers. See
 * Rules for what the host extension has to provide, and for where the rules
 * do not apply.
 */
export default class CookieRules extends Rules {
  constructor({ maxRules = DEFAULT_MAX_RULES, ...options }) {
    super({ ...options, maxRules, fromRule });
  }

  /**
   * To be called for each request to a third party whose cookies should be
   * removed: "topDomain" is the site that it was sent from.
   */
  add({ requestDomain, topDomain }) {
    this.addEntries([toEntry(requestDomain)], topDomain);
  }

  /**
   * To be called when the cookies of a request were removed although it
   * should not have been modified.
   *
   * @returns {Promise<boolean>} true if a rule removes the cookies of the
   * third party
   */
  exempt({ requestDomain, topDomain }) {
    return this.exemptRules({ requestDomain, topDomain });
  }
}
