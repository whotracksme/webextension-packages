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
import TokenRules from '../../../src/request/utils/token-rules.js';

const TOKEN = 'a1b2c3d4e5f6a7b8c9d0';
const OTHER_TOKEN = 'f0e1d2c3b4a5f6e7d8c9';
const LONG_TOKEN = 'Zx9'.repeat(70);
const IDS = { start: 7000, end: 7450 };

function foreignRule(id) {
  return { id, action: { type: 'block' }, condition: { urlFilter: 'foo' } };
}

describe('request/utils/token-rules', function () {
  let dnr;
  let tokenRules;

  function createTokenRules(options = {}) {
    return new TokenRules({
      placeHolder: 'ghostery',
      ids: IDS,
      get: dnr.get,
      update: dnr.update,
      ...options,
    });
  }

  function add(tokens, context = {}, key = 'uid') {
    tokenRules.add(
      tokens.map((token) => [key, token]),
      { requestDomain: 'tracker.com', topDomain: 'www.site-a.com', ...context },
    );
    return tokenRules.settled;
  }

  function exempt(topDomain, keys = ['uid']) {
    return tokenRules.exempt(keys, { requestDomain: 'tracker.com', topDomain });
  }

  function isReplaced(token, topDomain = 'site-b.com', host = 'tracker.com') {
    const url = `https://${host}/p?uid=${token}`;
    const sent = dnr.redirect(url, { topDomain });
    expect(sent).to.be.oneOf([url, `https://${host}/p?uid=ghostery`]);
    return sent !== url;
  }

  before(function () {
    setLogLevel('off');
  });

  after(function () {
    setLogLevel('info');
  });

  beforeEach(function () {
    dnr = new FakeDNR();
    tokenRules = createTokenRules();
  });

  it('installs a redirect that loses against any block rule', async function () {
    await add([TOKEN]);
    expect([...dnr.rules.values()]).to.deep.equal([
      {
        id: 7000,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: { regexSubstitution: '\\1ghostery\\2' },
        },
        condition: {
          regexFilter: `([?&;]uid=)${TOKEN}([&;#?]|$)`,
          isUrlFilterCaseSensitive: true,
          requestDomains: ['tracker.com'],
          excludedTopDomains: ['tracker.com'],
        },
      },
    ]);
  });

  it('leaves a rule alone that is in place', async function () {
    await add([TOKEN]);
    await add([TOKEN]);
    await add([TOKEN], { topDomain: 'www.site-b.com' });
    expect(dnr.updates).to.have.lengthOf(1);
  });

  describe('rewrites the token', function () {
    beforeEach(async function () {
      await add([TOKEN]);
    });

    for (const [description, path, isRewritten = true] of [
      ['in the query string', (v) => `/p?x=1&uid=${v}&y=2`],
      ['at the end of the URL', (v) => `/p?uid=${v}`],
      ['in front of the fragment', (v) => `/p?uid=${v}#top`],
      ['in the parameter string', (v) => `/p;uid=${v}?x=1`],
      ['each time it occurs', (v) => `/p?uid=${v}&uid=${v}`],
      ['but not as a part of a value', (v) => `/p?uid=${v}0&x=_${v}`, false],
      ['but not under other keys', (v) => `/p?id=${v}&xuid=${v}`, false],
    ]) {
      it(description, function () {
        const url = (value) => `https://tracker.com${path(value)}`;
        const expected = url(isRewritten ? 'ghostery' : TOKEN);
        expect(dnr.redirect(url(TOKEN))).to.equal(expected);
      });
    }

    it('on subdomains of the tracker, but not on other domains', function () {
      expect(isReplaced(TOKEN, 'site-b.com', 'a.tracker.com')).to.be.true;
      expect(isReplaced(TOKEN, 'site-b.com', 'nottracker.com')).to.be.false;
    });

    it('but not on the site of the tracker itself', function () {
      expect(isReplaced(TOKEN, 'tracker.com')).to.be.false;
      expect(isReplaced(TOKEN, 'www.tracker.com')).to.be.false;
    });
  });

  it('escapes characters with a special meaning in regular expressions', async function () {
    const token = 'a$b^c|d[e]f{g}.h*i+j?(k)\\l';
    await add([token]);
    expect(isReplaced(token)).to.be.true;
    expect(isReplaced(token.replace('.', 'X'))).to.be.false;
  });

  it('keeps the placeholder literal', async function () {
    tokenRules = createTokenRules({ placeHolder: 'a\\1$&b' });
    await add([TOKEN]);
    expect(dnr.redirect(`https://tracker.com/p?uid=${TOKEN}&x=1`)).to.equal(
      'https://tracker.com/p?uid=a\\1$&b&x=1',
    );
  });

  it('matches long tokens by their prefix and replaces the whole value', async function () {
    await add([LONG_TOKEN]);
    expect(
      dnr.redirect(`https://tracker.com/p?uid=${LONG_TOKEN}&x=1`),
    ).to.equal('https://tracker.com/p?uid=ghostery&x=1');
  });

  it('stays within the regex limit of the browser for all lengths', async function () {
    tokenRules = createTokenRules({
      ids: { start: 1, end: 1000 },
      maxRules: 999,
    });
    for (const key of ['k', 'uid', 'k'.repeat(89)]) {
      for (let length = 1; length <= 120; length += 1) {
        add(['x'.repeat(length)], {}, key);
      }
    }
    await tokenRules.settled;
    // long tokens share the rule of their prefix, and a single rule above the
    // limit would have rejected all of them
    expect(dnr.rules.size).to.equal(90 + 88 + 2);
  });

  it('skips tokens that cannot be part of a rule', async function () {
    await add(['idé-1234567890']);
    await add(['id 1234567890']);
    await add([TOKEN], {}, 'k'.repeat(90));
    expect(dnr.updates).to.be.empty;
  });

  it('keeps a rule per tracker', async function () {
    await add([TOKEN]);
    await add([TOKEN], { requestDomain: 'other.com' });
    expect(dnr.rules.size).to.equal(2);
    expect(isReplaced(TOKEN, 'site-b.com', 'other.com')).to.be.true;
    expect(isReplaced(TOKEN, 'other.com', 'other.com')).to.be.false;
  });

  it('installs the tokens of requests that come together in one update', async function () {
    add([TOKEN, OTHER_TOKEN]);
    await add([TOKEN]);
    expect(dnr.updates).to.have.lengthOf(1);
    expect(dnr.rules.size).to.equal(2);
  });

  describe('on sites that are known to break with a tracker', function () {
    let brokenSites;

    beforeEach(function () {
      brokenSites = { 'tracker.com': ['broken.com'] };
      tokenRules = createTokenRules({
        excludedTopDomains: (requestDomain) => brokenSites[requestDomain],
      });
    });

    it('leaves the requests to that tracker alone', async function () {
      await add([TOKEN]);
      await add([TOKEN], { requestDomain: 'other.com' });
      expect(isReplaced(TOKEN, 'www.broken.com')).to.be.false;
      expect(isReplaced(TOKEN)).to.be.true;
      expect(isReplaced(TOKEN, 'broken.com', 'other.com')).to.be.true;
    });

    it('follows a change of the sites once the token is seen again', async function () {
      await add([TOKEN]);
      brokenSites = { 'tracker.com': ['also-broken.com'] };
      await add([TOKEN]);
      expect(isReplaced(TOKEN, 'also-broken.com')).to.be.false;
      expect(isReplaced(TOKEN, 'broken.com')).to.be.true;
      expect(dnr.rules.size).to.equal(1);
    });

    it('rewrites the rules when asked to look at the sites again', async function () {
      await add([TOKEN, OTHER_TOKEN]);
      brokenSites = { 'tracker.com': ['also-broken.com'] };
      await tokenRules.refresh();

      expect(dnr.updates).to.have.lengthOf(2);
      for (const token of [TOKEN, OTHER_TOKEN]) {
        expect(isReplaced(token, 'also-broken.com')).to.be.false;
        expect(isReplaced(token, 'broken.com')).to.be.true;
      }
    });

    it('rewrites the rules of an earlier service worker run', async function () {
      await add([TOKEN]);
      brokenSites = { 'tracker.com': ['also-broken.com'] };
      tokenRules = createTokenRules({
        excludedTopDomains: (requestDomain) => brokenSites[requestDomain],
      });
      await add([OTHER_TOKEN]);
      expect(isReplaced(TOKEN, 'also-broken.com')).to.be.false;
    });

    it('keeps the rules off them whatever the pipeline asks for', async function () {
      await add([TOKEN], { topDomain: 'broken.com' });
      expect(isReplaced(TOKEN, 'broken.com')).to.be.false;
    });

    it('installs no rule without knowing them', async function () {
      tokenRules = createTokenRules({
        excludedTopDomains: () => {
          throw new Error('no config');
        },
      });
      await add([TOKEN]);
      expect(dnr.updates).to.be.empty;
    });
  });

  describe('sites where a request should not have been modified', function () {
    it('are taken off the rules of the tracker', async function () {
      await add([TOKEN, OTHER_TOKEN]);
      expect(await exempt('paused.com')).to.be.true;

      for (const token of [TOKEN, OTHER_TOKEN]) {
        expect(isReplaced(token, 'paused.com')).to.be.false;
        expect(isReplaced(token)).to.be.true;
      }
    });

    it('only for the keys that were replaced', async function () {
      await add([TOKEN]);
      await add([OTHER_TOKEN], {}, 'sid');
      expect(await exempt('paused.com', ['sid', 'unknown'])).to.be.true;

      expect(isReplaced(TOKEN, 'paused.com')).to.be.true;
      const url = `https://tracker.com/p?sid=${OTHER_TOKEN}`;
      expect(dnr.redirect(url, { topDomain: 'paused.com' })).to.equal(url);
    });

    it('only for that tracker', async function () {
      await add([TOKEN]);
      await add([TOKEN], { requestDomain: 'other.com' });
      await exempt('paused.com');

      expect(isReplaced(TOKEN, 'paused.com')).to.be.false;
      expect(isReplaced(TOKEN, 'paused.com', 'other.com')).to.be.true;
    });

    it('until the token should be replaced there again', async function () {
      await add([TOKEN]);
      await exempt('paused.com');
      await add([TOKEN], { topDomain: 'www.paused.com' });
      expect(isReplaced(TOKEN, 'www.paused.com')).to.be.true;
    });

    it('in the order in which it was asked for', async function () {
      await add([TOKEN]);
      exempt('paused.com');
      await add([TOKEN], { topDomain: 'paused.com' });
      expect(isReplaced(TOKEN, 'paused.com')).to.be.true;

      add([TOKEN], { topDomain: 'paused.com' });
      await exempt('paused.com');
      expect(isReplaced(TOKEN, 'paused.com')).to.be.false;
    });

    it('also after a restart of the service worker', async function () {
      await add([TOKEN]);
      await exempt('paused.com');
      const updates = dnr.updates.length;

      tokenRules = createTokenRules();
      await add([TOKEN]);
      expect(dnr.updates).to.have.lengthOf(updates);
      expect(isReplaced(TOKEN, 'paused.com')).to.be.false;

      await add([TOKEN], { topDomain: 'paused.com' });
      expect(isReplaced(TOKEN, 'paused.com')).to.be.true;
    });

    it('also from the rules of an earlier service worker run', async function () {
      await add([TOKEN]);
      tokenRules = createTokenRules();
      expect(await exempt('paused.com')).to.be.true;
      expect(isReplaced(TOKEN, 'paused.com')).to.be.false;
    });

    it('but not without a rule', async function () {
      expect(await exempt('paused.com')).to.be.false;
      await add([TOKEN]);
      expect(await exempt('paused.com', [])).to.be.false;
      expect(await exempt('paused.com', ['sid'])).to.be.false;
      expect(dnr.updates).to.have.lengthOf(1);
    });
  });

  describe('with a limited number of rules', function () {
    beforeEach(function () {
      tokenRules = createTokenRules({ ids: { start: 10, end: 12 } });
    });

    it('replaces the least recently used rule', async function () {
      await add(['token-000001']);
      await add(['token-000002']);
      await add(['token-000001']);
      await add(['token-000003']);

      expect(tokenRules.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(isReplaced('token-000001')).to.be.true;
      expect(isReplaced('token-000003')).to.be.true;
      expect(isReplaced('token-000002')).to.be.false;
    });

    it('copes with more tokens in a request than rules', async function () {
      await add(['token-000001', 'token-000002', 'token-000003']);
      expect(tokenRules.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(isReplaced('token-000002')).to.be.true;
      expect(isReplaced('token-000003')).to.be.true;
    });

    it('replaces the rules of an earlier service worker run as well', async function () {
      await add(['token-000001', 'token-000002']);
      tokenRules = createTokenRules({ ids: { start: 10, end: 12 } });
      await add(['token-000003']);
      expect(tokenRules.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(isReplaced('token-000003')).to.be.true;
    });
  });

  describe('after a restart of the service worker', function () {
    beforeEach(async function () {
      await add([TOKEN]);
      tokenRules = createTokenRules();
    });

    it('keeps the rules that are in place, and only adds to them', async function () {
      await add([OTHER_TOKEN]);
      expect(isReplaced(TOKEN)).to.be.true;
      expect(isReplaced(OTHER_TOKEN)).to.be.true;
      expect(dnr.updates.at(-1).removeRuleIds).to.be.empty;
      expect([...dnr.rules.keys()]).to.deep.equal([7000, 7001]);
      expect(tokenRules.size).to.equal(2);
    });

    it('recognizes a token that has a rule', async function () {
      await add([TOKEN]);
      expect(dnr.updates).to.have.lengthOf(1);
    });

    it('removes what it cannot have installed within its ids', async function () {
      await dnr.update({ addRules: [foreignRule(7001)] });
      await add([OTHER_TOKEN]);
      expect(
        [...dnr.rules.values()].map(({ action }) => action.type),
      ).to.deep.equal(['redirect', 'redirect']);
    });
  });

  describe('when the browser rejects a rule', function () {
    it('still installs the other rules of the update', async function () {
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      await add(['invalid-000001', TOKEN]);
      expect(tokenRules.size).to.equal(1);
      expect(isReplaced(TOKEN)).to.be.true;
    });

    it('does not leave the rule behind that it was meant to replace', async function () {
      tokenRules = createTokenRules({ maxRules: 1 });
      await add(['token-000001']);
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      await add(['invalid-000001']);
      expect(dnr.rules.size).to.equal(0);
      expect(tokenRules.size).to.equal(0);
    });

    it('does not try to install it again', async function () {
      dnr.isRegexValid = () => false;
      await add([TOKEN]);
      const attempts = dnr.updates.length;
      await add([TOKEN]);
      expect(dnr.updates).to.have.lengthOf(attempts);
    });
  });

  it('never removes rules of the host extension, even if it hands them over', async function () {
    await dnr.update({ addRules: [foreignRule(1), foreignRule(7450)] });
    await add([TOKEN]);
    await tokenRules.clear();
    expect([...dnr.rules.keys()]).to.deep.equal([1, 7450]);
  });

  describe('with a record of the last use', function () {
    let lastUsed;

    beforeEach(function () {
      lastUsed = new Map();
      tokenRules = createTokenRules({ lastUsed, maxRules: 3 });
    });

    it('notes the day on which a rule was used', async function () {
      await add([TOKEN]);
      expect([...lastUsed]).to.deep.equal([
        [7000, new Date().toISOString().slice(0, 10)],
      ]);
    });

    it('keeps a rule that it knows no day of, as long as there is room', async function () {
      await add([TOKEN]);
      lastUsed.clear();

      tokenRules = createTokenRules({ lastUsed, maxRules: 3 });
      await add([OTHER_TOKEN]);
      expect(isReplaced(TOKEN)).to.be.true;
      expect(tokenRules.size).to.equal(2);
    });

    it('replaces the rules by their days after a restart, first those without one', async function () {
      await add(['token-000001', 'token-000002', 'token-000003']);
      lastUsed.set(7000, '2026-01-01');
      lastUsed.delete(7001);

      tokenRules = createTokenRules({ lastUsed, maxRules: 3 });
      await add(['token-000004']);
      expect(isReplaced('token-000002')).to.be.false;
      expect(isReplaced('token-000001')).to.be.true;
      await add(['token-000005']);
      expect(isReplaced('token-000001')).to.be.false;
      expect(isReplaced('token-000003')).to.be.true;
    });

    it('keeps the rules that were used last when it is allowed fewer of them', async function () {
      await add(['token-000001', 'token-000002', 'token-000003']);
      lastUsed.set(7001, '2026-01-01');

      tokenRules = createTokenRules({ lastUsed, maxRules: 2 });
      await add(['token-000001']);
      expect([...dnr.rules.keys()]).to.deep.equal([7000, 7002]);
    });

    it('forgets everything when the rules are cleared', async function () {
      await add([TOKEN, OTHER_TOKEN]);
      await tokenRules.clear();
      expect(lastUsed.size).to.equal(0);
    });
  });

  describe('#clear', function () {
    it('removes all rules, also those of an earlier service worker run', async function () {
      await add([TOKEN, OTHER_TOKEN]);
      tokenRules = createTokenRules();
      await tokenRules.clear();
      expect(dnr.rules.size).to.equal(0);
      expect(tokenRules.size).to.equal(0);
    });

    it('starts over', async function () {
      await add([TOKEN]);
      await tokenRules.clear();
      await add([TOKEN]);
      expect(isReplaced(TOKEN)).to.be.true;
    });

    it('gives rejected rules another chance', async function () {
      dnr.isRegexValid = () => false;
      await add([TOKEN]);
      dnr.isRegexValid = () => true;
      await tokenRules.clear();
      await add([TOKEN]);
      expect(isReplaced(TOKEN)).to.be.true;
    });
  });
});
