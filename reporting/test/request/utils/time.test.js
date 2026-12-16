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

import sinon from 'sinon';
import { expect } from 'chai';

import { getCurrentDay } from '../../../src/request/utils/time.js';

describe('request/utils/time', function () {
  let clock;

  afterEach(function () {
    clock.restore();
  });

  it('#getCurrentDay follows the day past midnight', function () {
    clock = sinon.useFakeTimers({ now: new Date(2026, 0, 10, 23, 30) });
    expect(getCurrentDay()).to.equal('20260110');

    clock.tick(45 * 60 * 1000);
    expect(getCurrentDay()).to.equal('20260111');
  });
});
