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

import TokenReplacer from './token-replacer.js';
import CookieRemover from './cookie-remover.js';

/**
 * What modifies requests through declarativeNetRequest rules, where no
 * blocking webRequest API can: "tokens" and "cookies" are there as long as
 * rules are to do it.
 *
 * The host extension applies the rules with "get" and "update", and names
 * the ids that each kind of rules may use: "tokenIds" and "cookieIds" (see
 * Rules). A kind without ids is never there. Optionally, "excludedTopDomains"
 * returns the sites of the host extension on which no request may be
 * modified.
 */
export default class DNR {
  #all;
  tokens;
  cookies;

  constructor({ tokenIds, cookieIds, ...host }, { config, report }) {
    const options = {
      ...host,
      excludedTopDomains: (requestDomain) => [
        ...(host.excludedTopDomains?.() ?? []),
        ...(config.compatibilityList?.[requestDomain] ?? []),
      ],
    };
    const create = (Modifier, ids) =>
      ids && new Modifier({ ...options, ids }, { config, report });
    this.#all = {
      tokens: create(TokenReplacer, tokenIds),
      cookies: create(CookieRemover, cookieIds),
    };
  }

  // What is not used loses its rules: an earlier run may have left some.
  async use(used) {
    const unused = [];
    for (const [kind, modifier] of Object.entries(this.#all)) {
      this[kind] = used[kind] ? modifier : undefined;
      if (!this[kind]) {
        unused.push(modifier?.rules.clear());
      }
    }
    await Promise.all([...unused, this.#all.cookies?.ready]);
  }

  forget(requestId) {
    for (const modifier of Object.values(this.#all)) {
      modifier?.forget(requestId);
    }
  }

  // To be called when the sites of "excludedTopDomains" changed.
  refresh() {
    return Promise.all([
      this.tokens?.rules.refresh(),
      this.cookies?.rules.refresh(),
    ]);
  }

  clear() {
    return Promise.all(
      Object.values(this.#all).map((modifier) => modifier?.rules.clear()),
    );
  }
}
