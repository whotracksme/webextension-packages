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
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BROWSERS, launchBrowser, stageExtension } from './browser.mjs';
import { isForBrowser } from './verify.mjs';

// Runs the scenarios that need no internet, each in a browser of its own
// with a fresh profile. Nothing is set up by hand, unlike with launch.mjs:
// local sites do not care whether a browser is automated.

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    browser: { type: 'string', default: 'chrome' },
    executable: { type: 'string' },
    headed: { type: 'boolean', default: false },
  },
});

if (!BROWSERS.includes(values.browser)) {
  console.error(
    `unknown browser "${values.browser}". Known: ${BROWSERS.join(', ')}`,
  );
  process.exit(2);
}

const HUB = 'http://127.0.0.1:7878';
const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(e2eDir, 'out', values.browser);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function hub(route, options) {
  return (await fetch(`${HUB}${route}`, options)).json();
}

async function extensionState() {
  const { result } = await hub('/cmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'state' }),
  });
  return result;
}

async function waitFor(what, check, timeoutInMs = 30000) {
  const startedAt = Date.now();
  for (;;) {
    if (await check().catch(() => false)) {
      return;
    }
    if (Date.now() - startedAt > timeoutInMs) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(100);
  }
}

// The ones that are for this browser: no need to start it for the others
function offlineScenarios() {
  const dir = path.join(e2eDir, 'scenarios');
  const family = values.browser === 'chrome' ? 'chromium' : values.browser;
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .filter((file) => {
      const scenario = JSON.parse(fs.readFileSync(path.join(dir, file)));
      return scenario.offline && isForBrowser(family, scenario);
    })
    .map((file) => file.replace(/\.json$/, ''));
}

function exited(child) {
  return new Promise((resolve) => child.on('exit', resolve));
}

const scenarios = positionals.length > 0 ? positionals : offlineScenarios();
const extensionDir = stageExtension(values.browser);

const hubProcess = spawn(
  process.execPath,
  [path.join(e2eDir, 'hub.mjs'), '--offline', '--quiet', '--out-dir', outDir],
  { stdio: 'inherit' },
);
const hubExited = exited(hubProcess);

const failed = [];
try {
  // A hub that was already running would answer in place of this one, and
  // let the extension use the internet.
  await Promise.race([
    waitFor('the hub', async () => (await hub('/settings')).offline),
    hubExited.then(() => {
      throw new Error(
        'the hub did not start — is another one running on port 7878?',
      );
    }),
  ]);

  for (const scenario of scenarios) {
    const browser = await launchBrowser({
      browser: values.browser,
      extensionDir,
      executablePath: values.executable,
      headless: !values.headed,
    });
    try {
      console.error(`\n${await browser.version()}`);
      await waitFor(
        'the extension to connect to the hub',
        async () => (await hub('/health')).extensionConnected,
      );
      await waitFor('the reporters to start', async () => {
        const { isActive, requestReporterReady } = await extensionState();
        return isActive && requestReporterReady;
      });
      if (!(await extensionState()).offline) {
        throw new Error(
          'the extension does not get its resources from the hub',
        );
      }
      const run = spawn(
        process.execPath,
        [path.join(e2eDir, 'run.mjs'), scenario, '--hub', HUB],
        { stdio: 'inherit' },
      );
      if ((await exited(run)) !== 0) {
        failed.push(scenario);
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  hubProcess.kill();
  await hubExited;
  fs.rmSync(extensionDir, { recursive: true, force: true });
}

console.error(
  `\n${values.browser}: ${scenarios.length - failed.length} of ${scenarios.length} scenario(s) passed`,
);
if (failed.length > 0) {
  console.error(`failed: ${failed.join(', ')}`);
  console.error(`captures: ${outDir}`);
  process.exit(1);
}
