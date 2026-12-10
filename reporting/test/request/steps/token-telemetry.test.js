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
import TokenPipeline from '../../../src/request/steps/token-telemetry/token-pipeline.js';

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
});
