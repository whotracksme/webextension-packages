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

import BloomFilter from '../../../src/request/utils/bloom-filter-packed.js';

describe('core/bloom-filter-packed', function () {
  describe('BloomFilterPacked', function () {
    it('should pass simple testSingle tests', function () {
      const buffer = new ArrayBuffer(5 + 101 * 4);
      const view = new DataView(buffer);
      view.setUint32(0, 101, false);
      view.setUint8(4, 7, false);
      const uut = new BloomFilter(view.buffer);

      chai.expect(uut.testSingle('x')).to.be.false;
      chai.expect(uut.testSingle('y')).to.be.false;

      uut.addSingle('x');
      chai.expect(uut.testSingle('x')).to.be.true;
      chai.expect(uut.testSingle('y')).to.be.false;

      uut.addSingle('y');
      chai.expect(uut.testSingle('x')).to.be.true;
      chai.expect(uut.testSingle('y')).to.be.true;
    });

    describe('#update', function () {
      function createFilter(n, k) {
        const buffer = new ArrayBuffer(5 + n * 4);
        const view = new DataView(buffer);
        view.setUint32(0, n, false);
        view.setUint8(4, k, false);
        return new BloomFilter(buffer);
      }

      it('adds what a diff of the same shape contains', function () {
        const uut = createFilter(101, 7);
        const diff = createFilter(101, 7);
        diff.addSingle('x');

        uut.update(diff.data.buffer);
        chai.expect(uut.testSingle('x')).to.be.true;
      });

      [
        [202, 7],
        [50, 7],
        [101, 3],
      ].forEach(([n, k]) => {
        it(`refuses a diff of ${n} buckets and ${k} hashes, and stays as it was`, function () {
          const uut = createFilter(101, 7);
          const diff = createFilter(n, k);
          diff.addSingle('x');

          chai
            .expect(() => uut.update(diff.data.buffer))
            .to.throw('Bloom filter can only be updated');
          chai.expect(uut.testSingle('x')).to.be.false;
        });
      });
    });
  });
});
