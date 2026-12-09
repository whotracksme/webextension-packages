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

import Reporting from '../src/reporting.js';

import InMemoryDatabase from './helpers/in-memory-database.js';

function waitForPromisesToFinish() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('#Reporting', function () {
  let uut;

  for (const withPauseState of [true, false]) {
    describe(
      withPauseState
        ? '"pauseState" config present'
        : '"pauseState" config absent',

      function () {
        beforeEach(async function () {
          const config = {
            ALLOWED_COUNTRY_CODES: ['us', 'de'],
            PATTERNS_URL: 'https://some-patterns-endpoint.test',
            CONFIG_URL: 'https://some-config-endpoint.test',
          };
          const storage = {
            get: async () => undefined, // assume nothing was stored yet
          };
          const communication = {
            async send() {},
            trustedClock: {},
          };
          const connectDatabase = (/*prefix*/) => new InMemoryDatabase();
          sinon.stub(window, 'fetch').callsFake(async (url) => ({
            ok: false,
            statusText: `Stub server has been configured to fail (this is expected): request to ${url}`,
          }));

          // optional components
          let pauseState;
          if (withPauseState) {
            pauseState = {
              getFilteringMode: () => 'default',
              isHostnamePaused: (/*hostname*/) => false,
              connectHostnamePausingEvents: (/*notify*/) => {},
            };
          }
          uut = new Reporting({
            config,
            storage,
            communication,
            connectDatabase,
            pauseState,
          });
        });

        afterEach(function () {
          try {
            uut.unload();
            uut = null;
          } finally {
            window.fetch.restore();
          }
        });

        // Typical case: the navigation that wakes up the service worker.
        // The page event is then replayed before "init" has finished.
        describe('when a search page is opened while "init" is still running', function () {
          const url = 'https://www.google.com/search?q=some+query';
          let finishInit;
          let registerJob;

          beforeEach(function () {
            // "init" has to wait (e.g. for an update of the patterns)
            sinon.stub(uut.patternsUpdater, 'init').returns(
              new Promise((resolve) => {
                finishInit = resolve;
              }),
            );
            sinon.stub(uut.patternsUpdater, 'update').resolves();
            sinon.stub(uut.aliveCheck, 'ping');
            sinon.stub(uut.urlAnalyzer, 'parseSearchLinks').returns({
              isSupported: true,
              category: 'search-go',
              query: 'some query',
              doublefetchRequest: { url },
            });
            registerJob = sinon
              .stub(uut.jobScheduler, 'registerJob')
              .resolves();
          });

          it('should not lose the search', async () => {
            const pendingInit = uut.init();
            uut._onPageEvent({ type: 'safe-page-navigation', url });
            finishInit();
            await pendingInit;
            await waitForPromisesToFinish();

            expect(registerJob.callCount).to.eql(1);
            expect(registerJob.firstCall.args[0]).to.include({
              type: 'doublefetch-query',
            });
          });

          it('should ignore the search if the module is unloaded again', async () => {
            const pendingInit = uut.init();
            uut._onPageEvent({ type: 'safe-page-navigation', url });
            uut.unload();
            finishInit();
            await pendingInit;
            await waitForPromisesToFinish();

            expect(registerJob.callCount).to.eql(0);
          });

          it('should ignore the search if the module was never started', async () => {
            uut._onPageEvent({ type: 'safe-page-navigation', url });
            await waitForPromisesToFinish();

            expect(registerJob.callCount).to.eql(0);
          });

          describe('alive check', function () {
            it('should ping exactly once if the module stays active', async () => {
              const pendingInit = uut.init();
              uut._onPageEvent({ type: 'safe-page-navigation', url });
              finishInit();
              await pendingInit;
              await waitForPromisesToFinish();

              expect(uut.aliveCheck.ping.callCount).to.eql(1);
            });

            // Documents the current behavior without requiring it. The visit
            // came before the opt-out, so counting it is fine (today: 1). But
            // the opt-out came before the message is sent, so not counting it
            // (0) would be fine as well. Both are accepted on purpose.
            it('may ping (or not) if the module is unloaded after the visit', async () => {
              const pendingInit = uut.init();
              uut._onPageEvent({ type: 'safe-page-navigation', url });
              uut.unload();
              finishInit();
              await pendingInit;
              await waitForPromisesToFinish();

              expect(uut.aliveCheck.ping.callCount).to.be.oneOf([0, 1]);
            });

            it('should not ping if the module is unloaded before the visit', async () => {
              const pendingInit = uut.init();
              uut.unload();
              uut._onPageEvent({ type: 'safe-page-navigation', url });
              finishInit();
              await pendingInit;
              await waitForPromisesToFinish();

              expect(uut.aliveCheck.ping.callCount).to.eql(0);
            });
          });
        });

        describe('should load and unload correctly', function () {
          it('happy path', async () => {
            expect(uut.isActive).to.be.false;
            await uut.init();
            expect(uut.isActive).to.be.true;
            uut.unload();
            expect(uut.isActive).to.be.false;
          });

          it('multiple inits should be OK', async () => {
            await Promise.all([uut.init(), uut.init(), uut.init()]);
            expect(uut.isActive).to.be.true;
          });

          it('multiple unloads should be OK', async () => {
            uut.unload();
            uut.unload();
            uut.unload();
            expect(uut.isActive).to.be.false;
          });

          it('multiple mixed init/unloads should be OK', async () => {
            const pending = [];
            pending.push(uut.init());
            pending.push(uut.init());
            pending.push(uut.init());

            uut.unload();
            expect(uut.isActive).to.be.false;

            pending.push(uut.init());
            uut.unload();
            expect(uut.isActive).to.be.false;

            uut.unload();
            expect(uut.isActive).to.be.false;

            await Promise.all(pending);
            uut.unload();
            expect(uut.isActive).to.be.false;

            await uut.init();
            expect(uut.isActive).to.be.true;

            uut.unload();
            expect(uut.isActive).to.be.false;
          });

          describe('should make ensure that "unload" at the end always wins', () => {
            it('when calling init once', async () => {
              const pending = uut.init();
              uut.unload();
              expect(uut.isActive).to.be.false;

              await pending;
              await waitForPromisesToFinish();
              expect(uut.isActive).to.be.false;
            });

            it('when calling init multiple times', async () => {
              const pending = [];
              pending.push(uut.init());
              pending.push(uut.init());
              pending.push(uut.init());
              uut.unload();
              expect(uut.isActive).to.be.false;

              await Promise.all(pending);
              await waitForPromisesToFinish();
              expect(uut.isActive).to.be.false;

              // and addition unload operations should not change anything
              uut.unload();
              expect(uut.isActive).to.be.false;
              uut.unload();
              uut.unload();
              expect(uut.isActive).to.be.false;
            });

            it('when calling unload multiple times', async () => {
              const pending = [];
              pending.push(uut.init());
              pending.push(uut.init());
              pending.push(uut.init());
              uut.unload();
              expect(uut.isActive).to.be.false;
              uut.unload();
              expect(uut.isActive).to.be.false;

              await Promise.all(pending);
              await waitForPromisesToFinish();
              expect(uut.isActive).to.be.false;

              // and addition unload operations should not change anything
              uut.unload();
              expect(uut.isActive).to.be.false;
              uut.unload();
              uut.unload();
              expect(uut.isActive).to.be.false;
            });
          });

          describe('should make ensure that "init" at the end always wins', () => {
            it('in a simple example', async () => {
              const pending = [];
              pending.push(uut.init());
              uut.unload();
              expect(uut.isActive).to.be.false;
              pending.push(uut.init());

              await Promise.all([pending]);
              await waitForPromisesToFinish();
              expect(uut.isActive).to.be.true;
            });

            it('in a complex example', async () => {
              const pending = [];
              pending.push(uut.init());
              uut.unload();
              expect(uut.isActive).to.be.false;
              pending.push(uut.init());
              pending.push(uut.init());
              uut.unload();
              expect(uut.isActive).to.be.false;
              pending.push(uut.init());
              pending.push(uut.init());
              uut.unload();
              expect(uut.isActive).to.be.false;
              uut.unload();
              expect(uut.isActive).to.be.false;
              pending.push(uut.init());

              await Promise.all([pending]);
              await waitForPromisesToFinish();
              expect(uut.isActive).to.be.true;

              await uut.init();
              expect(uut.isActive).to.be.true;

              await uut.init();
              expect(uut.isActive).to.be.true;
            });
          });
        });
      },
    );
  }
});
