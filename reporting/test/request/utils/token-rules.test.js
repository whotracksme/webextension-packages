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
const LONG_TOKEN = 'Zx9'.repeat(70);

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
    return new TokenRules({ placeHolder: 'ghostery', ...options });
  }

  async function ensure(tokens, context = {}) {
    const enforced = uut.ensure(
      tokens.map((token) => ['uid', token]),
      { requestDomain: 'tracker.com', topDomain: 'www.site-a.com', ...context },
    );
    await uut.settled;
    return enforced;
  }

  function exempt(tokens, topDomain) {
    uut.exempt(
      tokens.map((token) => ['uid', token]),
      { requestDomain: 'tracker.com', topDomain },
    );
  }

  before(function () {
    setLogLevel('off');
  });

  after(function () {
    setLogLevel('info');
  });

  beforeEach(function () {
    dnr = new FakeDNR();
    globalThis.chrome = { declarativeNetRequest: dnr };
    uut = createTokenRules();
  });

  afterEach(function () {
    delete globalThis.chrome;
  });

  it('is supported only if session rules are available', function () {
    expect(TokenRules.isSupported()).to.be.true;
    globalThis.chrome = {};
    expect(TokenRules.isSupported()).to.be.false;
  });

  it('reports a token as enforced once its rule is installed', async function () {
    expect(await ensure([TOKEN])).to.be.false;
    expect(await ensure([TOKEN])).to.be.true;
    expect(dnr.updates).to.have.lengthOf(1);
  });

  it('installs a redirect that loses against any block rule', async function () {
    await ensure([TOKEN]);
    expect([...dnr.rules.values()]).to.deep.equal([
      {
        id: 2000,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: { regexSubstitution: '\\1ghostery\\2' },
        },
        condition: {
          regexFilter: `([?&;]uid=)${TOKEN}([&;#?]|$)`,
          isUrlFilterCaseSensitive: true,
          domainType: 'thirdParty',
          requestDomains: ['tracker.com'],
        },
      },
    ]);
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
    const [rule] = dnr.rules.values();
    expect(rule.condition.regexFilter.length).to.be.lessThan(120);
    expect(
      dnr.redirect(`https://tracker.com/p?uid=${LONG_TOKEN}&x=1`),
    ).to.equal('https://tracker.com/p?uid=ghostery&x=1');
    expect(
      dnr.redirect(`https://tracker.com/p;uid=${LONG_TOKEN}?x=1`),
    ).to.equal('https://tracker.com/p;uid=ghostery?x=1');
  });

  it('skips tokens that cannot occur in a request URL', async function () {
    expect(await ensure(['idé-1234567890'])).to.be.false;
    expect(await ensure(['id 1234567890'])).to.be.false;
    expect(dnr.rules.size).to.equal(0);
  });

  it('shares the rule of a token between trackers', async function () {
    await ensure([TOKEN]);
    expect(await ensure([TOKEN], { requestDomain: 'other.com' })).to.be.false;
    expect(await ensure([TOKEN], { requestDomain: 'other.com' })).to.be.true;
    expect(await ensure([TOKEN])).to.be.true;

    const [rule, ...others] = dnr.rules.values();
    expect(others).to.be.empty;
    expect(rule.condition.requestDomains).to.deep.equal([
      'tracker.com',
      'other.com',
    ]);
    expect(dnr.redirect(`https://other.com/p?uid=${TOKEN}`)).to.equal(
      'https://other.com/p?uid=ghostery',
    );
  });

  it('installs all tokens of a request in one update', async function () {
    await ensure([TOKEN, 'f0e1d2c3b4a5f6e7d8c9', TOKEN]);
    expect(dnr.updates).to.have.lengthOf(1);
    expect(dnr.rules.size).to.equal(2);
  });

  describe('exclusions', function () {
    it('do not modify requests on sites that are known to break', async function () {
      await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
      const url = `https://tracker.com/p?uid=${TOKEN}`;
      expect(dnr.redirect(url, { topDomain: 'www.broken.com' })).to.equal(url);
      expect(dnr.redirect(url, { topDomain: 'www.site-b.com' })).to.equal(
        'https://tracker.com/p?uid=ghostery',
      );
    });

    it('learn about sites where requests must not be modified', async function () {
      await ensure([TOKEN]);
      exempt([TOKEN], 'paused.com');
      await uut.settled;

      const url = `https://tracker.com/p?uid=${TOKEN}`;
      expect(dnr.redirect(url, { topDomain: 'paused.com' })).to.equal(url);
      expect(dnr.redirect(url, { topDomain: 'www.site-b.com' })).to.equal(
        'https://tracker.com/p?uid=ghostery',
      );
    });

    it('are lifted when the token should be replaced on the site again', async function () {
      await ensure([TOKEN]);
      exempt([TOKEN], 'paused.com');
      expect(await ensure([TOKEN], { topDomain: 'paused.com' })).to.be.false;
      expect(await ensure([TOKEN], { topDomain: 'paused.com' })).to.be.true;
      expect(
        dnr.redirect(`https://tracker.com/p?uid=${TOKEN}`, {
          topDomain: 'paused.com',
        }),
      ).to.equal('https://tracker.com/p?uid=ghostery');
    });

    it('apply only to the tracker they were learned for', async function () {
      await ensure([TOKEN]);
      await ensure([TOKEN], { requestDomain: 'other.com' });
      exempt([TOKEN], 'paused.com');
      await uut.settled;

      expect(dnr.rules.size).to.equal(2);
      const url = `https://tracker.com/p?uid=${TOKEN}`;
      expect(dnr.redirect(url, { topDomain: 'paused.com' })).to.equal(url);
      expect(
        dnr.redirect(`https://other.com/p?uid=${TOKEN}`, {
          topDomain: 'paused.com',
        }),
      ).to.equal('https://other.com/p?uid=ghostery');
      expect(dnr.redirect(url, { topDomain: 'www.site-b.com' })).to.equal(
        'https://tracker.com/p?uid=ghostery',
      );
      expect(await ensure([TOKEN], { requestDomain: 'other.com' })).to.be.true;
    });

    it('do not keep a rule of their own once they are lifted', async function () {
      await ensure([TOKEN]);
      await ensure([TOKEN], { requestDomain: 'other.com' });
      exempt([TOKEN], 'paused.com');
      await ensure([TOKEN], { topDomain: 'paused.com' });

      expect(uut.size).to.equal(1);
      expect(dnr.rules.size).to.equal(1);
      expect(await ensure([TOKEN], { topDomain: 'paused.com' })).to.be.true;
      expect(await ensure([TOKEN], { requestDomain: 'other.com' })).to.be.true;
    });

    it('ignore tokens without a rule', async function () {
      exempt([TOKEN], 'paused.com');
      await uut.settled;
      expect(dnr.updates).to.have.lengthOf(0);
    });

    it('fall back to initiator domains on browsers without topDomains', async function () {
      dnr.unknownConditions = ['excludedTopDomains'];
      await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
      const [rule] = dnr.rules.values();
      expect(rule.condition).to.not.have.property('excludedTopDomains');
      expect(rule.condition.excludedInitiatorDomains).to.deep.equal([
        'broken.com',
      ]);
      expect(await ensure([TOKEN])).to.be.true;
    });
  });

  describe('with a limited number of rules', function () {
    beforeEach(function () {
      uut = createTokenRules({ idStart: 10, maxRules: 2 });
    });

    it('replaces the least recently used rule', async function () {
      await ensure(['token-000001']);
      await ensure(['token-000002']);
      await ensure(['token-000001']);
      await ensure(['token-000003']);

      expect(uut.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(await ensure(['token-000001'])).to.be.true;
      expect(await ensure(['token-000003'])).to.be.true;
      expect(await ensure(['token-000002'])).to.be.false;
    });

    it('does not count trackers against the limit', async function () {
      for (const requestDomain of ['tracker.com', 'other.com', 'third.com']) {
        await ensure(['token-000001', 'token-000002'], { requestDomain });
      }
      expect(dnr.rules.size).to.equal(2);
      for (const requestDomain of ['tracker.com', 'other.com', 'third.com']) {
        expect(
          await ensure(['token-000001', 'token-000002'], { requestDomain }),
        ).to.be.true;
      }
    });

    it('forgets all trackers of a replaced rule', async function () {
      await ensure(['token-000001']);
      await ensure(['token-000001'], { requestDomain: 'other.com' });
      await ensure(['token-000002']);
      await ensure(['token-000003']);

      const url = 'https://other.com/p?uid=token-000001';
      expect(dnr.redirect(url)).to.equal(url);
      expect(await ensure(['token-000001'], { requestDomain: 'other.com' })).to
        .be.false;
      expect(dnr.redirect(url)).to.equal('https://other.com/p?uid=ghostery');
      expect(dnr.redirect('https://tracker.com/p?uid=token-000001')).to.equal(
        'https://tracker.com/p?uid=token-000001',
      );
    });

    it('copes with more tokens in a request than rules', async function () {
      await ensure(['token-000001', 'token-000002', 'token-000003']);
      expect(uut.size).to.equal(2);
      expect(dnr.rules.size).to.equal(2);
      expect(await ensure(['token-000002', 'token-000003'])).to.be.true;
    });
  });

  describe('when the browser rejects a rule', function () {
    it('still installs the other rules of the update', async function () {
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      expect(await ensure(['invalid-000001', TOKEN])).to.be.false;
      expect(dnr.rules.size).to.equal(1);
      expect(await ensure([TOKEN])).to.be.true;
    });

    it('does not leave the rule behind that it was meant to replace', async function () {
      uut = createTokenRules({ idStart: 10, maxRules: 1 });
      await ensure(['token-000001']);
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      await ensure(['invalid-000001']);
      expect(dnr.rules.size).to.equal(0);
    });

    it('does not try to install it again', async function () {
      dnr.isRegexValid = () => false;
      await ensure([TOKEN]);
      const attempts = dnr.updates.length;
      expect(await ensure([TOKEN])).to.be.false;
      expect(dnr.updates).to.have.lengthOf(attempts);
    });
  });

  it('picks up the rules of an earlier service worker run', async function () {
    await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
    await ensure([LONG_TOKEN]);
    await ensure([LONG_TOKEN], { requestDomain: 'other.com' });
    const updates = dnr.updates.length;

    uut = createTokenRules();
    await uut.init();

    expect(uut.size).to.equal(2);
    expect(await ensure([TOKEN])).to.be.true;
    expect(await ensure([LONG_TOKEN])).to.be.true;
    expect(await ensure([LONG_TOKEN], { requestDomain: 'other.com' })).to.be
      .true;
    expect(await ensure([TOKEN], { topDomain: 'broken.com' })).to.be.false;
    expect(dnr.updates).to.have.lengthOf(updates + 1);
  });

  it('leaves foreign rules in its id range alone', async function () {
    const foreign = foreignRule(2000);
    await dnr.updateSessionRules({ addRules: [foreign] });
    await uut.init();
    expect(uut.size).to.equal(0);

    await ensure([TOKEN]);
    expect(await ensure([TOKEN])).to.be.true;
    await uut.clear();
    expect([...dnr.rules.values()]).to.deep.equal([foreign]);
  });

  it('does not remove a rule that took one of its ids later', async function () {
    uut = createTokenRules({ idStart: 10, maxRules: 2 });
    await ensure(['token-000001']);
    const foreign = foreignRule(11);
    await dnr.updateSessionRules({ addRules: [foreign] });

    await ensure(['token-000002']);
    await uut.clear();
    expect([...dnr.rules.values()]).to.deep.equal([foreign]);
  });

  it('leaves the session rules of others alone', async function () {
    const foreign = foreignRule(1333);
    await dnr.updateSessionRules({ addRules: [foreign] });
    await uut.init();
    await ensure([TOKEN]);
    await uut.clear();

    expect(uut.size).to.equal(0);
    expect([...dnr.rules.values()]).to.deep.equal([foreign]);
  });
});
