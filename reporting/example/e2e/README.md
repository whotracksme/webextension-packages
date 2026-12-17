# reporting/example/e2e

End-to-end harness for `UrlReporter` (page & search reporting) and
`RequestReporter` (anti-tracking) in a real browser. It is used in two ways:

- **By hand, in an un-automated Chrome**, for scenarios on the live web. Most
  of this document is about that.
- **Automated, in Chrome and Firefox**, for the scenarios that only need
  local sites. That is what CI runs: see "Automated runs" below.

## Why it is built this way

Search engines fingerprint WebDriver and CDP, so the browser cannot be driven
from the outside. Control is inverted instead: **the extension dials out** to a
local hub over a WebSocket, and everything else talks to the hub over plain
HTTP.

```
Claude Code / shell  --curl-->  hub (127.0.0.1:7878)  <--WebSocket-->  example extension
                                      |                                       |
                              out/messages.jsonl                      chrome.tabs.create(...)
```

Consequences worth knowing:

- Navigation happens through `chrome.tabs`, which is what a user clicking a
  link produces. No `navigator.webdriver`, no `--enable-automation`, no
  debugger attached.
- Nothing injects synthetic keyboard or mouse events. Those carry
  `isTrusted: false` and are a *stronger* bot signal than a plain navigation.
  If a scenario genuinely needs human-like interaction, drive that part with
  the Claude in Chrome extension and leave the rest to the hub.
- The WebSocket keeps the MV3 service worker alive between steps, so commands
  do not have to wake it first.

`../run.mjs` (webdriverio + puppeteer) still exists for log capture on sites
that do not care about automation. Do not point it at a search engine.

## Setup (once)

```
npm ci                                     # repo root, if you have not already
npm --workspace=reporting run build
npm --workspace=reporting run e2e.launch
```

`e2e.launch` opens a dedicated `WTM-E2E` profile in your regular Chrome and
prints the one-time steps: `chrome://extensions` → Developer mode → Load
unpacked → `reporting/example`. The extension stays loaded in that profile
afterwards.

The profile is deliberately persistent: a brand new one has no cookies or
history, which is itself a mild bot signal. Let it age normally.

## Running

```
npm --workspace=reporting run e2e.hub          # terminal 1, keep running
npm --workspace=reporting run e2e -- smoke     # terminal 2
```

Scenarios live in `scenarios/*.json`.

| Scenario | What it proves |
| --- | --- |
| `smoke` | Hub ↔ extension wiring, and one public page reaching a `wtm.page` message |
| `privacy-guards` | A private-host URL is dropped, and denying quorum suppresses page messages |
| `token-replacement` | `RequestReporter` replaces a user identifier that a tracker sends from several sites, and leaves it alone where it must — on local sites, no real one involved (see below) |

| `cookie-removal` | `RequestReporter` removes the cookies of a third party in both directions, leaves them alone where it must, and only detects them while cookies are in dry-run mode — on local sites as well |
| `doublefetch-rendered` | A double-fetch step with `dynamic` returns a page that only scripts render, to somebody who is not the user: the site gets no cookie of a user in a tab, the scripts of the page find nothing of that user, and leave nothing behind (see "The check site") |
| `doublefetch-steps` | A rendered step hands what it saw to a plain one, through placeholders that never resolve to a cookie of the user |
| `doublefetch-headers` | The headers of a double-fetch are for the URL that was asked for, on both browsers alike: again after a redirect to that URL, not for another URL, and for the URL as the browser requests it rather than as it was written |
| `doublefetch-check` | Firefox: the same as `doublefetch-rendered`, for a page behind a check of the browser that loads the page a second time |
| `doublefetch-limits` | Firefox: a check that never passes ends after three documents, and the page for a visitor who asked too often is not loaded |

Exit code is `0` only when every step ran and every expectation held.

## Automated runs

```
npm --workspace=reporting run build
npm --workspace=reporting run test.e2e -- --browser firefox
npm --workspace=reporting run test.e2e -- --browser chrome
```

`test.e2e` needs no setup, and no hub or browser that is already running. It
starts a hub of its own, and for each scenario a headless browser with a fresh
profile, into which it installs the example extension with the manifest of
that browser. A failing scenario fails the run, and leaves the captures of the
hub in `out/<browser>/`.

It runs the scenarios marked `"offline": true`, which are the ones on local
sites, except those that name other browsers in `"browsers"`. The live web is kept out of them altogether: the hub is started with
`--offline`, and then also serves what the reporters fetch at startup (config,
list of trackers, patterns, country). Their results depend on nothing but the
code and the browser.

Local sites do not care whether a browser is automated, so here it is driven
from outside, through `puppeteer-core`. Everything in a scenario still goes
through the hub, the same as by hand.

The CI job `e2e` runs both browsers on every pull request.

### After changing `src/`

```
npm --workspace=reporting run build
```

…then **reload the extension** at `chrome://extensions`. The service worker
runs the bundle, so a rebuild alone changes nothing — this is the most common
reason a fix appears to have no effect.

### Flags

Everything after `--` is passed through by npm:

```
npm --workspace=reporting run e2e -- smoke --json
```

| Script | Flag | Default | Purpose |
| --- | --- | --- | --- |
| `e2e` | `<scenario>` | `smoke` | Name, or a path to a JSON file |
| | `--json` | off | Full capture + step trace instead of the summary |
| | `--keep-messages` | off | Do not clear captures first — accumulate across runs |
| | `--hub <url>` | `http://127.0.0.1:7878` | Where the hub is |
| | `--patterns <file>` | off | Replace the served patterns with a local file for this run (re-applied after every `reset`) |
| `e2e.hub` | `--port <n>` | `7878` | See the caveat below |
| | `--out-dir <path>` | `example/e2e/out` | Where captures are written |
| | `--quiet` | off | Suppress per-message logging |
| | `--offline` | off | Also serve what the extension fetches from the web, so that it does not use the internet |
| `test.e2e` | `<scenario>...` | all with `"offline": true` | Names, or paths to JSON files |
| | `--browser <name>` | `chrome` | `chrome` or `firefox` |
| | `--executable <path>` | the installed one | Explicit browser binary |
| | `--headed` | off | Show the browser |
| `e2e.launch` | `--profile <name>` | `WTM-E2E` | Chrome profile directory |
| | `--chrome <path>` | auto-detected | Explicit Chrome binary |

> **`--port` caveat.** The extension's hub URL is baked into the bundle
> (`example/index.js`), so changing the hub port also needs that constant
> changed and a rebuild. Only useful if `7878` is already taken.

## Talking to the hub directly

```
curl -s 127.0.0.1:7878/health
curl -s 127.0.0.1:7878/cmd -H 'content-type: application/json' -d '{"name":"flush"}'
curl -s '127.0.0.1:7878/messages?action=wtm.page'
curl -s '127.0.0.1:7878/events?since=0'
curl -s '127.0.0.1:7878/logs?tail=50'
```

Everything is appended to `out/messages.jsonl`, `out/events.jsonl`,
`out/requests.jsonl` and `out/console.log`.

### Routes

| Route | Purpose |
| --- | --- |
| `GET /health` | Is the extension connected, and the current `seq` |
| `POST /cmd {name, args?, timeout?}` | Run a command, wait for its result |
| `GET /messages?since=&action=` | Captured messages, filtered |
| `POST /messages/clear` | Drop captures and truncate the JSONL files |
| `GET /events?since=` | Job lifecycle events, `tracker-interaction` and `rule-matched` |
| `GET /requests?since=` | What the fixture trackers received (see "Local sites and trackers") |
| `GET /logs?tail=` | Service worker console |
| `GET /pages/<name>` | Fixture HTML pages from `pages/` |
| `GET /settings` | Whether the hub runs with `--offline`: the extension asks at startup |
| `GET /offline?url=` | With `--offline`, what the extension would have fetched from that URL |
| `POST /shutdown` | Stop the hub |

### Commands

| Command | Purpose |
| --- | --- |
| `navigate {url, tabId?, newTab?, waitForLoad?, waitForTitle?, timeoutInMs?, settleInMs?}` | Open a URL in a tab. `waitForTitle` also waits until the page has that title: the fixtures set one after their last request |
| `flush {maxRounds?, settleInMs?, forceExpiration?}` | Force everything through to messages — see below |
| `processPendingJobs` / `expirePages` | The individual halves of `flush` |
| `state` / `dumpJobs` / `selfChecks` | Inspect without guessing |
| `reset` | Clear storage and **restart the worker** — a true fresh install (see note) |
| `reload` | Restart the worker without clearing storage; picks up a rebuilt bundle |
| `setQuorum {mode}` | `always` or `never` |
| `setPatterns {rules}` | Replace the served patterns for this session (persisted; the next poll is pushed out by a full interval) |
| `closeTabs {urlContains?}` | Tidy between scenarios |
| `setTrackers {domains}` | Treat these domains as trackers until the worker restarts |
| `resetTokens` | Forget on how many sites tokens were seen, and remove all token rules |
| `resetCookieRules` | Remove all cookie rules |
| `setUnmodifiedSites {domains}` | Sites on which no request may be modified, neither tokens nor cookies |
| `setDryRunMode {tokens?, cookies?}` | What is only detected instead of modified, until the worker restarts. Both are modified again without arguments |
| `doublefetch {url, params?}` | `anonymousHttpGet(url, params)` on its own, the way a host extension calls it. How it went is the event `doublefetch`: `details.ok`, and `details.html` or `details.error` (`name`, `message`, `isPermanentError`, `isRecoverableError`) |
| `ping` | Liveness check |

### `reset` restarts the worker

`reset` clears `chrome.storage.local` and then calls `chrome.runtime.reload()`
rather than `unload()` + `init()`. That is not a stylistic choice: `Pages#init`
guards its whole setup with `if (!this._ready)` and installs the
`chrome.tabs`/`webNavigation` listeners *inside* that guard
(`src/pages.js:411`), so a second `init()` leaves `isActive === true` with no
listeners attached and nothing is ever tracked again. `Pages` is effectively
one-shot; a worker restart is also a more faithful fresh install.

Resetting matters for correctness, not just tidiness: `PersistedHashes`
deduplicates messages, so re-running a scenario without a reset silently drops
every message it already sent.

The hub waits for the worker to reconnect before the next step runs, so
scenarios do not need to sleep after a `reset`.

### `flush`

The reporter is built to spread work out over time: pages wait an hour in
`PageDB` before they expire, jobs get randomized `readyIn` delays, and
`doublefetch-page` has a per-type cooldown. `flush` collapses all of that —
it force-expires pages and drains the job queue in a loop until nothing is
pending, then reports how many rounds it took.

If a message you expected never arrives, check `/events` before anything else.
`jobRejected`, `jobFailed` and `jobExpired` distinguish "never scheduled" from
"rejected by a privacy check" from "doublefetch failed", which is otherwise
indistinguishable from the outside.

## Local sites and trackers

`RequestReporter` looks at requests to trackers, which a scenario cannot
provoke reliably on real sites. Browsers resolve every name under
`.localhost` to the loopback address and treat each as a site of its own, so
the hub plays both sides:

- `http://site-a.localhost:7878/pages/token-fixture.html` is a site that
  embeds a tracker, directly and through a frame of the tracker. Any other
  name works the same way: `site-b.localhost`, `shop.localhost`, …
- `http://tracker.localhost:7878/px` is the tracker. The hub records what it
  receives; `GET /requests` and `out/requests.jsonl` have it.
- `http://tracker.localhost:7878/cookie-px` is the same tracker, setting a
  cookie with every answer. `pages/cookie-fixture.html` embeds it, directly
  and through a frame of the tracker as well. With `redirect=1` it first
  answers with a redirect to itself, the way trackers pass cookies along:
  the fixture sends one of its requests through it.

These names only get the fixtures. The control routes answer on
`127.0.0.1`, `localhost` and `[::1]` alone.

Every request of the fixture carries the same user identifier, the way a
tracker recognises a user across sites. A value becomes a token for
`RequestReporter` once it was sent from two sites.

Two things report what happened, both as events:

- `tracker-interaction` is the reporter's own view: `fingerprint-detected`
  for a token that left unchanged, `fingerprint-removed` for one that was
  replaced.
- `rule-matched` is the browser's view (`onRuleMatchedDebug`): which
  declarativeNetRequest rule it applied to which request, with `isTokenRule`
  or `isCookieRule` set for the rules below. It needs the
  `declarativeNetRequestFeedback` permission and an unpacked extension.

The served list of trackers knows no `.localhost` name, hence `setTrackers`.
It does not survive a restart of the worker, so call it after `reset`.

### Token replacement

Chromium has no blocking `webRequest`, so `RequestReporter` cannot change a
request it is looking at. It asks for declarativeNetRequest rules instead,
and the extension applies them: see `dnr` in `../index.js`, which
hands the reporter a range of rule ids for each kind of rules, and the two
functions that read and update the dynamic rules. Dynamic rules survive a
browser restart.

The rule of a token exists only after the request that made it one. The
tracker therefore still receives the identifier on the first site and in the
first request on the second. From then on it gets the placeholder, except on
its own site and on the sites of `setUnmodifiedSites`.

Firefox has a blocking `webRequest`, and `RequestReporter` replaces the token
in the request it is looking at: there the tracker gets the placeholder in
the first request on the second site already. Scenarios hold what differs
under `chromium` and `firefox` in their expectations.

### Cookie removal

`RequestReporter` removes the cookies of third parties in both directions:
`Set-Cookie` from the answer, so that the cookie is not stored, and `Cookie`
from the request, in case it is there already.

Firefox does so in its blocking `webRequest` listeners, from the first
request on. On Chromium a rule per third party does it, which exists only
after the first request or answer that should have lost its cookies: that
one is reported as `cookie-detected`, and what follows as `cookie-removed`.
The rule is for all hosts of the third party. `cookie-removal` therefore
starts with a visit that meets `first.tracker.localhost`, whose cookie no
later visit gets to see, and from then on Chromium treats
`tracker.localhost` like Firefox does.

Rules are in place before the reporter sees a request, and it sees the
headers as they were before any rule. It learns what was left of them from
`onSendHeaders`, `onBeforeRedirect` and `onResponseStarted`, and corrects the
rule where that differs from what it decided: the site of a request that
should have kept its cookies is taken off the rule, until no request had to
keep them there for two minutes.

"No cookie arrived" is also what a browser produces on its own when it does
not send cookies to other sites. `cookie-removal` therefore visits its site
once while `setUnmodifiedSites` exempts it: the cookie has to arrive then.
That visit also tells the two directions apart. Its first request comes
without a cookie only if `Set-Cookie` was removed on the visit before, and it
leaves a cookie behind for the next visit, where only removing `Cookie` keeps
it from the tracker.

Tokens and cookies each have a dry-run switch: `setDryRunMode`. The last
visit of `cookie-removal` runs with the one for cookies, and the tracker
gets its cookie back.

### The check site

A double-fetch step with `dynamic` renders its page, for sites that check the
browser of a visitor first: they send a page whose script writes a cookie and
loads the same address again. `check-site.mjs` plays such a site, on any
`.localhost` name, with the pages in `pages/check/`:

- `/check/page` is what gets rendered: the check, and then content that a
  script fills in. `mode=` is `plain` (no check), `loop` (a check that never
  passes), `blocked` or `blocked-redirect` (429), `leaves-site` (a redirect
  to another site). No page may be shown in a frame, by its headers.
- `/check/account` is the page of a user, for a tab. With `step=seed` it
  leaves marks of the user (`wtm-e2e-user-…`) wherever `probe.js` looks, with
  `step=inspect` it reports what is there.
- The content does the same from inside the rendering, with marks of its own
  (`wtm-e2e-frame-…`), and also opens a WebSocket, starts a worker, and sends
  a request while the page is closed.
- `/check/api` tells which cookies a request came with. With `bounce=same`
  or `bounce=longer` it first answers with a redirect, to the same address
  or to that address with one more parameter.

Every request is recorded with its cookies, as for the trackers: `path` tells
them apart, and `by=user|frame` who asked. Reports of what a page read are
requests to `/check/report?from=seed|frame|inspect&found=…`.

Chromium does not get past a check that loads the page again, and loads the
page for a blocked visitor: the scenarios for those are for Firefox only.

## Behaviour worth knowing before writing scenarios

- **Search result pages never produce a `wtm.page`.** The log says
  `Mark page as private ... reason: "ignore search engine result pages"`.
  Do not go looking for one.
- **Tabs already open before the worker started never produce page messages.**
  They are dropped with `incomplete information: preDoublefetch missing`,
  because page structure is injected on navigation. Always `closeTabs` and
  navigate within the scenario rather than relying on whatever the browser had
  open.
- **Whether any given engine returns extractable content to an anonymous
  refetch is a property of that engine and your network, not of the harness.**
  A scenario that stops passing has not necessarily regressed — check
  `/events` for `jobFailed` before assuming a code change broke it.

## Writing scenarios

```json
{
  "name": "my-scenario",
  "steps": [
    { "reset": {} },
    { "navigate": { "url": "https://example.com/" } },
    { "flush": {} }
  ],
  "expect": {
    "messages": { "wtm.page": [{ "url": "~example.com" }] },
    "mustNotAppear": ["some-secret"],
    "forbiddenActions": []
  }
}
```

- A step's command is its one non-reserved key. `timeout` (ms, per step) and
  `continueOnError` (keep going after a failed step) are reserved and may sit
  alongside it:
  `{ "navigate": { "url": "..." }, "timeout": 90000, "continueOnError": true }`
- In `expect.messages`, `~foo` means "contains", a plain string means equality,
  and dotted keys (`qr.q`) walk into the payload.
- Action keys match by **prefix**, so a primary action also accepts a fallback
  whose name extends it. Prefix `=` for an exact match when that matters.
- `mustNotAppear` is scanned across every string **and every object key** in
  every captured message. This is the assertion that matters most: it is the
  only one that fails when a privacy guard regresses.
- `forbiddenActions` asserts an action was never sent at all.
- `expect.requests` lists requests a fixture tracker or the check site must
  have received, by query parameter, `host`, `path` and `cookie` (the header,
  empty if there was none): `{ "site": "site-c", "uid": "ghostery" }`.
  `expect.forbiddenRequests` lists those it must not have received.
- `expect.events` lists events that must have happened, with dotted keys:
  `{ "event": "tracker-interaction", "details.kind": "fingerprint-removed" }`.
  `expect.forbiddenEvents` lists those that must not have happened.
- `expect.chromium` and `expect.firefox` take the same keys, for what only
  one of them does. They add to the expectations for both. Which ones apply
  follows from the browser of the connected extension.
- `"offline": true` at the top marks a scenario that only uses local sites.
  `test.e2e` runs those.
- `"browsers": ["firefox"]` at the top is for a scenario that the other
  browser cannot pass: it is skipped there. Prefer `expect.chromium` and
  `expect.firefox` where only the expectations differ.
- Payload shape is checked on every run whether or not the scenario asks —
  `REQUIRED_FIELDS` in `verify.mjs` lists the fields each action must carry.
  A `[shape]` failure comes from there, not from the scenario.

Pages under `pages/` are served from `127.0.0.1:7878`, which `sanitizeUrl`
must reject on two independent grounds (private hostname, uncommon port). That
makes them a dependable negative fixture. The same pages are served under any
`.localhost` name.

## Troubleshooting

| Symptom | Where to look |
| --- | --- |
| `hub is up but the extension has not connected` | Is the extension enabled in the `WTM-E2E` profile? Reload it at `chrome://extensions` — the worker connects on startup |
| Connected, but a command times out | `GET /logs?tail=100` for the worker console; an exception in `init()` leaves commands registered but the reporter inactive |
| A `wtm.page` never arrives | `GET /events` — `jobRejected` means a privacy check dropped it, `jobFailed` on `doublefetch-page` means the anonymous refetch failed, no event at all means the page never entered `PageDB` |
| `flush` returns `drained: false` | Raise `maxRounds`; check `dumpJobs` for a job stuck in `retryable` |
| A code change had no effect | Rebuild **and** reload the extension |
| Got a fallback action instead of the primary one | Extraction found less than the pattern expected — the selectors may have drifted, or the page was not the expected shape |

## Testing the harness itself

`mock-extension.mjs` speaks the same protocol without a browser, so the hub,
runner and verifier can be checked in isolation:

```
node example/e2e/hub.mjs --quiet &
node example/e2e/mock-extension.mjs &
node example/e2e/run.mjs smoke              # expect PASSED
node example/e2e/run.mjs privacy-guards     # expect PASSED

pkill -f mock-extension.mjs                 # only one may be connected
node example/e2e/mock-extension.mjs --leak & # emits a page it should not
node example/e2e/run.mjs privacy-guards     # expect FAILED
```

The last two lines are the important ones: they prove the leak assertions
actually fire. A verifier that never fails is indistinguishable from one that
has nothing to check.

## Known gaps

- **Quorum is stubbed.** The example has no hpnv2 transport, so
  `sendInstant` returns a canned verdict. Runs exercise message construction
  and the quorum *gate*, not the quorum protocol.
- **Doublefetch hits the live web.** Search engines may answer a cookieless
  fetch with a consent wall or a 429. That is a real signal, not a harness
  bug — look for `jobFailed` on `doublefetch-query` in `/events`.
- **`CountryProvider` calls the live config endpoint**, so `ctry` depends on
  network and on `ALLOWED_COUNTRY_CODES`.
- **A page that Firefox renders in the background page is sandboxed.** It has
  no storage (`localStorage` and `sessionStorage` are stand-ins that are gone
  with the document), and `document.cookie` only shows what scripts of the
  same document wrote. Its origin is `null`: requests to its own site are
  answered as if it had one, but those that the browser asks permission for
  first only work if the site answers `OPTIONS` with success. Images, styles,
  fonts, media, frames and WebSockets are not loaded.
- **Renderings on Firefox share connections** with each other, though not
  with the tabs: a site can tell that two of them came from the same browser.
- **The scenarios for rendering run against a stand-in.** Whether a site
  accepts a visitor in a sandboxed frame is up to the site.
