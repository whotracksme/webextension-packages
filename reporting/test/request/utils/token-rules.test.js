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
  return {
    id,
    priority: 1,
    action: { type: 'block' },
    condition: { urlFilter: 'foo' },
  };
}

describe('request/utils/token-rules', function () {
  let dnr;
  let uut;

  function createTokenRules(options = {}) {
    return new TokenRules({
      placeHolder: 'ghostery',
      ids: IDS,
      get: dnr.get,
      update: dnr.update,
      ...options,
    });
  }

  async function ensure(tokens, context = {}, key = 'uid') {
    uut.ensure(
      tokens.map((token) => [key, token]),
      { requestDomain: 'tracker.com', topDomain: 'www.site-a.com', ...context },
    );
    await uut.settled;
  }

  async function exempt(topDomain, keys = ['uid']) {
    const found = uut.exempt(keys, { requestDomain: 'tracker.com', topDomain });
    await uut.settled;
    return found;
  }

  function sent(
    token,
    { topDomain = 'www.site-b.com', host = 'tracker.com' } = {},
  ) {
    return dnr.redirect(`https://${host}/p?uid=${token}`, { topDomain });
  }

  function replaced(host = 'tracker.com') {
    return `https://${host}/p?uid=ghostery`;
  }

  function untouched(token, host = 'tracker.com') {
    return `https://${host}/p?uid=${token}`;
  }

  before(function () {
    setLogLevel('off');
  });

  after(function () {
    setLogLevel('info');
  });

  beforeEach(function () {
    dnr = new FakeDNR();
    uut = createTokenRules();
  });

  it('requires ids of its own and the means to apply rules', function () {
    expect(() => new TokenRules({ placeHolder: 'ghostery' })).to.throw(/ids/);
    expect(() => createTokenRules({ ids: { start: 5, end: 5 } })).to.throw(
      /ids/,
    );
    expect(() => createTokenRules({ update: undefined })).to.throw(/update/);
  });

  it('installs a redirect that loses against any block rule', async function () {
    await ensure([TOKEN]);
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
    await ensure([TOKEN]);
    await ensure([TOKEN]);
    await ensure([TOKEN], { topDomain: 'www.site-b.com' });
    expect(dnr.updates).to.have.lengthOf(1);
  });

  describe('rewrites the token', function () {
    beforeEach(async function () {
      await ensure([TOKEN]);
    });

    for (const [description, url, expected] of [
      [
        'in the query string',
        `https://a.tracker.com/p?x=1&uid=${TOKEN}&y=2`,
        'https://a.tracker.com/p?x=1&uid=ghostery&y=2',
      ],
      [
        'at the end of the URL',
        `https://tracker.com/p?uid=${TOKEN}`,
        'https://tracker.com/p?uid=ghostery',
      ],
      [
        'in front of the fragment',
        `https://tracker.com/p?uid=${TOKEN}#top`,
        'https://tracker.com/p?uid=ghostery#top',
      ],
      [
        'in the parameter string',
        `https://tracker.com/p;uid=${TOKEN}?x=1`,
        'https://tracker.com/p;uid=ghostery?x=1',
      ],
      [
        'each time it occurs',
        `https://tracker.com/p?uid=${TOKEN}&uid=${TOKEN}`,
        'https://tracker.com/p?uid=ghostery&uid=ghostery',
      ],
    ]) {
      it(description, function () {
        expect(dnr.redirect(url)).to.equal(expected);
      });
    }

    it('but not when it is only a part of a value', function () {
      const url = `https://tracker.com/p?uid=${TOKEN}0&x=prefix${TOKEN}`;
      expect(dnr.redirect(url)).to.equal(url);
    });

    it('but not under other keys', function () {
      const url = `https://tracker.com/p?id=${TOKEN}&xuid=${TOKEN}`;
      expect(dnr.redirect(url)).to.equal(url);
    });

    it('but not in requests to other domains', function () {
      const url = `https://nottracker.com/p?uid=${TOKEN}`;
      expect(dnr.redirect(url)).to.equal(url);
    });

    it('in whichever frame of another site the request is made', function () {
      expect(sent(TOKEN, { topDomain: 'www.site-b.com' })).to.equal(replaced());
    });

    it('but not on the site of the tracker itself', function () {
      for (const topDomain of ['tracker.com', 'www.tracker.com']) {
        expect(sent(TOKEN, { topDomain })).to.equal(untouched(TOKEN));
      }
    });
  });

  it('escapes characters with a special meaning in regular expressions', async function () {
    const token = 'a$b^c|d[e]f{g}.h*i+j?(k)\\l';
    await ensure([token]);
    expect(dnr.redirect(`https://tracker.com/p?uid=${token}&x=1`)).to.equal(
      'https://tracker.com/p?uid=ghostery&x=1',
    );
    expect(dnr.redirect('https://tracker.com/p?uid=aXb&x=1')).to.equal(
      'https://tracker.com/p?uid=aXb&x=1',
    );
  });

  it('keeps the placeholder literal', async function () {
    uut = createTokenRules({ placeHolder: 'a\\1$&b' });
    await ensure([TOKEN]);
    expect(dnr.redirect(`https://tracker.com/p?uid=${TOKEN}&x=1`)).to.equal(
      'https://tracker.com/p?uid=a\\1$&b&x=1',
    );
  });

  it('matches long tokens by their prefix and replaces the whole value', async function () {
    await ensure([LONG_TOKEN]);
    expect(dnr.rules.size).to.equal(1);
    expect(
      dnr.redirect(`https://tracker.com/p?uid=${LONG_TOKEN}&x=1`),
    ).to.equal('https://tracker.com/p?uid=ghostery&x=1');
    expect(
      dnr.redirect(`https://tracker.com/p;uid=${LONG_TOKEN}?x=1`),
    ).to.equal('https://tracker.com/p;uid=ghostery?x=1');
  });

  it('stays within the regex limit of the browser for all lengths', async function () {
    uut = createTokenRules({ ids: { start: 1, end: 2000 }, maxRules: 2000 });
    let expected = 0;
    for (const key of ['k', 'uid', 'k'.repeat(30), 'k'.repeat(89)]) {
      for (let length = 1; length <= 120; length += 1) {
        uut.ensure([[key, 'x'.repeat(length)]], {
          requestDomain: 'tracker.com',
          topDomain: 'www.site-a.com',
        });
      }
      await uut.settled;
      // long tokens share the rule of their prefix
      expected += Math.min(120, 90 - key.length + 1);
      expect(dnr.rules.size).to.equal(expected);
    }
    expect(uut.size).to.equal(expected);
  });

  it('skips tokens that cannot be part of a rule', async function () {
    await ensure(['idé-1234567890']);
    await ensure(['id 1234567890']);
    await ensure([TOKEN], {}, 'k'.repeat(90));
    expect(dnr.updates).to.be.empty;
  });

  it('keeps a rule per tracker', async function () {
    await ensure([TOKEN]);
    await ensure([TOKEN], { requestDomain: 'other.com' });
    expect(
      [...dnr.rules.values()].map(({ condition }) => [
        condition.requestDomains,
        condition.excludedTopDomains,
      ]),
    ).to.deep.equal([
      [['tracker.com'], ['tracker.com']],
      [['other.com'], ['other.com']],
    ]);
    expect(sent(TOKEN, { host: 'other.com' })).to.equal(replaced('other.com'));
  });

  it('installs all tokens of a request in one update', async function () {
    await ensure([TOKEN, OTHER_TOKEN, TOKEN]);
    expect(dnr.updates).to.have.lengthOf(1);
    expect(dnr.rules.size).to.equal(2);
  });

  it('installs the tokens of requests that come together in one update', async function () {
    const context = { requestDomain: 'tracker.com', topDomain: 'site-a.com' };
    uut.ensure([['uid', TOKEN]], context);
    uut.ensure([['uid', OTHER_TOKEN]], context);
    await uut.settled;
    expect(dnr.updates).to.have.lengthOf(1);
    expect(dnr.rules.size).to.equal(2);
  });

  describe('exclusions', function () {
    it('do not modify requests on sites that are known to break', async function () {
      await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
      expect(sent(TOKEN, { topDomain: 'www.broken.com' })).to.equal(
        untouched(TOKEN),
      );
      expect(sent(TOKEN)).to.equal(replaced());
    });

    it('learn about sites where requests must not be modified', async function () {
      await ensure([TOKEN, OTHER_TOKEN]);
      expect(await exempt('paused.com')).to.be.true;

      for (const token of [TOKEN, OTHER_TOKEN]) {
        expect(sent(token, { topDomain: 'paused.com' })).to.equal(
          untouched(token),
        );
        expect(sent(token)).to.equal(replaced());
      }
    });

    it('apply only to the keys they were learned for', async function () {
      await ensure([TOKEN]);
      await ensure([OTHER_TOKEN], {}, 'sid');
      expect(await exempt('paused.com', ['sid', 'unknown'])).to.be.true;

      expect(sent(TOKEN, { topDomain: 'paused.com' })).to.equal(replaced());
      const url = `https://tracker.com/p?sid=${OTHER_TOKEN}`;
      expect(dnr.redirect(url, { topDomain: 'paused.com' })).to.equal(url);
    });

    it('apply only to the tracker they were learned for', async function () {
      await ensure([TOKEN]);
      await ensure([TOKEN], { requestDomain: 'other.com' });
      await exempt('paused.com');

      expect(sent(TOKEN, { topDomain: 'paused.com' })).to.equal(
        untouched(TOKEN),
      );
      expect(
        sent(TOKEN, { topDomain: 'paused.com', host: 'other.com' }),
      ).to.equal(replaced('other.com'));
    });

    it('are lifted when the token should be replaced on the site again', async function () {
      await ensure([TOKEN]);
      await exempt('paused.com');
      await ensure([TOKEN], { topDomain: 'www.paused.com' });
      expect(sent(TOKEN, { topDomain: 'www.paused.com' })).to.equal(replaced());
    });

    it('are not learned without a rule', async function () {
      expect(await exempt('paused.com')).to.be.false;
      await ensure([TOKEN]);
      expect(await exempt('paused.com', [])).to.be.false;
      expect(await exempt('paused.com', ['sid'])).to.be.false;
      expect(dnr.updates).to.have.lengthOf(1);
    });
  });

  describe('with sites of the host extension that must stay unmodified', function () {
    let sites;

    beforeEach(async function () {
      sites = ['exempt.com'];
      uut = createTokenRules({ excludedTopDomains: async () => sites });
      await uut.init();
    });

    it('never installs a rule without them', async function () {
      await ensure([TOKEN]);
      expect(dnr.updates).to.have.lengthOf(1);
      const [rule] = dnr.rules.values();
      expect(rule.condition.excludedTopDomains).to.deep.equal([
        'exempt.com',
        'tracker.com',
      ]);
      expect(sent(TOKEN, { topDomain: 'shop.exempt.com' })).to.equal(
        untouched(TOKEN),
      );
      expect(sent(TOKEN)).to.equal(replaced());
    });

    it('keeps them whatever the pipeline asks for', async function () {
      await ensure([TOKEN], { topDomain: 'exempt.com' });
      expect(sent(TOKEN, { topDomain: 'exempt.com' })).to.equal(
        untouched(TOKEN),
      );
    });

    it('rewrites the rules when the sites change', async function () {
      await ensure([TOKEN, OTHER_TOKEN]);
      sites = ['exempt.com', 'other-exempt.com'];
      await uut.refresh();

      expect(dnr.updates).to.have.lengthOf(2);
      for (const token of [TOKEN, OTHER_TOKEN]) {
        expect(sent(token, { topDomain: 'other-exempt.com' })).to.equal(
          untouched(token),
        );
      }

      sites = [];
      await uut.refresh();
      expect(sent(TOKEN, { topDomain: 'exempt.com' })).to.equal(replaced());
    });

    it('rewrites the rules of an earlier service worker run', async function () {
      await ensure([TOKEN]);
      sites = ['other-exempt.com'];
      uut = createTokenRules({ excludedTopDomains: () => sites });
      await uut.init();
      expect(sent(TOKEN, { topDomain: 'other-exempt.com' })).to.equal(
        untouched(TOKEN),
      );
    });

    it('does not start without knowing them', async function () {
      uut = createTokenRules({
        excludedTopDomains: () => Promise.reject(new Error('no config')),
      });
      await expect(uut.init()).to.be.rejectedWith('no config');
    });
  });

  describe('with a limited number of rules', function () {
    beforeEach(function () {
      uut = createTokenRules({ ids: { start: 10, end: 12 } });
    });

    it('replaces the least recently used rule', async function () {
      await ensure(['token-000001']);
      await ensure(['token-000002']);
      await ensure(['token-000001']);
      await ensure(['token-000003']);

      expect(uut.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(sent('token-000001')).to.equal(replaced());
      expect(sent('token-000003')).to.equal(replaced());
      expect(sent('token-000002')).to.equal(untouched('token-000002'));
    });

    it('copes with more tokens in a request than rules', async function () {
      await ensure(['token-000001', 'token-000002', 'token-000003']);
      expect(uut.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(sent('token-000002')).to.equal(replaced());
      expect(sent('token-000003')).to.equal(replaced());
    });

    it('can be limited further than the ids allow', async function () {
      uut = createTokenRules({ maxRules: 1 });
      await ensure(['token-000001']);
      await ensure(['token-000002']);
      expect([...dnr.rules.keys()]).to.deep.equal([7000]);
      expect(sent('token-000002')).to.equal(replaced());
    });
  });

  describe('when the browser rejects a rule', function () {
    it('still installs the other rules of the update', async function () {
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      await ensure(['invalid-000001', TOKEN]);
      expect(uut.size).to.equal(1);
      expect(sent(TOKEN)).to.equal(replaced());
    });

    it('does not leave the rule behind that it was meant to replace', async function () {
      uut = createTokenRules({ maxRules: 1 });
      await ensure(['token-000001']);
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      await ensure(['invalid-000001']);
      expect(dnr.rules.size).to.equal(0);
      expect(uut.size).to.equal(0);
    });

    it('does not try to install it again', async function () {
      dnr.isRegexValid = () => false;
      await ensure([TOKEN]);
      const attempts = dnr.updates.length;
      await ensure([TOKEN]);
      expect(dnr.updates).to.have.lengthOf(attempts);
    });

    it('installs no rules in a browser that cannot tell the top site', async function () {
      dnr.unknownConditions = ['excludedTopDomains'];
      await ensure([TOKEN, OTHER_TOKEN]);
      expect(dnr.rules.size).to.equal(0);
      expect(uut.size).to.equal(0);
    });
  });

  describe('after a restart of the service worker', function () {
    it('picks up the rules that are in place', async function () {
      await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
      await ensure([LONG_TOKEN]);
      await ensure([TOKEN], { requestDomain: 'other.com' });
      await exempt('paused.com');
      const updates = dnr.updates.length;

      uut = createTokenRules();
      await uut.init();

      expect(uut.size).to.equal(3);
      await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
      await ensure([LONG_TOKEN]);
      await ensure([TOKEN], { requestDomain: 'other.com' });
      expect(dnr.updates).to.have.lengthOf(updates);
      expect(sent(TOKEN, { topDomain: 'paused.com' })).to.equal(
        untouched(TOKEN),
      );

      await ensure([TOKEN], { topDomain: 'paused.com' });
      expect(sent(TOKEN, { topDomain: 'paused.com' })).to.equal(replaced());
    });

    it('removes what it cannot read in its ids', async function () {
      await ensure([TOKEN]);
      await dnr.update({ addRules: [foreignRule(7001)] });

      uut = createTokenRules();
      await uut.init();
      expect([...dnr.rules.keys()]).to.deep.equal([7000]);
    });

    it('keeps no more rules than it is allowed to', async function () {
      await ensure(['token-000001', 'token-000002', 'token-000003']);
      uut = createTokenRules({ maxRules: 2 });
      await uut.init();
      expect(uut.size).to.equal(2);
      expect(dnr.rules.size).to.equal(2);
    });
  });

  describe('rules of the host extension', function () {
    beforeEach(async function () {
      await dnr.update({ addRules: [foreignRule(1), foreignRule(7450)] });
    });

    it('are never removed, even if the host extension hands them over', async function () {
      await uut.init();
      await ensure([TOKEN]);
      await uut.clear();
      expect([...dnr.rules.keys()]).to.deep.equal([1, 7450]);
      expect(
        dnr.updates.flatMap(({ removeRuleIds }) => removeRuleIds),
      ).to.not.include.members([1, 7450]);
    });

    it('never get in the way of new rules', async function () {
      uut = createTokenRules({ ids: { start: 7448, end: 7450 } });
      await ensure(['token-000001', 'token-000002', 'token-000003']);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([1, 7448, 7449, 7450]);
    });
  });

  describe('#clear', function () {
    it('removes all rules, also those of an earlier service worker run', async function () {
      await ensure([TOKEN, OTHER_TOKEN]);
      uut = createTokenRules();
      await uut.clear();
      expect(dnr.rules.size).to.equal(0);
      expect(uut.size).to.equal(0);
    });

    it('starts over', async function () {
      await ensure([TOKEN]);
      await uut.clear();
      await ensure([TOKEN]);
      expect(sent(TOKEN)).to.equal(replaced());
    });

    it('gives rejected rules another chance', async function () {
      dnr.isRegexValid = () => false;
      await ensure([TOKEN]);
      dnr.isRegexValid = () => true;
      await uut.clear();
      await ensure([TOKEN]);
      expect(sent(TOKEN)).to.equal(replaced());
    });
  });

  describe('with a record of the last use', function () {
    let lastUsed;

    beforeEach(function () {
      lastUsed = new Map();
      uut = createTokenRules({ lastUsed, maxRules: 2 });
    });

    it('notes the day on which a rule was used', async function () {
      await ensure([TOKEN]);
      expect([...lastUsed]).to.deep.equal([
        [7000, new Date().toISOString().slice(0, 10)],
      ]);
    });

    it('removes the rules that expired', async function () {
      await ensure([TOKEN, OTHER_TOKEN]);
      lastUsed.delete(7000);
      await uut.expire();
      expect([...dnr.rules.keys()]).to.deep.equal([7001]);
      expect(uut.size).to.equal(1);
    });

    it('removes the rules that expired while the service worker was down', async function () {
      await ensure([TOKEN, OTHER_TOKEN]);
      lastUsed.delete(7001);
      uut = createTokenRules({ lastUsed });
      await uut.init();
      expect([...dnr.rules.keys()]).to.deep.equal([7000]);
    });

    it('forgets about the rules that it removes', async function () {
      await ensure(['token-000001', 'token-000002']);
      await ensure(['token-000003']);
      expect([...lastUsed.keys()].sort()).to.deep.equal([7000, 7001]);
      await uut.clear();
      expect(lastUsed.size).to.equal(0);
    });

    it('still knows the least recently used rule after a restart', async function () {
      await ensure(['token-000001', 'token-000002']);
      lastUsed.set(7000, '2026-01-02');
      lastUsed.set(7001, '2026-01-01');

      uut = createTokenRules({ lastUsed, maxRules: 2 });
      await uut.init();
      await ensure(['token-000003']);
      expect(sent('token-000001')).to.equal(replaced());
      expect(sent('token-000002')).to.equal(untouched('token-000002'));
    });
  });
});
