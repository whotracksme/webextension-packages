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

  function ensure(tokens, context = {}, key = 'uid') {
    uut.ensure(
      tokens.map((token) => [key, token]),
      { requestDomain: 'tracker.com', ...context },
    );
    return uut.settled;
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
    expect(dnr.updates).to.have.lengthOf(1);
  });

  describe('rewrites the token', function () {
    beforeEach(async function () {
      await ensure([TOKEN]);
    });

    for (const [description, url, isRewritten = true] of [
      [
        'in the query string',
        (v) => `https://a.tracker.com/p?x=1&uid=${v}&y=2`,
      ],
      ['at the end of the URL', (v) => `https://tracker.com/p?uid=${v}`],
      ['in front of the fragment', (v) => `https://tracker.com/p?uid=${v}#top`],
      ['in the parameter string', (v) => `https://tracker.com/p;uid=${v}?x=1`],
      ['each time it occurs', (v) => `https://tracker.com/p?uid=${v}&uid=${v}`],
      [
        'but not when it is only a part of a value',
        (v) => `https://tracker.com/p?uid=${v}0&x=prefix${v}`,
        false,
      ],
      [
        'but not under other keys',
        (v) => `https://tracker.com/p?id=${v}&xuid=${v}`,
        false,
      ],
      [
        'but not in requests to other domains',
        (v) => `https://nottracker.com/p?uid=${v}`,
        false,
      ],
    ]) {
      it(description, function () {
        const expected = url(isRewritten ? 'ghostery' : TOKEN);
        expect(dnr.redirect(url(TOKEN))).to.equal(expected);
      });
    }

    it('in whichever frame of another site the request is made', function () {
      expect(isReplaced(TOKEN, 'www.site-b.com')).to.be.true;
    });

    it('but not on the site of the tracker itself', function () {
      expect(isReplaced(TOKEN, 'tracker.com')).to.be.false;
      expect(isReplaced(TOKEN, 'www.tracker.com')).to.be.false;
    });
  });

  it('escapes characters with a special meaning in regular expressions', async function () {
    const token = 'a$b^c|d[e]f{g}.h*i+j?(k)\\l';
    await ensure([token]);
    expect(dnr.redirect(`https://tracker.com/p?uid=${token}&x=1`)).to.equal(
      'https://tracker.com/p?uid=ghostery&x=1',
    );
    expect(isReplaced('aXb')).to.be.false;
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
        ensure(['x'.repeat(length)], {}, key);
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
    expect(isReplaced(TOKEN, 'site-b.com', 'other.com')).to.be.true;
  });

  it('installs all tokens of a request in one update', async function () {
    await ensure([TOKEN, OTHER_TOKEN, TOKEN]);
    expect(dnr.updates).to.have.lengthOf(1);
    expect(dnr.rules.size).to.equal(2);
  });

  it('installs the tokens of requests that come together in one update', async function () {
    ensure([TOKEN]);
    await ensure([OTHER_TOKEN]);
    expect(dnr.updates).to.have.lengthOf(1);
    expect(dnr.rules.size).to.equal(2);
  });

  it('leaves requests alone on sites that are known to break', async function () {
    await ensure([TOKEN], { excludedTopDomains: ['broken.com'] });
    expect(isReplaced(TOKEN, 'www.broken.com')).to.be.false;
    expect(isReplaced(TOKEN)).to.be.true;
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
      expect(isReplaced('token-000001')).to.be.true;
      expect(isReplaced('token-000003')).to.be.true;
      expect(isReplaced('token-000002')).to.be.false;
    });

    it('copes with more tokens in a request than rules', async function () {
      await ensure(['token-000001', 'token-000002', 'token-000003']);
      expect(uut.size).to.equal(2);
      expect([...dnr.rules.keys()].sort()).to.deep.equal([10, 11]);
      expect(isReplaced('token-000002')).to.be.true;
      expect(isReplaced('token-000003')).to.be.true;
    });

    it('can be limited further than the ids allow', async function () {
      uut = createTokenRules({ maxRules: 1 });
      await ensure(['token-000001']);
      await ensure(['token-000002']);
      expect([...dnr.rules.keys()]).to.deep.equal([7000]);
      expect(isReplaced('token-000002')).to.be.true;
    });
  });

  describe('when the browser rejects a rule', function () {
    it('does not leave the rule behind that it was meant to replace', async function () {
      uut = createTokenRules({ maxRules: 1 });
      await ensure(['token-000001']);
      dnr.isRegexValid = (regex) => !regex.includes('invalid');
      await ensure(['invalid-000001']);
      expect(dnr.rules.size).to.equal(0);
      expect(uut.size).to.equal(0);
    });

    it('installs no rules in a browser that cannot tell the top site', async function () {
      dnr.unknownConditions = ['excludedTopDomains'];
      await ensure([TOKEN, OTHER_TOKEN]);
      expect(dnr.rules.size).to.equal(0);
      expect(uut.size).to.equal(0);
    });
  });

  describe('rules of the host extension', function () {
    beforeEach(async function () {
      await dnr.update({ addRules: [foreignRule(1), foreignRule(7450)] });
    });

    it('are never removed, even if the host extension hands them over', async function () {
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
      expect(isReplaced(TOKEN)).to.be.true;
    });
  });
});
