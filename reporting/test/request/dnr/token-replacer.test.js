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

import chrome from 'sinon-chrome';
import { expect } from 'chai';

import FakeDNR from '../../helpers/fake-dnr.js';
import TokenReplacer from '../../../src/request/dnr/token-replacer.js';
import { parse } from '../../../src/utils/url.js';

const UID = 'a1b2c3d4e5f6';
const SID = 'f6e5d4c3b2a1';

describe('request/dnr/token-replacer', function () {
  before(function () {
    globalThis.chrome = chrome;
    chrome.storage.local.get.yields({});
  });

  after(function () {
    chrome.flush();
    delete globalThis.chrome;
  });

  it('takes a rule off a site where it replaced a key that the pipeline did not ask for', async function () {
    const browser = new FakeDNR();
    const dnr = new TokenReplacer(
      { ids: { start: 1, end: 10 }, get: browser.get, update: browser.update },
      { config: { placeHolder: 'ghostery' }, report: () => {} },
    );
    const url = (uid, sid) => `https://tracker.com/p?uid=${uid}&sid=${sid}`;
    const state = (requestUrl, badTokens) => ({
      requestId: 1,
      url: requestUrl,
      urlParts: parse(requestUrl),
      tabUrlParts: parse('https://www.site-a.com/'),
      badTokens,
      incrementStat() {},
      page: { counter: 0 },
    });
    const tokens = [
      ['uid', UID],
      ['sid', SID],
    ];
    const context = { requestDomain: 'tracker.com', topDomain: 'site-b.com' };
    dnr.rules.add(tokens, context);
    await dnr.rules.settled;

    // on site-a the pipeline asks only for "uid", but the rules replace both
    dnr.collect(state(url(UID, SID), [['uid', UID]]));
    dnr.sync(state(url('ghostery', 'ghostery')));
    await dnr.rules.settled;

    const sent = browser.redirect(url(UID, SID), {
      topDomain: 'www.site-a.com',
    });
    expect(sent).to.equal(url('ghostery', SID));
  });
});
