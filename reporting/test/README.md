# reporting/test

Two test suites live here, distinguished by filename suffix.

## Node (mocha, sinon-chrome) — fast

- Pattern: `*.test.js`
- Setup: `setup.unit.js`
- All: `npm --workspace=reporting run test.unit`
- Request subset: `npm --workspace=reporting run test.unit.request`
- Watch: `npm --workspace=reporting run test.unit.watch`

Everything under `request/` runs here, and only here: the request
pipeline has no karma specs.

## Browser (karma, headless Chrome) — covers DOM/CSSOM paths

- Pattern: `*.spec.js`
- Setup: `setup.js`
- Entry bundle: `test/index.js`
- All: `npm --workspace=reporting run test`

New karma specs must be added to `index.js` — karma bundles a single
entry with rollup, so a spec that isn't imported there will not run.

## Re-recording request snapshots

`request/index.test.js` has a `snapshots` block that replays recorded
event streams (under `../snapshots/`) and asserts the emitted telemetry
matches `snapshot.json`. When a source change legitimately shifts the
output:

```
npm --workspace=reporting run test.unit.request.record
```

Sets `RECORD_SNAPSHOT=1`; inspect `git diff reporting/snapshots/` and
commit the expected changes alongside the source change. The record
step is idempotent — re-running produces byte-identical files.

See `../scenarios/README.md` for the scenario + snapshot index.

## End-to-end (real Chrome and Firefox)

Not in this directory: `npm --workspace=reporting run test.e2e` runs the
example extension in a real browser against local sites. It covers what the
suites above cannot, namely that the browser applies what the request reporter
decides (token replacement, cookie removal). See `../example/e2e/README.md`.
