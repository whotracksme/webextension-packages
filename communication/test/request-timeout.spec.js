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

import ProxiedHttp from '../src/proxied-http.js';
import ServerPublicKeyAccessor from '../src/server-public-key-accessor.js';
import InMemoryDatabase from './helpers/in-memory-database.js';

// A server that accepts the request, but never answers.
// Like the real "fetch", it stops only if the signal aborts.
function fetchThatNeverAnswers(url, { signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason));
  });
}

describe('when the server does not answer', function () {
  let timeoutStub;

  beforeEach(function () {
    sinon.stub(window, 'fetch').callsFake(fetchThatNeverAnswers);

    // do not wait for the real time limit in tests
    const shortTimeout = AbortSignal.timeout.bind(AbortSignal, 10);
    timeoutStub = sinon.stub(AbortSignal, 'timeout').callsFake(shortTimeout);
  });

  afterEach(function () {
    sinon.restore();
  });

  function expectSaneTimeLimit() {
    expect(timeoutStub.calledOnce).to.be.true;
    expect(timeoutStub.firstCall.args[0]).to.be.within(1000, 30 * 1000);
  }

  it('#ProxiedHttp should give up with a recoverable error', async function () {
    const { publicKey } = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey'],
    );
    const uut = new ProxiedHttp(
      { COLLECTOR_PROXY_URL: 'https://collector.test' },
      { getKey: async () => ({ date: '20200102', publicKey }) },
    );

    const error = await uut.send({ body: '{}' }).catch((e) => e);
    expect(error.isRecoverableError, `${error}`).to.be.true;
    expectSaneTimeLimit();
  });

  it('#ServerPublicKeyAccessor should give up with a recoverable error', async function () {
    const uut = new ServerPublicKeyAccessor({
      config: { COLLECTOR_DIRECT_URL: 'https://collector.test' },
      database: new InMemoryDatabase(),
    });

    const error = await uut.getKey('20200102').catch((e) => e);
    expect(error.isRecoverableError, `${error}`).to.be.true;
    expectSaneTimeLimit();
  });
});
