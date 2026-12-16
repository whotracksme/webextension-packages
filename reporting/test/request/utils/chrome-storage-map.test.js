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

import * as chai from 'chai';
import sinon from 'sinon';
import FakeSessionApi from '../../helpers/fake-session-storage.js';

import ChromeStorageMap from '../../../src/request/utils/chrome-storage-map.js';

describe('utils/chrome-storage-map', function () {
  it('set / get', function () {
    const map = new ChromeStorageMap({
      sessionApi: new FakeSessionApi(),
      storageKey: 'test',
    });
    const key = 1;
    const value = 2;
    map.set(key, value);
    chai.expect(map.get(key)).to.equal(value);
  });

  it('has is false for an entry that has expired', function () {
    const map = new ChromeStorageMap({
      sessionApi: new FakeSessionApi(),
      storageKey: 'test',
      ttlInMs: 0,
    });
    map.set('key', 'value');
    chai.expect(map.has('key')).to.equal(false);
  });

  context('when full', function () {
    let clock;

    beforeEach(function () {
      clock = sinon.useFakeTimers(new Date('2026-01-01'));
    });

    afterEach(function () {
      clock.restore();
    });

    it('makes room by dropping only the entries that have expired', function () {
      const map = new ChromeStorageMap({
        sessionApi: new FakeSessionApi(),
        storageKey: 'test',
        ttlInMs: 1000,
        maxEntries: 3,
      });
      map.set('old-1', 1);
      map.set('old-2', 2);
      clock.tick(600);
      map.set('recent', 3);
      clock.tick(600);

      map.set('new', 4);

      chai.expect([...map.keys()]).to.eql(['recent', 'new']);
      chai.expect(map.get('recent')).to.equal(3);
    });

    it('starts over if no entry has expired', function () {
      const map = new ChromeStorageMap({
        sessionApi: new FakeSessionApi(),
        storageKey: 'test',
        ttlInMs: 1000,
        maxEntries: 2,
      });
      map.set('a', 1);
      map.set('b', 2);

      map.set('c', 3);

      chai.expect([...map.keys()]).to.eql(['c']);
    });
  });
});
