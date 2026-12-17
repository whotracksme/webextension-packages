# Reporting

## Development setup

Run `npm ci` in the project root.

- Build: `npm --workspace=reporting run build`
- Watch: `npm --workspace=reporting run watch`

## Running the example extension

Interactive (DevTools + web-ext live reload):

```
npm --workspace=reporting start           # Chromium
npm --workspace=reporting run start.firefox
```

For a scripted runner with log capture and an HTTP control surface,
see `example/README.md`.

## End-to-end runs

`example/e2e/` drives page & search reporting in a real, un-automated Chrome
and captures the outgoing messages for verification:

```
npm --workspace=reporting run e2e.launch   # once: opens the WTM-E2E profile
npm --workspace=reporting run e2e.hub      # terminal 1
npm --workspace=reporting run e2e -- smoke # terminal 2
```

See `example/e2e/README.md`.

## Tests

See `test/README.md` for the two test suites (node-mocha + karma),
subset scripts, and the snapshot record workflow. Scenario/snapshot
fixtures are documented in `scenarios/README.md`.

## Rendered double-fetch: what a host extension ships

A double-fetch step with `dynamic: true` renders its page instead of fetching
it (see `anonymousHttpGet` in `src/http.js`). The call is the same on every
browser, but each way of rendering needs files that the package cannot load
by itself. Copy them as they are, to the same path below the root of the
extension:

| | Chromium | Firefox |
| --- | --- | --- |
| Rendered in | a credentialless frame of an offscreen document | a sandboxed frame of the background page |
| Files | `src/offscreen/doublefetch/` → `offscreen/doublefetch/` | `src/background-frame/doublefetch/` → `background-frame/doublefetch/`, and `capture.js` of Chromium, which reads the page here as well |
| Permissions | `offscreen`, `scripting`, `webRequest`, `declarativeNetRequest` (or `…WithHostAccess`) | `scripting`, `webRequest`, `webRequestBlocking` |
| Hosts | the sites that are rendered | the same, and `ws://*/*`, `wss://*/*` where possible |
| Background | service worker | a page (`background.scripts`) |

Which one is used follows from what is there. Where neither is, the call
fails with `DynamicDoublefetchNotSupportedError`.

In the background page, the browser does not keep the frame apart from the
user: `src/background-frame-renderer.js` does, and says how. What a page is
missing there is listed under "Known gaps" in `example/e2e/README.md`.
