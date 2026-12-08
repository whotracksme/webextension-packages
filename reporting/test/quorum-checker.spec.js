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

import { expect } from 'chai';
import sinon from 'sinon';

import QuorumChecker from '../src/quorum-checker.js';
import { BloomFilter } from '../src/bloom-filters.js';
import InMemoryDatabase from './helpers/in-memory-database.js';

describe('#QuorumChecker', function () {
  let uut;
  let fetchStub;
  let sentIncrements;
  let quorumServerStatus;

  beforeEach(function () {
    // quorum config endpoint
    fetchStub = sinon.stub(globalThis, 'fetch').callsFake(async () => ({
      ok: true,
      json: async () => ({ oc: 42 }),
    }));

    sentIncrements = [];
    quorumServerStatus = 200;
    const communication = {
      async sendInstant({ path, payload }) {
        if (quorumServerStatus !== 200) {
          return { ok: false, status: quorumServerStatus };
        }
        if (path === 'incrquorum') {
          sentIncrements.push(payload);
        }
        return { ok: true, json: async () => ({ result: false }) };
      },
    };

    let persistedConfig;
    const storage = {
      async get() {
        return persistedConfig;
      },
      async set(_, value) {
        persistedConfig = value;
      },
    };

    uut = new QuorumChecker({
      config: { SAFE_QUORUM_CONFIG_ENDPOINT: 'https://quorum.test/config' },
      storage,
      storageKey: 'quorum_check',
      bloomFilter: new BloomFilter({
        database: new InMemoryDatabase(),
        name: 'test',
        partitions: [1009, 1013, 1019],
      }),
      communication,
    });
  });

  afterEach(function () {
    sinon.restore();
  });

  describe('#sendQuorumIncrement', function () {
    it('should vote only once for the same text', async function () {
      const text = 'https://example.test/foo';
      await uut.sendQuorumIncrement({ text });
      await uut.sendQuorumIncrement({ text });
      await uut.sendQuorumIncrement({ text });

      expect(sentIncrements).to.have.lengthOf(1);
    });

    it('should vote for each text', async function () {
      await uut.sendQuorumIncrement({ text: 'https://example.test/foo' });
      await uut.sendQuorumIncrement({ text: 'https://example.test/bar' });

      expect(sentIncrements).to.have.lengthOf(2);
    });
  });

  // The job scheduler retries a job only after a "recoverable" error.
  // All other errors drop the job (and with it the message).
  describe('when a request fails', function () {
    const text = 'https://example.test/foo';

    async function expectError(pendingCall) {
      return pendingCall.then(
        () => expect.fail('should have failed'),
        (e) => e,
      );
    }

    async function expectRetry(pendingCall) {
      const error = await expectError(pendingCall);
      expect(error.isRecoverableError, `${error}`).to.be.true;
    }

    async function expectNoRetry(pendingCall) {
      const error = await expectError(pendingCall);
      expect(error.isRecoverableError, `${error}`).to.not.be.true;
    }

    describe('config server', function () {
      it('should ask for a retry if it is unreachable', async function () {
        fetchStub.rejects(new TypeError('Failed to fetch'));
        await expectRetry(uut.sendQuorumIncrement({ text }));
      });

      it('should ask for a retry if it never answers', async function () {
        // Like the real "fetch", it stops only if the signal aborts.
        fetchStub.callsFake(
          (url, { signal } = {}) =>
            new Promise((resolve, reject) => {
              signal?.addEventListener('abort', () => reject(signal.reason));
            }),
        );

        // do not wait for the real time limit in tests
        const shortTimeout = AbortSignal.timeout.bind(AbortSignal, 10);
        const timeoutStub = sinon
          .stub(AbortSignal, 'timeout')
          .callsFake(shortTimeout);

        await expectRetry(uut.sendQuorumIncrement({ text }));
        expect(timeoutStub.calledOnce).to.be.true;
        expect(timeoutStub.firstCall.args[0]).to.be.within(1000, 30 * 1000);
      });

      it('should ask for a retry if it has problems (5xx, 429)', async function () {
        for (const status of [500, 503, 429]) {
          fetchStub.resolves({ ok: false, status });
          await expectRetry(uut.sendQuorumIncrement({ text }));
        }
      });

      it('should ask for a retry if its answer breaks off', async function () {
        fetchStub.resolves({
          ok: true,
          json: () => Promise.reject(new TypeError('network error')),
        });
        await expectRetry(uut.sendQuorumIncrement({ text }));
      });

      it('should ask for a retry if its answer is not JSON', async function () {
        fetchStub.resolves({
          ok: true,
          json: async () => JSON.parse('<html>'),
        });
        await expectRetry(uut.sendQuorumIncrement({ text }));
      });

      it('should not ask for a retry if it rejects the request (4xx)', async function () {
        fetchStub.resolves({ ok: false, status: 404 });
        await expectNoRetry(uut.sendQuorumIncrement({ text }));
      });

      it('should not ask for a retry if the config is broken', async function () {
        for (const config of [{}, { oc: 256 }, null]) {
          fetchStub.resolves({ ok: true, json: async () => config });
          await expectNoRetry(uut.sendQuorumIncrement({ text }));
        }
      });
    });

    describe('quorum server', function () {
      it('should ask for a retry if it has problems (5xx, 429)', async function () {
        for (const status of [500, 503, 429]) {
          quorumServerStatus = status;
          await expectRetry(uut.sendQuorumIncrement({ text }));
          await expectRetry(uut.checkQuorumConsent({ text }));
        }
      });

      it('should not ask for a retry if it rejects the request (4xx)', async function () {
        quorumServerStatus = 400;
        await expectNoRetry(uut.sendQuorumIncrement({ text }));
        await expectNoRetry(uut.checkQuorumConsent({ text }));
      });
    });

    it('should vote after the servers are back', async function () {
      fetchStub.rejects(new TypeError('Failed to fetch'));
      await expectRetry(uut.sendQuorumIncrement({ text }));
      fetchStub.resolves({ ok: true, json: async () => ({ oc: 42 }) });

      await uut.sendQuorumIncrement({ text });
      expect(sentIncrements).to.have.lengthOf(1);
    });
  });
});
