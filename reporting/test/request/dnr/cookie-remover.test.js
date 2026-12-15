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
import sinon from 'sinon';
import { expect } from 'chai';

import FakeDNR from '../../helpers/fake-dnr.js';
import CookieRemover from '../../../src/request/dnr/cookie-remover.js';
import { WebRequestContext } from '../../../src/request/utils/webrequest.js';

const COOKIE = [{ name: 'Cookie', value: 'uid=0123456789' }];
const SET_COOKIE = [{ name: 'Set-Cookie', value: 'uid=0123456789' }];
const IDS = { start: 1, end: 10 };

describe('request/dnr/cookie-remover', function () {
  let browser;
  let config;
  let remover;
  let reported;
  let requestId;
  let clock;

  function createRemover() {
    return new CookieRemover(
      { ids: IDS, get: browser.get, update: browser.update },
      { config, report: (kind) => reported.push(kind) },
    );
  }

  before(function () {
    globalThis.chrome = chrome;
    chrome.storage.session = chrome.storage.local;
    chrome.storage.local.get.yields({});
  });

  after(function () {
    chrome.flush();
    delete globalThis.chrome;
  });

  afterEach(function () {
    clock.restore();
  });

  beforeEach(function () {
    clock = sinon.useFakeTimers({ toFake: ['Date'] });
    browser = new FakeDNR();
    reported = [];
    requestId = 0;
    config = { cookieWhitelist: ['pay.tracker.com', 'other.com'] };
    remover = createRemover();
  });

  // Like Chromium: the pipeline sees the headers of a request before the
  // rules, and what they left of them only in a later event.
  function request({
    site = 'www.site-a.com',
    host = 'tracker.com',
    isPrivate = false,
  } = {}) {
    requestId += 1;
    const page = { requestStats: {}, counter: 0 };
    const details = {
      requestId: String(requestId),
      url: `https://${host}/p`,
      tabUrl: `https://${site}/`,
      page,
      isPrivate,
    };
    return {
      page,
      stats: () => page.requestStats[host] ?? {},
      async send(shouldBeRemoved, requestHeaders = COOKIE) {
        const sending = { ...details, requestHeaders };
        remover.expect(new WebRequestContext(sending), shouldBeRemoved);
        remover.sync({
          ...sending,
          requestHeaders: browser.headers(sending, site),
        });
        await remover.rules.settled;
      },
      async receive(shouldBeRemoved, responseHeaders = SET_COOKIE) {
        const answer = { ...details, statusCode: 200, responseHeaders };
        remover.expect(new WebRequestContext(answer), shouldBeRemoved);
        remover.sync({
          ...answer,
          responseHeaders: browser.headers(answer, site),
        });
        await remover.rules.settled;
      },
    };
  }

  function areRemoved(site, host = 'tracker.com', type = 'xmlhttprequest') {
    const sending = { url: `https://${host}/p`, type, requestHeaders: COOKIE };
    return browser.headers(sending, site).length === 0;
  }

  it('learns from a cookie that was sent although it should have been removed', async function () {
    const first = request();
    await first.send(true);
    expect(reported).to.deep.equal(['cookie-detected']);
    expect(first.stats()).to.be.empty;
    expect(first.page.counter).to.equal(0);

    const second = request({ site: 'www.site-b.com' });
    await second.send(true);
    expect(reported).to.deep.equal(['cookie-detected', 'cookie-removed']);
    expect(second.stats()).to.deep.equal({
      cookie_blocked: 1,
      cookie_block_tp1: 1,
    });
    expect(second.page.counter).to.equal(1);
  });

  it('learns from a cookie that was received although it should have been removed', async function () {
    const first = request();
    await first.receive(true);
    expect(reported).to.deep.equal(['cookie-detected']);

    const second = request();
    await second.receive(true);
    expect(reported).to.deep.equal(['cookie-detected', 'cookie-removed']);
    expect(second.stats()).to.deep.equal({ set_cookie_blocked: 1 });
    expect(second.page.counter).to.equal(1);
  });

  it('takes the rule off a site where the cookies should have been kept', async function () {
    await request().send(true);
    reported.length = 0;

    await request({ site: 'login.com' }).send(false);
    expect(areRemoved('login.com')).to.be.false;
    expect(areRemoved('www.site-a.com')).to.be.true;
    expect(reported).to.be.empty;
  });

  it('keeps the rule off that site until no cookie had to be kept there for two minutes', async function () {
    await request().send(true);
    await request({ site: 'login.com' }).send(false);
    reported.length = 0;
    const updates = browser.updates.length;

    // the pipeline wants other cookies of the third party removed there
    await request({ site: 'login.com' }).receive(true);
    expect(areRemoved('login.com')).to.be.false;
    expect(reported).to.deep.equal(['cookie-detected']);

    clock.tick(90 * 1000);
    await request({ site: 'login.com' }).send(false);
    clock.tick(90 * 1000);
    await request({ site: 'login.com' }).send(true);
    expect(areRemoved('login.com')).to.be.false;
    expect(browser.updates).to.have.lengthOf(updates);

    clock.tick(120 * 1000);
    await request({ site: 'login.com' }).send(true);
    expect(areRemoved('login.com')).to.be.true;
  });

  it('leaves the rules alone when they did what the pipeline decided', async function () {
    await request().send(true);
    await request({ site: 'login.com' }).send(false);
    const updates = browser.updates.length;

    await request().send(true);
    await request().receive(true);
    await request({ site: 'login.com' }).send(false);
    await request({ site: 'login.com' }).receive(false);
    expect(browser.updates).to.have.lengthOf(updates);
  });

  it('expects nothing of a request without cookies', async function () {
    await request().send(true);
    reported.length = 0;

    const { send, receive } = request({ site: 'login.com' });
    await send(false, [{ name: 'Accept', value: '*/*' }]);
    await receive(false, [{ name: 'Content-Length', value: '0' }]);
    await send(true, []);
    expect(areRemoved('login.com')).to.be.true;
    expect(reported).to.be.empty;
  });

  it('does not take an event of the request for one of its answer', async function () {
    await request().send(true);
    reported.length = 0;

    const state = new WebRequestContext({
      requestId: 'r',
      url: 'https://tracker.com/p',
      tabUrl: 'https://login.com/',
      requestHeaders: COOKIE,
    });
    remover.expect(state, false);
    remover.sync({ requestId: 'r', statusCode: 200, responseHeaders: [] });
    await remover.rules.settled;
    expect(areRemoved('login.com')).to.be.true;

    remover.forget('r');
    remover.sync({ requestId: 'r', requestHeaders: [] });
    await remover.rules.settled;
    expect(areRemoved('login.com')).to.be.true;
  });

  it('draws no conclusion without the headers that were sent', async function () {
    const state = new WebRequestContext({
      requestId: 'r',
      url: 'https://tracker.com/p',
      tabUrl: 'https://www.site-a.com/',
      requestHeaders: COOKIE,
    });
    remover.expect(state, true);
    remover.sync({ requestId: 'r' });
    await remover.rules.settled;
    expect(reported).to.be.empty;
    expect(browser.updates).to.be.empty;
  });

  it('learns nothing from private tabs, but reports what the rules did there', async function () {
    await request({ isPrivate: true }).send(true);
    expect(browser.updates).to.be.empty;
    expect(reported).to.deep.equal(['cookie-detected']);

    await request().send(true);
    await request({ site: 'login.com', isPrivate: true }).send(false);
    expect(areRemoved('login.com')).to.be.true;

    reported.length = 0;
    await request({ site: 'private.com', isPrivate: true }).send(true);
    expect(reported).to.deep.equal(['cookie-removed']);
  });

  it('installs one rule per third party, which removes its cookies in both directions and loses against any allow rule', async function () {
    await request().send(true);
    await request({ host: 'www.tracker.com' }).receive(true);
    expect([...browser.rules.values()]).to.deep.equal([
      {
        id: IDS.start,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{ header: 'cookie', operation: 'remove' }],
          responseHeaders: [{ header: 'set-cookie', operation: 'remove' }],
        },
        condition: {
          excludedResourceTypes: ['main_frame', 'websocket'],
          requestDomains: ['tracker.com'],
          excludedTopDomains: ['tracker.com'],
          excludedRequestDomains: ['pay.tracker.com'],
        },
      },
    ]);
  });

  it('leaves WebSockets alone, which the pipeline does not get to see', async function () {
    await request().send(true);
    expect(areRemoved('www.site-a.com', 'tracker.com', 'image')).to.be.true;
    expect(areRemoved('www.site-a.com', 'tracker.com', 'websocket')).to.be
      .false;
    expect(areRemoved('www.site-a.com', 'tracker.com', 'main_frame')).to.be
      .false;
  });

  it('keeps the cookies of the hosts of a third party that are known to need them', async function () {
    await request().send(true);
    expect(areRemoved('www.site-a.com', 'www.tracker.com')).to.be.true;
    expect(areRemoved('www.site-a.com', 'pay.tracker.com')).to.be.false;
    expect(areRemoved('www.site-a.com', 'eu.pay.tracker.com')).to.be.false;
  });

  it('removes no cookies of a third party once all of its hosts are known to need them', async function () {
    await request().send(true);
    config.cookieWhitelist = ['tracker.com'];

    remover = createRemover();
    await request({ host: 'elsewhere.com' }).send(true);
    expect(areRemoved('www.site-a.com')).to.be.false;
    expect(areRemoved('www.site-a.com', 'www.tracker.com')).to.be.false;
    expect(areRemoved('www.site-a.com', 'elsewhere.com')).to.be.true;
  });

  it('rewrites the rule of an earlier service worker run only once these hosts change', async function () {
    await request().send(true);
    const updates = browser.updates.length;

    remover = createRemover();
    await request().send(true);
    expect(browser.updates).to.have.lengthOf(updates);

    config.cookieWhitelist = [];
    await request().send(true);
    expect(areRemoved('www.site-a.com', 'pay.tracker.com')).to.be.true;
    expect(browser.rules.size).to.equal(1);
  });

  it('removes what it cannot have installed within its ids, and nothing outside of them', async function () {
    await request().send(true);
    const [rule] = browser.rules.values();
    const foreign = (id) => ({ ...rule, id, action: { type: 'block' } });
    await browser.update({
      removeRuleIds: [rule.id],
      addRules: [foreign(IDS.start), foreign(IDS.end)],
    });

    remover = createRemover();
    await request().send(true);
    expect(browser.rules.get(IDS.start).action.type).to.equal('modifyHeaders');
    expect(browser.rules.get(IDS.end).action.type).to.equal('block');
  });
});
