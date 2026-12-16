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

import fs from 'node:fs';
import path from 'node:path';
import { brotliDecompressSync } from 'zlib';

async function download(release, scenario, browser) {
  const scenartioFileName = `events_${scenario}_${browser}.log`;

  const scenariosPath = path.join(
    import.meta.dirname,
    '..',
    '..',
    'scenarios',
    release,
  );
  if (!fs.existsSync(scenariosPath)) {
    fs.mkdirSync(scenariosPath, { recursive: true });
  }

  const scenarioPath = path.join(scenariosPath, scenartioFileName);
  if (fs.existsSync(scenarioPath)) {
    return scenarioPath;
  }
  const downloadUrl = `https://github.com/ghostery/webextension-event-recorder/releases/download/${release}/${scenartioFileName}.br`;
  const response = await fetch(downloadUrl);

  if (!response.ok) {
    throw new Error(
      `Cound not download scenario "${scenartioFileName}" from "${downloadUrl}: ${response.status} - ${response.statusText}`,
    );
  }
  const compressedBuffer = await response.arrayBuffer();
  const decompressedBuffer = brotliDecompressSync(
    new Uint8Array(compressedBuffer),
  );

  fs.writeFileSync(scenarioPath, decompressedBuffer);
  return scenarioPath;
}

function getSnapshotScenarioPath(name) {
  return path.join(import.meta.dirname, '..', '..', 'snapshots', name);
}

export function recordSnapshot(name, messages) {
  const snapshotPath = path.join(
    getSnapshotScenarioPath(name),
    'snapshot.json',
  );
  function sortObjectKeys(obj) {
    if (Array.isArray(obj)) {
      return obj.map(sortObjectKeys);
    } else if (obj !== null && typeof obj === 'object') {
      const sortedObj = {};
      const keys = Object.keys(obj).sort(); // Sort keys alphabetically
      for (const key of keys) {
        sortedObj[key] = sortObjectKeys(obj[key]); // Recursively sort nested objects
      }
      return sortedObj;
    } else {
      return obj; // Return the value if obj is not an object or array
    }
  }
  const sortedMessages = sortObjectKeys(messages);
  fs.writeFileSync(
    snapshotPath,
    JSON.stringify(sortedMessages, null, 2) + '\n',
  );
}

export function readSnapshot(name) {
  const snapshotPath = path.join(
    getSnapshotScenarioPath(name),
    'snapshot.json',
  );
  return JSON.parse(fs.readFileSync(snapshotPath, { encoding: 'utf-8' }));
}

export function playSnapshotScenario(chrome, name, options = {}) {
  const scenarioPath = path.join(
    getSnapshotScenarioPath(name),
    'events.log.br',
  );
  const events = loadScenario(scenarioPath);
  return playEvents(chrome, events, options);
}

function loadScenario(scenarioPath) {
  let body;
  if (scenarioPath.endsWith('.br')) {
    body = brotliDecompressSync(fs.readFileSync(scenarioPath)).toString('utf8');
  } else {
    body = fs.readFileSync(scenarioPath, { encoding: 'utf-8' });
  }
  return body.split('\n').filter(Boolean).map(JSON.parse);
}

function rewriteIp(event) {
  // prerecorded scenarios have local IPs, which will be ignored by the request monitor
  if (event.ip) {
    event.ip = '198.51.100.1';
  }
  return event;
}

function playEvents(chrome, events, options = {}) {
  const seenTabIds = new Set();
  for (const event of events) {
    try {
      const args = event.args.map(rewriteIp).map((a) => {
        if (typeof a !== 'object') {
          return a;
        }
        const event = { ...a };
        if (options.rewriteUrls) {
          for (const key of Object.keys(options.rewriteUrls)) {
            for (const prop of [
              'url',
              'originUrl',
              'initiator',
              'redirectUrl',
              'favIconUrl',
            ]) {
              if (event[prop]) {
                event[prop] = event[prop].replace(
                  key,
                  options.rewriteUrls[key],
                );
              }
            }
          }
        }
        // Replaying with a documentIdPrefix lets the test simulate a
        // fresh browsing session: identical events, but documentIds
        // the reporter has never seen, so documentId-keyed dedupe
        // doesn't suppress the replay.
        if (options.documentIdPrefix) {
          for (const prop of ['documentId', 'parentDocumentId']) {
            if (event[prop]) {
              event[prop] = options.documentIdPrefix + event[prop];
            }
          }
        }
        return event;
      });
      if (events.api === 'tabs' && event.event === 'onCreated') {
        seenTabIds.add(args[0].id);
      } else {
        if (Object.prototype.hasOwnProperty.call(args[0], 'tabId')) {
          seenTabIds.add(args[0].tabId);
        }

        if (
          Object.prototype.hasOwnProperty.call(args[0], 'successorTabId') &&
          args[0].successorTabId !== -1
        ) {
          seenTabIds.add(args[0].successorTabId);
        }
      }

      chrome[event.api][event.event].dispatch(...args);
    } catch (e) {
      console.error(`Could not dispatch event`, event, e);
    }
  }

  return { seenTabIds };
}

export function downloadScenarios({ scenarioRelease, scenarioNames, browser }) {
  return Promise.all(
    scenarioNames.map((name) => download(scenarioRelease, name, browser)),
  );
}

export async function playScenario(
  chrome,
  { scenarioRelease, scenarioName, browser = 'chrome' },
) {
  if (!scenarioRelease) {
    throw new Error('specify scenario release');
  }

  const scenarioPath = await download(scenarioRelease, scenarioName, browser);
  const events = loadScenario(scenarioPath);

  return playEvents(chrome, events);
}
