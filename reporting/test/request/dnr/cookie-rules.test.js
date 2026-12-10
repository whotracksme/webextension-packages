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

import FakeDNR from '../../helpers/fake-dnr.js';
import { setLogLevel } from '../../../src/logger.js';
import CookieRules from '../../../src/request/dnr/cookie-rules.js';

const IDS = { start: 8000, end: 9000 };

describe('request/dnr/cookie-rules', function () {
  let dnr;
  let cookieRules;

  function createCookieRules(options = {}) {
    return new CookieRules({
      ids: IDS,
      get: dnr.get,
      update: dnr.update,
      ...options,
    });
  }

  function add(requestDomain = 'tracker.com', topDomain = 'www.site-a.com') {
    cookieRules.add({ requestDomain, topDomain });
    return cookieRules.settled;
  }

  function exempt(topDomain, requestDomain = 'tracker.com') {
    return cookieRules.exempt({ requestDomain, topDomain });
  }

  function areRemoved(topDomain = 'site-b.com', host = 'tracker.com') {
    const url = `https://${host}/p`;
    const sent = dnr.headers(
      { url, requestHeaders: [{ name: 'Cookie', value: 'uid=1' }] },
      topDomain,
    );
    const received = dnr.headers(
      { url, responseHeaders: [{ name: 'Set-Cookie', value: 'u=1' }] },
      topDomain,
    );
    expect(sent.length).to.equal(received.length);
    return sent.length === 0;
  }

  before(function () {
    setLogLevel('off');
  });

  after(function () {
    setLogLevel('info');
  });

  beforeEach(function () {
    dnr = new FakeDNR();
    cookieRules = createCookieRules();
  });

  it('installs a rule that removes cookies in both directions, and loses against any allow rule', async function () {
    await add();
    expect([...dnr.rules.values()]).to.deep.equal([
      {
        id: 8000,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{ header: 'cookie', operation: 'remove' }],
          responseHeaders: [{ header: 'set-cookie', operation: 'remove' }],
        },
        condition: {
          requestDomains: ['tracker.com'],
          excludedTopDomains: ['tracker.com'],
        },
      },
    ]);
  });

  it('removes the cookies of all hosts of the third party, but not of others', async function () {
    await add();
    expect(areRemoved('site-b.com', 'tracker.com')).to.be.true;
    expect(areRemoved('site-b.com', 'a.tracker.com')).to.be.true;
    expect(areRemoved('site-b.com', 'nottracker.com')).to.be.false;
  });

  it('keeps the cookies on the site of the third party itself', async function () {
    await add();
    expect(areRemoved('tracker.com')).to.be.false;
    expect(areRemoved('www.tracker.com')).to.be.false;
  });

  it('keeps a single rule per third party, and leaves it alone once it is in place', async function () {
    await add();
    await add();
    await add('tracker.com', 'www.site-b.com');
    expect(dnr.updates).to.have.lengthOf(1);

    await add('other.com');
    expect(dnr.rules.size).to.equal(2);
    expect(areRemoved('site-b.com', 'other.com')).to.be.true;
    expect(areRemoved('other.com', 'other.com')).to.be.false;
  });

  describe('hosts of the third party that keep their cookies', function () {
    let keptHosts;

    beforeEach(function () {
      keptHosts = ['pay.tracker.com'];
      cookieRules = createCookieRules({
        excludedRequestDomains: () => keptHosts,
      });
    });

    it('are left alone, with their subdomains', async function () {
      await add();
      expect(areRemoved('site-b.com', 'pay.tracker.com')).to.be.false;
      expect(areRemoved('site-b.com', 'eu.pay.tracker.com')).to.be.false;
      expect(areRemoved('site-b.com', 'www.tracker.com')).to.be.true;
    });

    it('follow a change once the cookies should be removed again', async function () {
      await add();
      keptHosts = [];
      await add();
      expect(areRemoved('site-b.com', 'pay.tracker.com')).to.be.true;
      expect(dnr.rules.size).to.equal(1);
    });

    it('are kept by the rules of an earlier service worker run', async function () {
      await add();
      const updates = dnr.updates.length;
      cookieRules = createCookieRules({
        excludedRequestDomains: () => keptHosts,
      });
      await add();
      expect(dnr.updates).to.have.lengthOf(updates);
      expect(areRemoved('site-b.com', 'pay.tracker.com')).to.be.false;
    });
  });

  describe('sites where the cookies should not have been removed', function () {
    it('are taken off the rule of the third party, and of no other', async function () {
      await add();
      await add('other.com');
      expect(await exempt('login.com')).to.be.true;

      expect(areRemoved('login.com')).to.be.false;
      expect(areRemoved('www.login.com')).to.be.false;
      expect(areRemoved()).to.be.true;
      expect(areRemoved('login.com', 'other.com')).to.be.true;
    });

    it('until the cookies should be removed there again', async function () {
      await add();
      await exempt('login.com');
      await add('tracker.com', 'www.login.com');
      expect(areRemoved('www.login.com')).to.be.true;
    });

    it('also after a restart of the service worker', async function () {
      await add();
      await exempt('login.com');
      const updates = dnr.updates.length;

      cookieRules = createCookieRules();
      await add();
      expect(dnr.updates).to.have.lengthOf(updates);
      expect(areRemoved('login.com')).to.be.false;
    });

    it('but not without a rule', async function () {
      expect(await exempt('login.com')).to.be.false;
      expect(dnr.updates).to.be.empty;
    });
  });

  it('replaces the least recently used rule once there are as many as allowed', async function () {
    cookieRules = createCookieRules({ maxRules: 2 });
    await add('first.com');
    await add('second.com');
    await add('first.com');
    await add('third.com');

    expect(dnr.rules.size).to.equal(2);
    expect(areRemoved('site-b.com', 'first.com')).to.be.true;
    expect(areRemoved('site-b.com', 'second.com')).to.be.false;
    expect(areRemoved('site-b.com', 'third.com')).to.be.true;
  });

  it('removes what it cannot have installed within its ids, and nothing outside of them', async function () {
    const tokenRule = (id) => ({
      id,
      priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: '\\1x' } },
      condition: { regexFilter: '(uid=)1', requestDomains: ['tracker.com'] },
    });
    await dnr.update({ addRules: [tokenRule(IDS.start), tokenRule(IDS.end)] });

    await add();
    expect([...dnr.rules.keys()].sort()).to.deep.equal([IDS.start, IDS.end]);
    expect(areRemoved()).to.be.true;
  });

  it('removes all rules when cleared', async function () {
    await add();
    await add('other.com');
    await cookieRules.clear();
    expect(dnr.rules.size).to.equal(0);
  });
});
