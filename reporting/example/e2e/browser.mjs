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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const exampleDir = path.dirname(e2eDir);

export const BROWSERS = ['chrome', 'firefox'];

const MANIFESTS = { chrome: 'chromium.json', firefox: 'firefox.json' };
const EXTENSION_FILES = [
  'index.bundle.js',
  'content.bundle.js',
  'offscreen',
  'background-frame',
  'inspector',
];

const FIREFOX_CANDIDATES = {
  darwin: ['/Applications/Firefox.app/Contents/MacOS/firefox'],
  linux: ['/usr/bin/firefox', '/usr/bin/firefox-esr'],
  win32: [
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
    'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
  ],
};

function findFirefox() {
  const candidates = FIREFOX_CANDIDATES[os.platform()] || [];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      'could not locate Firefox — pass --executable=/path/to/firefox',
    );
  }
  return found;
}

// A copy with the manifest of the browser, for the caller to remove:
// example/manifest.json belongs to whatever is loaded by hand.
export function stageExtension(browser) {
  for (const bundle of ['index.bundle.js', 'content.bundle.js']) {
    if (!fs.existsSync(path.join(exampleDir, bundle))) {
      throw new Error(
        `missing example/${bundle} — run \`npm --workspace=reporting run build\` first`,
      );
    }
  }
  const targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wtm-e2e-'));
  for (const file of EXTENSION_FILES) {
    fs.cpSync(path.join(exampleDir, file), path.join(targetDir, file), {
      recursive: true,
    });
  }
  fs.copyFileSync(
    path.join(exampleDir, 'manifests', MANIFESTS[browser]),
    path.join(targetDir, 'manifest.json'),
  );
  return targetDir;
}

// A fresh profile on every launch, gone when the browser is closed.
export async function launchBrowser({
  browser,
  extensionDir,
  executablePath,
  headless = true,
}) {
  if (browser === 'firefox') {
    const firefox = await puppeteer.launch({
      browser: 'firefox',
      executablePath: executablePath || findFirefox(),
      headless,
    });
    await firefox.installExtension(extensionDir);
    return firefox;
  }
  if (browser === 'chrome') {
    return puppeteer.launch({
      browser: 'chrome',
      ...(executablePath ? { executablePath } : { channel: 'chrome' }),
      headless,
      // extensions can only be installed over a pipe
      pipe: true,
      enableExtensions: [extensionDir],
    });
  }
  throw new Error(
    `unknown browser "${browser}". Known: ${BROWSERS.join(', ')}`,
  );
}
