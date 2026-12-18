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
import { IDBFactory } from 'fake-indexeddb';

import Database from '../../../src/request/database.js';
import TokenTelemetry from '../../../src/request/steps/token-telemetry/index.js';
import TokenPipeline from '../../../src/request/steps/token-telemetry/token-pipeline.js';
import md5, { truncatedHash } from '../../../src/md5.js';
import { parse } from '../../../src/utils/url.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const OPTIONS = {
  TOKEN_BATCH_INTERVAL: 50 * 1000,
  TOKEN_BATCH_SIZE: 2,
  TOKEN_MESSAGE_SIZE: 10,
  CLEAN_INTERVAL: 4 * 60 * 1000,
  NEW_ENTRY_MIN_AGE: HOUR,
  MIN_COUNT: 1,
  LOW_COUNT_DISCARD_AGE: 3 * DAY,
};

describe('request/steps/token-telemetry', function () {
  let clock;
  let database;
  let pipeline;

  // seen once, never sent
  function row(token, age) {
    return {
      token,
      created: Date.now() - age,
      safe: true,
      lastSent: '',
      sites: ['site'],
      trackers: ['tracker'],
      count: 1,
    };
  }

  before(function () {
    chrome.storage.session = chrome.storage.local;
    globalThis.chrome = chrome;
  });

  beforeEach(async function () {
    chrome.flush();
    chrome.storage.session.get.yields({});
    globalThis.indexedDB = new IDBFactory();
    clock = sinon.useFakeTimers({
      now: new Date('2026-01-10'),
      shouldAdvanceTime: true,
    });
    database = new Database();
    await database.init();
    pipeline = new TokenPipeline({
      name: 'tokens',
      db: database.tokens,
      trustedClock: { getTimeAsYYYYMMDD: () => '20260110' },
      options: OPTIONS,
      sendMessage: () => {},
      batchInterval: OPTIONS.TOKEN_BATCH_INTERVAL,
      batchLimit: OPTIONS.TOKEN_BATCH_SIZE,
    });
    await pipeline.init();
  });

  afterEach(function () {
    database.unload();
    clock.restore();
    delete globalThis.indexedDB;
  });

  after(function () {
    chrome.flush();
    delete globalThis.chrome;
  });

  describe('#clean', function () {
    it('forgets after three days what was seen only once', async function () {
      await database.tokens.bulkPut([
        row('old', 4 * DAY),
        row('recent', 2 * DAY),
      ]);
      await pipeline.clean();
      expect(await database.tokens.uniqueKeys()).to.deep.equal(['recent']);
    });

    it('sends first what has waited the longest', async function () {
      const seenTwice = (token, age) => ({ ...row(token, age), count: 2 });
      await database.tokens.bulkPut([
        seenTwice('a', 2 * HOUR),
        seenTwice('b', 3 * DAY),
        seenTwice('c', DAY),
      ]);
      await pipeline.clean();
      expect(pipeline.batch).to.deep.equal(['b', 'c', 'a']);
    });
  });

  describe('#loadBatchIntoCache', function () {
    it('merges the stored rows of the batch, and no other', async function () {
      await database.tokens.bulkPut([row('a', DAY), row('b', DAY)]);
      await pipeline.loadBatchIntoCache(['a', 'a', 'never stored']);
      expect([...pipeline.cache.keys()]).to.deep.equal(['a']);
      expect(pipeline.cache.get('a')).to.deep.include({
        sites: ['site'],
        trackers: ['tracker'],
        count: 1,
      });
    });
  });

  describe('#extractKeyTokens', function () {
    const WINDOW = 10 * 1000;
    const TODAY = '20260110';
    const KNOWN_TRACKER = 'tracker.example';
    let telemetry;
    let sentTokens;

    function see(value, { on, by = 'cdn.example' }) {
      telemetry.extractKeyTokens({
        isPrivate: false,
        tabUrlParts: parse(`https://${on}/`),
        urlParts: parse(`https://${by}/pixel?id=${value}`),
      });
    }

    function report(value, counts) {
      return { ts: TODAY, token: md5(value), ...counts };
    }

    beforeEach(async function () {
      sentTokens = [];
      telemetry = new TokenTelemetry(
        ({ action, payload }) => {
          if (action === 'wtm.attrack.tokensv2') {
            sentTokens.push(...payload);
          }
        },
        {
          isTrackerDomain: (domain) => domain === truncatedHash(KNOWN_TRACKER),
          isSafeKey: () => false,
          isSafeToken: () => false,
        },
        database,
        () => true,
        { ...OPTIONS, TOKEN_BUFFER_TIME: WINDOW },
        { getTimeAsYYYYMMDD: () => TODAY },
      );
      await telemetry.init();
    });

    afterEach(function () {
      telemetry.unload();
    });

    it('counts sites and trackers for each value on its own', async function () {
      see('first', { on: 'site-a.example', by: 'tracker-a.example' });
      see('second', { on: 'site-b.example', by: 'tracker-b.example' });
      await clock.tickAsync(2 * HOUR);

      expect(sentTokens).to.deep.equal([]);
      expect(telemetry.tokens.cache.get(md5('first'))).to.deep.include({
        sites: [truncatedHash('site-a.example')],
        trackers: [truncatedHash('tracker-a.example')],
        count: 1,
      });
      expect(telemetry.tokens.cache.get(md5('second'))).to.deep.include({
        sites: [truncatedHash('site-b.example')],
        trackers: [truncatedHash('tracker-b.example')],
        count: 1,
      });
    });

    it('sends a value seen on two sites, without what was seen of others', async function () {
      see('shared', { on: 'site-a.example', by: 'tracker-a.example' });
      see('other', { on: 'site-c.example', by: 'tracker-c.example' });
      see('shared', { on: 'site-b.example', by: 'tracker-a.example' });
      await clock.tickAsync(WINDOW + OPTIONS.TOKEN_BATCH_INTERVAL);

      expect(sentTokens).to.deep.equal([
        report('shared', { safe: true, sites: 2, trackers: 1 }),
      ]);
    });

    it('keeps the safety of each value apart', async function () {
      for (const site of ['site-a.example', 'site-b.example']) {
        see('harmless', { on: site });
        see('identifier', { on: site, by: KNOWN_TRACKER });
      }
      await clock.tickAsync(WINDOW + OPTIONS.TOKEN_BATCH_INTERVAL);

      expect(sentTokens).to.deep.equal([
        report('harmless', { safe: true, sites: 2, trackers: 1 }),
        report('identifier', { safe: false, sites: 2, trackers: 1 }),
      ]);
    });

    it('takes a value for unsafe once a known tracker got it', async function () {
      see('identifier', { on: 'site-a.example' });
      see('identifier', { on: 'site-b.example', by: KNOWN_TRACKER });
      await clock.tickAsync(WINDOW + OPTIONS.TOKEN_BATCH_INTERVAL);

      expect(sentTokens).to.deep.equal([
        report('identifier', { safe: false, sites: 2, trackers: 2 }),
      ]);
    });

    it('sends once a value seen again before it was sent', async function () {
      see('shared', { on: 'site-a.example' });
      see('shared', { on: 'site-b.example' });
      await clock.tickAsync(WINDOW);
      see('shared', { on: 'site-b.example' });
      await clock.tickAsync(WINDOW + OPTIONS.TOKEN_BATCH_INTERVAL);

      expect(sentTokens).to.deep.equal([
        report('shared', { safe: true, sites: 2, trackers: 1 }),
      ]);
    });

    it('counts a value once per window', async function () {
      see('repeated', { on: 'site-a.example' });
      see('repeated', { on: 'site-a.example' });
      await clock.tickAsync(2 * HOUR);

      expect(sentTokens).to.deep.equal([]);
    });

    it('sends a value seen twice on one site once it is an hour old', async function () {
      see('repeated', { on: 'site-a.example' });
      await clock.tickAsync(WINDOW);
      see('repeated', { on: 'site-a.example' });
      await clock.tickAsync(HOUR - WINDOW);
      expect(sentTokens).to.deep.equal([]);

      await clock.tickAsync(2 * OPTIONS.CLEAN_INTERVAL);
      expect(sentTokens).to.deep.equal([
        report('repeated', { safe: true, sites: 1, trackers: 1 }),
      ]);
    });
  });
});
