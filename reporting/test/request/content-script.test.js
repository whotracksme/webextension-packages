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

import { parseHTML } from 'linkedom';
import { expect } from 'chai';

import { recordMouseDown } from '../../src/request/content-script.js';

describe('request/content-script', function () {
  const LINK = '<a href="https://third-party.test/">link</a>';

  // what a click on the element with the id "target" records
  function click(html) {
    const { window, document } = parseHTML(`<body>${html}</body>`);
    globalThis.window = window;
    return recordMouseDown({ target: document.querySelector('#target') });
  }

  afterEach(function () {
    delete globalThis.window;
  });

  it('takes the context from up to two levels above the click', function () {
    const { context } = click(
      `<div>${LINK}<p><b id="target">text</b></p></div>`,
    );
    expect(context).to.include('https://third-party.test/');
  });

  it('does not look for the context any further up', function () {
    const { context } = click(
      `<div>${LINK}<p><i><b id="target">text</b></i></p></div>`,
    );
    expect(context).to.be.undefined;
  });
});
