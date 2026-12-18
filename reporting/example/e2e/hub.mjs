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
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { WebSocketServer } from 'ws';
import { serveCheckSite } from './check-site.mjs';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '7878' },
    'out-dir': { type: 'string' },
    quiet: { type: 'boolean', default: false },
    offline: { type: 'boolean', default: false },
  },
});

const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const outDir = values['out-dir'] || path.join(e2eDir, 'out');
const port = Number(values.port);

// Only the loopback authority is a valid Host. A DNS-rebinding page reaches the
// hub under its own hostname (Host: evil.com), so this rejects it, while the CLI
// and extension (which target 127.0.0.1/localhost) pass.
const ALLOWED_HOSTS = new Set([
  `127.0.0.1:${port}`,
  `localhost:${port}`,
  `[::1]:${port}`,
]);

// Browsers resolve every name under .localhost to the loopback address, and
// each one counts as a site of its own. Scenarios use them to play sites and
// trackers; they only get the fixtures, never the control routes.
const FIXTURE_HOST = new RegExp(`^([a-z0-9-]+\\.)+localhost:${port}$`);
const PIXEL = Buffer.from(
  'R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
  'base64',
);
// SameSite=None, or no browser would send it along from another site. That
// needs Secure, which browsers accept from loopback addresses without TLS.
const TRACKER_COOKIE =
  'uid=wtm-e2e-user; Path=/; Max-Age=3600; SameSite=None; Secure';

// What the reporters fetch from the internet, for runs that must not depend
// on it (--offline). Matched by the end of the path: which host serves what
// is the business of the extension.
const TRACKER_LIST_VERSION = '2026-01-01';
const NO_TRACKERS = Buffer.alloc(5 + 1000 * 4);
NO_TRACKERS.writeUInt32BE(1000, 0);
NO_TRACKERS.writeUInt8(10, 4);
const OFFLINE_RESOURCES = [
  [/\/antitracking\/config\.json$/, {}],
  [/\/update\.json\.gz$/, { version: TRACKER_LIST_VERSION, useDiff: false }],
  [new RegExp(`/${TRACKER_LIST_VERSION}/bloom_filter\\.gz$`), NO_TRACKERS],
  [/\/patterns\.json$/, {}],
  [/\/api\/v1\/config$/, { location: 'de' }],
];

fs.mkdirSync(outDir, { recursive: true });

const MESSAGES_LOG = path.join(outDir, 'messages.jsonl');
const EVENTS_LOG = path.join(outDir, 'events.jsonl');
const REQUESTS_LOG = path.join(outDir, 'requests.jsonl');
const CONSOLE_LOG = path.join(outDir, 'console.log');

let seq = 0;
const messages = [];
const events = [];
const requests = [];
const consoleLines = [];
const MAX_CONSOLE_LINES = 5000;

function hubLog(...args) {
  if (!values.quiet) {
    console.log(`[hub]`, ...args);
  }
}

function append(file, record) {
  fs.appendFile(file, `${JSON.stringify(record)}\n`, (err) => {
    if (err) {
      console.error('[hub] failed to append to', file, err.message);
    }
  });
}

function recordMessage(payload) {
  seq += 1;
  const record = { seq, receivedAt: Date.now(), ...payload };
  messages.push(record);
  append(MESSAGES_LOG, record);
  const action = record.body?.action || record.body?.type || 'unknown';
  hubLog(`message #${seq}`, action);
  return record;
}

function recordEvent(payload) {
  seq += 1;
  const record = { seq, receivedAt: Date.now(), ...payload };
  events.push(record);
  append(EVENTS_LOG, record);
  return record;
}

// What a tracker would have received: the fixtures send their requests here.
function recordRequest(req, url) {
  seq += 1;
  const record = {
    seq,
    receivedAt: Date.now(),
    host: req.headers.host.replace(/:\d+$/, ''),
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    cookie: req.headers.cookie || '',
  };
  requests.push(record);
  append(REQUESTS_LOG, record);
  hubLog(`request #${seq}`, record.host, url.pathname + url.search);
  return record;
}

function recordConsole({ level, text }) {
  const line = `${new Date().toISOString()} [sw] [${level}] ${text}`;
  consoleLines.push(line);
  if (consoleLines.length > MAX_CONSOLE_LINES) {
    consoleLines.splice(0, consoleLines.length - MAX_CONSOLE_LINES);
  }
  fs.appendFile(CONSOLE_LOG, `${line}\n`, () => {});
}

let socket = null;
let extensionInfo = null;
let nextCommandId = 1;
let connectionGeneration = 0;
const pendingCommands = new Map();

// reset/reload reply and then the socket dies; callers need the worker back.
function waitForReconnect(generationBefore, timeoutInMs) {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (connectionGeneration > generationBefore && socket?.readyState === 1) {
        resolve(true);
      } else if (Date.now() - startedAt > timeoutInMs) {
        resolve(false);
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  });
}

function sendToExtension(payload) {
  if (!socket || socket.readyState !== socket.OPEN) {
    return false;
  }
  socket.send(JSON.stringify(payload));
  return true;
}

function runCommand(name, args, timeoutInMs) {
  return new Promise((resolve, reject) => {
    if (!socket || socket.readyState !== socket.OPEN) {
      reject(new Error('extension is not connected to the hub'));
      return;
    }
    const id = nextCommandId;
    nextCommandId += 1;
    const timer = setTimeout(() => {
      pendingCommands.delete(id);
      reject(new Error(`command "${name}" timed out after ${timeoutInMs}ms`));
    }, timeoutInMs);
    pendingCommands.set(id, {
      resolve: (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
    sendToExtension({ kind: 'command', id, name, args });
  });
}

const server = http.createServer(async (req, res) => {
  const isFixtureHost = FIXTURE_HOST.test(req.headers.host);
  if (!isFixtureHost && !ALLOWED_HOSTS.has(req.headers.host)) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'forbidden host' }));
    return;
  }
  // A non-simple content type forces a CORS preflight, which fails here (no
  // CORS headers are served) — so webpages cannot trigger POST side effects.
  if (
    req.method === 'POST' &&
    !(req.headers['content-type'] || '').startsWith('application/json')
  ) {
    res.writeHead(415, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'expected application/json' }));
    return;
  }
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  try {
    const body = req.method === 'POST' ? await readJsonBody(req) : {};
    const [status, reply, headers] = isFixtureHost
      ? serveFixture(req, url)
      : await handleRequest(req.method, url, body);
    if (Buffer.isBuffer(reply) || typeof reply === 'string') {
      res.writeHead(
        status,
        headers || {
          'Content-Type': Buffer.isBuffer(reply)
            ? 'application/octet-stream'
            : 'text/plain',
        },
      );
      res.end(reply);
    } else {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply, null, 2));
    }
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err.message }));
  }
});

const MAX_BODY_BYTES = 1024 * 1024;

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        resolve({ _parseError: 'body too large' });
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({ _parseError: raw });
      }
    });
  });
}

function since(list, url) {
  const from = Number(url.searchParams.get('since') || 0);
  return list.filter((x) => x.seq > from);
}

async function handleRequest(method, url, body) {
  const p = url.pathname;

  if (method === 'GET' && (p === '/health' || p === '/')) {
    return [
      200,
      {
        ok: true,
        // only once it said who it is: a scenario depends on the browser
        extensionConnected:
          !!socket && socket.readyState === socket.OPEN && !!extensionInfo,
        extension: extensionInfo,
        seq,
        counts: {
          messages: messages.length,
          events: events.length,
          requests: requests.length,
        },
        outDir,
      },
    ];
  }

  if (method === 'POST' && p === '/cmd') {
    if (!body.name) {
      return [400, { error: 'missing "name"' }];
    }
    const before = seq;
    const timeout = Number(body.timeout) || 120000;
    try {
      const generationBefore = connectionGeneration;
      const result = await runCommand(body.name, body.args || {}, timeout);
      if (result?.restarting) {
        const reconnected = await waitForReconnect(generationBefore, 30000);
        return [
          200,
          { ok: true, since: before, result: { ...result, reconnected } },
        ];
      }
      return [200, { ok: true, since: before, result }];
    } catch (err) {
      return [502, { ok: false, since: before, error: err.message }];
    }
  }

  if (method === 'GET' && p === '/messages') {
    let result = since(messages, url);
    const action = url.searchParams.get('action');
    if (action) {
      result = result.filter((x) => (x.body?.action || '').startsWith(action));
    }
    return [200, { seq, count: result.length, messages: result }];
  }

  if (method === 'POST' && p === '/messages/clear') {
    messages.length = 0;
    events.length = 0;
    requests.length = 0;
    fs.writeFileSync(MESSAGES_LOG, '');
    fs.writeFileSync(EVENTS_LOG, '');
    fs.writeFileSync(REQUESTS_LOG, '');
    return [200, { ok: true, seq }];
  }

  if (method === 'GET' && p === '/events') {
    return [200, { seq, events: since(events, url) }];
  }

  if (method === 'GET' && p === '/requests') {
    return [200, { seq, requests: since(requests, url) }];
  }

  if (method === 'GET' && p === '/logs') {
    const tail = Number(url.searchParams.get('tail') || 100);
    return [200, { lines: consoleLines.slice(-tail) }];
  }

  if (method === 'GET' && p === '/settings') {
    return [200, { offline: values.offline }];
  }

  if (method === 'GET' && p === '/offline') {
    return serveOffline(url.searchParams.get('url'));
  }

  // Droppable by sanitizeUrl on two grounds: private host and uncommon port.
  if (method === 'GET' && p.startsWith('/pages/')) {
    return servePage(p.slice('/pages/'.length));
  }

  if (method === 'POST' && p === '/shutdown') {
    setTimeout(() => process.exit(0), 10);
    return [200, { ok: true }];
  }

  return [404, { error: `unknown route: ${method} ${p}` }];
}

function serveFixture(req, url) {
  const checkSite = serveCheckSite(req, url, recordRequest);
  if (checkSite) {
    return checkSite;
  }
  if (req.method === 'GET' && url.pathname.startsWith('/pages/')) {
    return servePage(url.pathname.slice('/pages/'.length));
  }
  if (req.method === 'GET' && url.pathname === '/px') {
    recordRequest(req, url);
    return [
      200,
      PIXEL,
      { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' },
    ];
  }
  if (req.method === 'GET' && url.pathname === '/cookie-px') {
    recordRequest(req, url);
    const headers = {
      'Cache-Control': 'no-store',
      'Set-Cookie': TRACKER_COOKIE,
    };
    // Trackers pass cookies along through redirects: this one is to itself
    if (url.searchParams.has('redirect')) {
      url.searchParams.delete('redirect');
      return [302, '', { ...headers, Location: url.pathname + url.search }];
    }
    return [200, PIXEL, { ...headers, 'Content-Type': 'image/gif' }];
  }
  return [404, { error: 'no such fixture' }];
}

function serveOffline(requestedUrl) {
  if (!values.offline) {
    return [404, { error: 'the hub was not started with --offline' }];
  }
  let pathname;
  try {
    ({ pathname } = new URL(requestedUrl));
  } catch {
    return [400, { error: `not a URL: ${requestedUrl}` }];
  }
  const resource = OFFLINE_RESOURCES.find(([pattern]) =>
    pattern.test(pathname),
  );
  if (!resource) {
    // Not quiet: the extension asked for something that a run without the
    // internet has no answer for.
    console.error('[hub] offline: nothing to serve for', requestedUrl);
    return [404, { error: `nothing to serve for ${requestedUrl}` }];
  }
  return [200, resource[1]];
}

function servePage(name) {
  const pagesDir = path.join(e2eDir, 'pages');
  const safe = path.normalize(name).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(pagesDir, safe);
  if (!file.startsWith(pagesDir + path.sep) || !fs.existsSync(file)) {
    return [404, { error: `no page: ${safe}` }];
  }
  return [
    200,
    fs.readFileSync(file),
    { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
  ];
}

// A page of the check site that opens a WebSocket gets no further than this,
// which is far enough to tell which cookies the handshake came with.
server.on('upgrade', (req) => {
  if (FIXTURE_HOST.test(req.headers.host) && req.url.startsWith('/check/')) {
    recordRequest(req, new URL(req.url, `http://127.0.0.1:${port}`));
  }
});

// Browsers always send Origin on a WS handshake; allow only the extension's
// chrome-extension:// (Firefox: moz-extension://) origin. The Node mock client
// sends none (allowed); a website sends its http(s) origin (rejected), so it
// cannot hijack the channel.
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 1024 * 1024,
  verifyClient: ({ origin }) =>
    !origin || /^(chrome|moz)-extension:\/\//.test(origin),
});

wss.on('connection', (ws) => {
  if (socket && socket.readyState === socket.OPEN) {
    hubLog('replacing an existing extension connection');
    socket.close();
  }
  socket = ws;
  connectionGeneration += 1;
  hubLog(`extension connected (generation ${connectionGeneration})`);

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      hubLog('ignoring malformed frame');
      return;
    }
    if (msg.kind === 'hello') {
      extensionInfo = { ...msg.info, connectedAt: Date.now() };
      hubLog('hello from', msg.info?.extensionId, msg.info?.userAgent);
    } else if (msg.kind === 'result') {
      const pending = pendingCommands.get(msg.id);
      if (pending) {
        pendingCommands.delete(msg.id);
        if (msg.error) {
          pending.reject(new Error(msg.error));
        } else {
          pending.resolve(msg.result);
        }
      }
    } else if (msg.kind === 'message') {
      recordMessage({
        source: msg.source,
        body: msg.body,
        context: msg.context,
        sentAt: msg.sentAt,
      });
    } else if (msg.kind === 'event') {
      recordEvent({ event: msg.event, details: msg.details, at: msg.at });
    } else if (msg.kind === 'console') {
      recordConsole(msg);
    }
  });

  ws.on('close', () => {
    if (socket === ws) {
      socket = null;
      extensionInfo = null;
    }
    hubLog('extension disconnected');
  });

  ws.on('error', (err) => hubLog('socket error:', err.message));
});

// WebSocket traffic resets the MV3 idle timer, keeping the worker alive.
setInterval(() => {
  sendToExtension({ kind: 'ping', at: Date.now() });
}, 20000).unref();

server.listen(port, '127.0.0.1', () => {
  hubLog(`listening on http://127.0.0.1:${port}`);
  hubLog(`extension endpoint: ws://127.0.0.1:${port}/ws`);
  hubLog(`captures: ${outDir}`);
  if (values.offline) {
    hubLog('offline: the extension gets its remote resources from here');
  }
});
