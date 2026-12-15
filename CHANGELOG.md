# v12.2.0 (Tue Dec 15 2026)

#### 🚀 Enhancement

- feat: remove cookies of third parties on Chromium (MV3) [#292](https://github.com/whotracksme/webextension-packages/pull/292) ([@chrmod](https://github.com/chrmod))

#### 🐛 Bug Fix

- Fixed: token telemetry never discarded old entries, and loaded the whole table for every batch [#295](https://github.com/whotracksme/webextension-packages/pull/295) ([@chrmod](https://github.com/chrmod))
- Request reporter: small fixes [#296](https://github.com/whotracksme/webextension-packages/pull/296) ([@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- Fixed: tokens were counted as replaced on Chromium, where they are not [#300](https://github.com/whotracksme/webextension-packages/pull/300) ([@chrmod](https://github.com/chrmod))
- test: run the anti-tracking e2e scenarios in Chrome and Firefox on CI [#291](https://github.com/whotracksme/webextension-packages/pull/291) ([@chrmod](https://github.com/chrmod))
- Fixed: cookies were counted as removed on Chromium, where they are not [#290](https://github.com/whotracksme/webextension-packages/pull/290) ([@chrmod](https://github.com/chrmod))
- Request reporter: fix cookie checks, clean up dead code [#204](https://github.com/whotracksme/webextension-packages/pull/204) ([@chrmod](https://github.com/chrmod))
- Request reporter: close gaps found on Firefox [#273](https://github.com/whotracksme/webextension-packages/pull/273) ([@chrmod](https://github.com/chrmod))
- test: exercise token replacement in example [#278](https://github.com/whotracksme/webextension-packages/pull/278) ([@chrmod](https://github.com/chrmod))
- feat: restore anti-tracking on Chromium (MV3) [#272](https://github.com/whotracksme/webextension-packages/pull/272) ([@chrmod](https://github.com/chrmod))
- feat: isolate token rules that the browser rejects [#281](https://github.com/whotracksme/webextension-packages/pull/281) ([@chrmod](https://github.com/chrmod))
- feat: keep token rules off sites that must stay unmodified [#280](https://github.com/whotracksme/webextension-packages/pull/280) ([@chrmod](https://github.com/chrmod))
- feat: remove token rules only when their place is needed [#289](https://github.com/whotracksme/webextension-packages/pull/289) ([@chrmod](https://github.com/chrmod))
- feat: expire token rules that are not used any longer [#279](https://github.com/whotracksme/webextension-packages/pull/279) ([@chrmod](https://github.com/chrmod))
- feat: add rules that replace tokens without blocking webRequest [#277](https://github.com/whotracksme/webextension-packages/pull/277) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v12.1.35 (Wed Dec 09 2026)

#### 🐛 Bug Fix

- fixed: history navigation in a private tab must not create a page event [#288](https://github.com/whotracksme/webextension-packages/pull/288) ([@philipp-classen](https://github.com/philipp-classen))

#### 🧪 Tests

- Added tests to specify the expected behavior if opting out during init [#287](https://github.com/whotracksme/webextension-packages/pull/287) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.34 (Tue Dec 08 2026)

#### 🐛 Bug Fix

- Fixed: do not lose events on service worker startup [#286](https://github.com/whotracksme/webextension-packages/pull/286) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.33 (Tue Dec 08 2026)

#### 🐛 Bug Fix

- Fixed: network errors in quorum checkers should be recoverable [#285](https://github.com/whotracksme/webextension-packages/pull/285) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.32 (Tue Dec 08 2026)

#### 🐛 Bug Fix

- Fixed: requests to the collector had no timeout and could block all jobs [#284](https://github.com/whotracksme/webextension-packages/pull/284) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.31 (Tue Dec 08 2026)

#### 🐛 Bug Fix

- Fixed: old redirects must not leak into the next navigation [#283](https://github.com/whotracksme/webextension-packages/pull/283) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.30 (Tue Dec 08 2026)

#### 🐛 Bug Fix

- Fixed: pushState being lost on Firefox >=160 [#282](https://github.com/whotracksme/webextension-packages/pull/282) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- test: add local tracker fixtures to the e2e harness [#274](https://github.com/whotracksme/webextension-packages/pull/274) ([@chrmod](https://github.com/chrmod))
- fix: restore OAuth exemption in anti-tracking [#275](https://github.com/whotracksme/webextension-packages/pull/275) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.29 (Tue Nov 24 2026)

#### 🐛 Bug Fix

- Fixed: private pages were not saved in session [#271](https://github.com/whotracksme/webextension-packages/pull/271) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.28 (Tue Nov 24 2026)

#### 🐛 Bug Fix

- Bump version of "wtm.popularity" from 4 to 5 (reason: bug fixes) [#270](https://github.com/whotracksme/webextension-packages/pull/270) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.27 (Tue Nov 24 2026)

#### 🐛 Bug Fix

- Bump the "wtm.page" message version from 4 to 5 (reason: lots of bugfixes) [#269](https://github.com/whotracksme/webextension-packages/pull/269) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.26 (Tue Nov 24 2026)

#### 🐛 Bug Fix

- Fixed: PageQuorumCheckHandler did not expect that redirects can be "null" [#268](https://github.com/whotracksme/webextension-packages/pull/268) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.25 (Tue Nov 24 2026)

#### 🐛 Bug Fix

- Fixes multiple bugs in the EventListenerQueue and its setup in Pages [#267](https://github.com/whotracksme/webextension-packages/pull/267) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.24 (Mon Nov 23 2026)

#### 🐛 Bug Fix

- Prevent entry.openedFrom from growing (now capped to one level) [#266](https://github.com/whotracksme/webextension-packages/pull/266) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.23 (Mon Nov 23 2026)

#### 🐛 Bug Fix

- Fixed: init tab before calling _initAllOptionalFields [#265](https://github.com/whotracksme/webextension-packages/pull/265) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.22 (Mon Nov 23 2026)

#### 🐛 Bug Fix

- Fixed: page analysis of active tab cancels itself [#264](https://github.com/whotracksme/webextension-packages/pull/264) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.21 (Fri Nov 20 2026)

#### 🐛 Bug Fix

- Fixed: the "ts" (the day) must be available before the duplicate check [#263](https://github.com/whotracksme/webextension-packages/pull/263) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.20 (Fri Nov 20 2026)

#### 🐛 Bug Fix

- Fixed: do not change the pageId on title updates [#262](https://github.com/whotracksme/webextension-packages/pull/262) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.19 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- fixed: only write DNS mappings if something changes [#261](https://github.com/whotracksme/webextension-packages/pull/261) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.18 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- fixed: doublefetch ignored the download limit [#260](https://github.com/whotracksme/webextension-packages/pull/260) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.17 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- fixed: activity detection missed URLs with fragments [#259](https://github.com/whotracksme/webextension-packages/pull/259) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.16 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- Fixed: After a restart of the service worker, the state of all tabs is lost [#258](https://github.com/whotracksme/webextension-packages/pull/258) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.15 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- Fixed bloom filter cleanup [#257](https://github.com/whotracksme/webextension-packages/pull/257) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.14 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- fixed: Firefox on Android might have missed page loads [#256](https://github.com/whotracksme/webextension-packages/pull/256) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.13 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- Fixed: search and ref could be wrong after a redirect [#255](https://github.com/whotracksme/webextension-packages/pull/255) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.12 (Thu Nov 19 2026)

#### 🐛 Bug Fix

- fixed: internal data corruption on chrome.webRequest.onAuthRequired events [#254](https://github.com/whotracksme/webextension-packages/pull/254) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.11 (Wed Nov 18 2026)

#### 🐛 Bug Fix

- fix: PageAggregator listens for an event name that does not exist [#253](https://github.com/whotracksme/webextension-packages/pull/253) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.10 (Wed Nov 18 2026)

#### 🐛 Bug Fix

- fix: PageDB does not update pages in tabs that are not active [#252](https://github.com/whotracksme/webextension-packages/pull/252) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.9 (Wed Nov 18 2026)

#### 🐛 Bug Fix

- fix: a page that was marked as private is accepted again (wrong key in the lookup) [#251](https://github.com/whotracksme/webextension-packages/pull/251) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.8 (Wed Nov 18 2026)

#### 🐛 Bug Fix

- fix: bloom filter always returns false [#250](https://github.com/whotracksme/webextension-packages/pull/250) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.7 (Fri Oct 23 2026)

#### 🐛 Bug Fix

- remove unnecessary "requestBody" option [#248](https://github.com/whotracksme/webextension-packages/pull/248) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- CI: upgrade actions to fix warnings [#249](https://github.com/whotracksme/webextension-packages/pull/249) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.6 (Mon Oct 12 2026)

#### 🐛 Bug Fix

- Fixed: removeQueryParams incorrectly replaced parts of the fragment [#247](https://github.com/whotracksme/webextension-packages/pull/247) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Update remaining dependencies [#245](https://github.com/whotracksme/webextension-packages/pull/245) ([@philipp-classen](https://github.com/philipp-classen))
- Upgrade eslint from 8.x to 10.12.0 [#244](https://github.com/whotracksme/webextension-packages/pull/244) ([@philipp-classen](https://github.com/philipp-classen))
- Simplification: getTime [#243](https://github.com/whotracksme/webextension-packages/pull/243) ([@philipp-classen](https://github.com/philipp-classen))

#### 🧪 Tests

- Fix flakey test [#246](https://github.com/whotracksme/webextension-packages/pull/246) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.5 (Mon Oct 12 2026)

#### 🐛 Bug Fix

- Upgrade to prettier: 2.5.1 to 3.9.9 [#242](https://github.com/whotracksme/webextension-packages/pull/242) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Update rollup from 2 to 4 [#237](https://github.com/whotracksme/webextension-packages/pull/237) ([@philipp-classen](https://github.com/philipp-classen))
- Update test dependencies [#236](https://github.com/whotracksme/webextension-packages/pull/236) ([@philipp-classen](https://github.com/philipp-classen))
- Upgrade dependencies [#235](https://github.com/whotracksme/webextension-packages/pull/235) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.4 (Fri Oct 02 2026)

#### 🐛 Bug Fix

- fix(popularity-estimator): delay vote preparation with readyIn [#234](https://github.com/whotracksme/webextension-packages/pull/234) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v12.1.3 (Wed Sep 23 2026)

#### 🐛 Bug Fix

- fix video search detection [#232](https://github.com/whotracksme/webextension-packages/pull/232) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.2 (Fri Sep 18 2026)

#### 🐛 Bug Fix

- "firstMatch" needs to wait for transforms to succeed before accepting [#231](https://github.com/whotracksme/webextension-packages/pull/231) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.1.1 (Mon Sep 14 2026)

#### 🐛 Bug Fix

- Export the URL sanitizer for Node consumers [#230](https://github.com/whotracksme/webextension-packages/pull/230) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v12.1.0 (Mon Sep 07 2026)

#### 🚀 Enhancement

- New builtins [#228](https://github.com/whotracksme/webextension-packages/pull/228) ([@philipp-classen](https://github.com/philipp-classen))

#### 🐛 Bug Fix

- fixed: processing of transformation steps should stop on null/undefined [#229](https://github.com/whotracksme/webextension-packages/pull/229) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Let e2e runs override the served patterns [#227](https://github.com/whotracksme/webextension-packages/pull/227) ([@chrmod](https://github.com/chrmod))
- Gate request reporting on documentId support [#203](https://github.com/whotracksme/webextension-packages/pull/203) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v12.0.0 (Wed Aug 19 2026)

#### 💥 Breaking Change

- Improve wtm.page coverage [#225](https://github.com/whotracksme/webextension-packages/pull/225) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Add end-to-end harness [#223](https://github.com/whotracksme/webextension-packages/pull/223) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v11.1.1 (Tue Aug 11 2026)

#### 🐛 Bug Fix

- Fix Logger#setLevel [#218](https://github.com/whotracksme/webextension-packages/pull/218) ([@philipp-classen](https://github.com/philipp-classen))
- job-scheduler: fix update of the flush timer [#221](https://github.com/whotracksme/webextension-packages/pull/221) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v11.1.0 (Mon Aug 10 2026)

#### 🚀 Enhancement

- wtm.popularity with activity [#219](https://github.com/whotracksme/webextension-packages/pull/219) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v11.0.2 (Sat Jul 18 2026)

#### 🐛 Bug Fix

- Fix: undo offscreen window size attributes [#217](https://github.com/whotracksme/webextension-packages/pull/217) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v11.0.1 (Wed Jul 08 2026)

#### 🐛 Bug Fix

- Improve detection of non-sharable domains [#216](https://github.com/whotracksme/webextension-packages/pull/216) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- (tests only) Fix for rare "Exceeded maximum steps (steps=1000)" [#215](https://github.com/whotracksme/webextension-packages/pull/215) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v11.0.0 (Tue Jun 23 2026)

#### 💥 Breaking Change

- Analogous to wtm.popularity, attach information on the adblocker state to tp_events: [#214](https://github.com/whotracksme/webextension-packages/pull/214) ([@philipp-classen](https://github.com/philipp-classen))

#### 📝 Documentation

- Add some missing tests for the changed double-fetch logic [#213](https://github.com/whotracksme/webextension-packages/pull/213) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v10.1.0 (Mon Jun 08 2026)

#### 🚀 Enhancement

- Add Qwant to the list of search engines [#212](https://github.com/whotracksme/webextension-packages/pull/212) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v10.0.0 (Wed Jun 03 2026)

#### 💥 Breaking Change

- page: improved double-fetch and add limited support for JSON-LD. [#209](https://github.com/whotracksme/webextension-packages/pull/209) ([@philipp-classen](https://github.com/philipp-classen))
- (refactor) extract shared error handling code [#209](https://github.com/whotracksme/webextension-packages/pull/209) ([@philipp-classen](https://github.com/philipp-classen))

#### 🐛 Bug Fix

- Workaround for Linkedom to detect the title in the <title> element [#211](https://github.com/whotracksme/webextension-packages/pull/211) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v9.0.2 (Wed Jun 03 2026)

#### 🐛 Bug Fix

- The old implemtention was overly aggressive in detecting page modifications. [#210](https://github.com/whotracksme/webextension-packages/pull/210) ([@philipp-classen](https://github.com/philipp-classen))
- Revert "Follow-up: experiment with sequentializing writes to work around a potential (#187)" [#208](https://github.com/whotracksme/webextension-packages/pull/208) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v9.0.1 (Wed Apr 29 2026)

#### 🐛 Bug Fix

- Update request reporting protocol version [#205](https://github.com/whotracksme/webextension-packages/pull/205) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v9.0.0 (Tue Apr 28 2026)

#### 💥 Breaking Change

- Request reporter: documentId based attribution [#197](https://github.com/whotracksme/webextension-packages/pull/197) ([@chrmod](https://github.com/chrmod))

#### 🐛 Bug Fix

- Cover another unicode edge case [#201](https://github.com/whotracksme/webextension-packages/pull/201) ([@philipp-classen](https://github.com/philipp-classen))
- Handle another rate situation where we could end with broken text: [#201](https://github.com/whotracksme/webextension-packages/pull/201) ([@philipp-classen](https://github.com/philipp-classen))
- Better support for unicode characters. The current fix is not exhaustive, [#201](https://github.com/whotracksme/webextension-packages/pull/201) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v8.0.2 (Mon Apr 27 2026)

#### 🐛 Bug Fix

- Guarantee deterministic key orders in messages with nested payloads [#200](https://github.com/whotracksme/webextension-packages/pull/200) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Refresh request-pipeline fixtures to 2026-04-23 Chromium recordings [#198](https://github.com/whotracksme/webextension-packages/pull/198) ([@chrmod](https://github.com/chrmod))

#### 📝 Documentation

- Fixed comment (session storage, not local storage) [#199](https://github.com/whotracksme/webextension-packages/pull/199) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v8.0.1 (Tue Apr 21 2026)

#### 🐛 Bug Fix

- Developer tooling for the request pipeline [#195](https://github.com/whotracksme/webextension-packages/pull/195) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v8.0.0 (Thu Apr 16 2026)

#### 💥 Breaking Change

- Popularity reporting and preparation for breakage detection [#193](https://github.com/whotracksme/webextension-packages/pull/193) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.12.3 (Mon Mar 30 2026)

#### ⚠️ Pushed to `main`

- Cleanup: also upgrade dependency in the main package.json ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.12.2 (Mon Mar 30 2026)

#### 🐛 Bug Fix

- Upgrade tldts-experimental: detect .bd domains [#191](https://github.com/whotracksme/webextension-packages/pull/191) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.12.1 (Tue Mar 10 2026)

#### 🐛 Bug Fix

- Fix doublefetch by removing the 'no-cors' option [#189](https://github.com/whotracksme/webextension-packages/pull/189) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.12.0 (Mon Mar 02 2026)

#### 🚀 Enhancement

- Increase request reporter version [#188](https://github.com/whotracksme/webextension-packages/pull/188) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.11.4 (Fri Feb 27 2026)

#### 🐛 Bug Fix

- Experiment: sequentialize writes to work around a Safari bug [#187](https://github.com/whotracksme/webextension-packages/pull/187) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.11.3 (Thu Feb 19 2026)

#### 🐛 Bug Fix

- Fixed: group write operation [#186](https://github.com/whotracksme/webextension-packages/pull/186) ([@philipp-classen](https://github.com/philipp-classen))
- Increase request reporter version [#184](https://github.com/whotracksme/webextension-packages/pull/184) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.11.2 (Tue Feb 17 2026)

#### 🐛 Bug Fix

- Fixed DNS resolution heuristic [#183](https://github.com/whotracksme/webextension-packages/pull/183) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.11.1 (Thu Feb 12 2026)

#### 🐛 Bug Fix

- Fixed regression: Safari setup for the request reporter was broken [#182](https://github.com/whotracksme/webextension-packages/pull/182) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.11.0 (Fri Feb 06 2026)

#### 🚀 Enhancement

- Fix request listeners setup [#179](https://github.com/whotracksme/webextension-packages/pull/179) ([@philipp-classen](https://github.com/philipp-classen))

#### 🐛 Bug Fix

- CI: fix npm publishing [#181](https://github.com/whotracksme/webextension-packages/pull/181) ([@chrmod](https://github.com/chrmod))
- Update release workflow for npm registry settings [#180](https://github.com/whotracksme/webextension-packages/pull/180) ([@chrmod](https://github.com/chrmod))

#### ⚠️ Pushed to `main`

- Nodejs update ([@chrmod](https://github.com/chrmod))
- Update repo name ([@chrmod](https://github.com/chrmod))
- Enable OIDC (intended to fix the NPM publishing errors) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.10.0 (Mon Dec 01 2025)

#### 🚀 Enhancement

- More robust detection of private networks for high traffic websites [#178](https://github.com/whotracksme/webextension-packages/pull/178) ([@philipp-classen](https://github.com/philipp-classen))

#### 🐛 Bug Fix

- Handle edge cases like "toString: null" fields [#176](https://github.com/whotracksme/webextension-packages/pull/176) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.9.0 (Mon Nov 10 2025)

#### 🚀 Enhancement

- Avoid conflicts between adblocker and temporary DNR overwrites [#177](https://github.com/whotracksme/webextension-packages/pull/177) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.8.0 (Wed Sep 24 2025)

#### 🚀 Enhancement

- Better error recovery in doublefetch [#170](https://github.com/whotracksme/webextension-packages/pull/170) ([@philipp-classen](https://github.com/philipp-classen))
- Clear jobScheduler queues faster [#173](https://github.com/whotracksme/webextension-packages/pull/173) ([@philipp-classen](https://github.com/philipp-classen))
- Tweak: if chrome.scripting.registerContentScripts is unable, [#171](https://github.com/whotracksme/webextension-packages/pull/171) ([@philipp-classen](https://github.com/philipp-classen))
- Only for consistency: use the local chrome object instead of the global [#171](https://github.com/whotracksme/webextension-packages/pull/171) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- debugging release errors: Enable more verbose logs for "auto shipit" [#175](https://github.com/whotracksme/webextension-packages/pull/175) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.7.2 (Thu Sep 18 2025)

#### 🐛 Bug Fix

- Update dependencies [#172](https://github.com/whotracksme/webextension-packages/pull/172) ([@philipp-classen](https://github.com/philipp-classen))
- Fixed: use logger instead of console [#168](https://github.com/whotracksme/webextension-packages/pull/168) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Remove unnecessary log [#169](https://github.com/whotracksme/webextension-packages/pull/169) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.7.1 (Mon Sep 15 2025)

#### 🐛 Bug Fix

- Fix: offscreen window size attributes [#167](https://github.com/whotracksme/webextension-packages/pull/167) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v7.7.0 (Tue Aug 26 2025)

#### 🚀 Enhancement

- "alive" signal: distinguish Brave from Chrome [#165](https://github.com/whotracksme/webextension-packages/pull/165) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.6.0 (Tue Aug 26 2025)

#### 🚀 Enhancement

- Mitigate midnight spike of anti-tracking signals [#166](https://github.com/whotracksme/webextension-packages/pull/166) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.5.0 (Tue Jul 29 2025)

#### 🚀 Enhancement

- Error recovery [#164](https://github.com/whotracksme/webextension-packages/pull/164) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.4.1 (Tue Jul 29 2025)

#### 🐛 Bug Fix

- Job scheduling: tweaked scheduling and misconfiguration detection [#163](https://github.com/whotracksme/webextension-packages/pull/163) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.4.0 (Tue Jul 01 2025)

#### 🚀 Enhancement

- Remove browserInfoProvider dependency [#162](https://github.com/whotracksme/webextension-packages/pull/162) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Uses the staging patterns for the example extension [#161](https://github.com/whotracksme/webextension-packages/pull/161) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.3.0 (Wed May 21 2025)

#### 🚀 Enhancement

- Added missing header overwrite in doublefetch [#160](https://github.com/whotracksme/webextension-packages/pull/160) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.2.0 (Mon May 19 2025)

#### 🚀 Enhancement

- Initial support for dynamic double-fetch [#158](https://github.com/whotracksme/webextension-packages/pull/158) ([@philipp-classen](https://github.com/philipp-classen) [@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.1.0 (Mon May 19 2025)

#### 🚀 Enhancement

- Support for filtering out redundant signals [#159](https://github.com/whotracksme/webextension-packages/pull/159) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v7.0.0 (Mon May 19 2025)

#### 💥 Breaking Change

- Navigational tracking detection [#148](https://github.com/whotracksme/webextension-packages/pull/148) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v6.3.2 (Tue May 06 2025)

#### 🐛 Bug Fix

- Upgrade Github actions [#157](https://github.com/whotracksme/webextension-packages/pull/157) ([@philipp-classen](https://github.com/philipp-classen))
- Update Linkedom [#156](https://github.com/whotracksme/webextension-packages/pull/156) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v6.3.1 (Wed Jan 29 2025)

#### 🐛 Bug Fix

- Fixed: TypeError: this.config is undefined [#155](https://github.com/whotracksme/webextension-packages/pull/155) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v6.3.0 (Wed Jan 29 2025)

#### 🚀 Enhancement

- URL analyzer tweak [#154](https://github.com/whotracksme/webextension-packages/pull/154) ([@philipp-classen](https://github.com/philipp-classen))

#### 🐛 Bug Fix

- Request: fix unload [#153](https://github.com/whotracksme/webextension-packages/pull/153) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v6.2.0 (Sun Jan 19 2025)

#### 🚀 Enhancement

- Added support for multi-step doublefetch. [#152](https://github.com/whotracksme/webextension-packages/pull/152) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v6.1.0 (Thu Jan 16 2025)

#### 🚀 Enhancement

- MV3 support for anonymousHttpGet [#151](https://github.com/whotracksme/webextension-packages/pull/151) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v6.0.0 (Wed Jan 15 2025)

#### 💥 Breaking Change

- Randomly delay sending of request reporter messages [#149](https://github.com/whotracksme/webextension-packages/pull/149) ([@philipp-classen](https://github.com/philipp-classen))

#### 🚀 Enhancement

- Improve title matching [#150](https://github.com/whotracksme/webextension-packages/pull/150) ([@philipp-classen](https://github.com/philipp-classen) [@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.2.2 (Wed Jan 15 2025)

#### 🐛 Bug Fix

- Better error handling if fetching public keys fails [#146](https://github.com/whotracksme/webextension-packages/pull/146) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.2.1 (Tue Dec 10 2024)

#### 🐛 Bug Fix

- Fix anti-tracking on Android [#147](https://github.com/whotracksme/webextension-packages/pull/147) ([@philipp-classen](https://github.com/philipp-classen))

#### 📝 Documentation

- Document sampling [#138](https://github.com/whotracksme/webextension-packages/pull/138) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.2.0 (Mon Dec 02 2024)

#### 🚀 Enhancement

- Add dry-run mode for anti-tracking [#142](https://github.com/whotracksme/webextension-packages/pull/142) ([@philipp-classen](https://github.com/philipp-classen) [@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- Request: search engine scenario [#143](https://github.com/whotracksme/webextension-packages/pull/143) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.38 (Fri Nov 22 2024)

#### 🐛 Bug Fix

- Update url classifier regexp [#140](https://github.com/whotracksme/webextension-packages/pull/140) ([@philipp-classen](https://github.com/philipp-classen))

#### 🏠 Internal

- Fixed errors when request reporter is not ready yet [#137](https://github.com/whotracksme/webextension-packages/pull/137) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.37 (Fri Nov 22 2024)

#### 🐛 Bug Fix

- Run compatibility checks before placeholder replacements in onBeforeRequest [#139](https://github.com/whotracksme/webextension-packages/pull/139) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.36 (Mon Nov 18 2024)

#### 🐛 Bug Fix

- Request: fix typo [#134](https://github.com/whotracksme/webextension-packages/pull/134) ([@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- Request: remove remote blocking configuration [#133](https://github.com/whotracksme/webextension-packages/pull/133) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.35 (Mon Nov 18 2024)

#### 🐛 Bug Fix

- Request: keys pipeline picks a random tokens if too many [#131](https://github.com/whotracksme/webextension-packages/pull/131) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.34 (Thu Nov 14 2024)

#### 🐛 Bug Fix

- Request: fix token telemetry cleanup [#130](https://github.com/whotracksme/webextension-packages/pull/130) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.33 (Tue Nov 12 2024)

#### 🐛 Bug Fix

- Request: ensure webRequest listeners are ready [#129](https://github.com/whotracksme/webextension-packages/pull/129) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.32 (Tue Nov 12 2024)

#### 🐛 Bug Fix

- Request reporter: simplify stats [#120](https://github.com/whotracksme/webextension-packages/pull/120) ([@chrmod](https://github.com/chrmod))
- Request reporting: remove redirect tagger [#126](https://github.com/whotracksme/webextension-packages/pull/126) ([@chrmod](https://github.com/chrmod))
- Reporting: fix pre-emptive unloading [#125](https://github.com/whotracksme/webextension-packages/pull/125) ([@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- Request: fix tests [#128](https://github.com/whotracksme/webextension-packages/pull/128) ([@chrmod](https://github.com/chrmod))
- Request: redirect tests [#127](https://github.com/whotracksme/webextension-packages/pull/127) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.31 (Fri Nov 08 2024)

#### 🐛 Bug Fix

- Request: fix firefox page store [#123](https://github.com/whotracksme/webextension-packages/pull/123) ([@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- Request: better snapshot tests [#124](https://github.com/whotracksme/webextension-packages/pull/124) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.30 (Thu Nov 07 2024)

#### 🐛 Bug Fix

- Request: simplify page store [#122](https://github.com/whotracksme/webextension-packages/pull/122) ([@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- Request: process webRequest in sync [#121](https://github.com/whotracksme/webextension-packages/pull/121) ([@chrmod](https://github.com/chrmod))
- Improved error handling of anti-tracking lazy initialization [#119](https://github.com/whotracksme/webextension-packages/pull/119) ([@philipp-classen](https://github.com/philipp-classen))
- Request reporter: remove pacemaker [#118](https://github.com/whotracksme/webextension-packages/pull/118) ([@chrmod](https://github.com/chrmod))
- Request reporter: remove Subject abstraction [#116](https://github.com/whotracksme/webextension-packages/pull/116) ([@chrmod](https://github.com/chrmod))
- Marker to keep the context around the 1ms delays [#117](https://github.com/whotracksme/webextension-packages/pull/117) ([@philipp-classen](https://github.com/philipp-classen))
- More snapshot tests [#115](https://github.com/whotracksme/webextension-packages/pull/115) ([@chrmod](https://github.com/chrmod))
- Remove dead code [#113](https://github.com/whotracksme/webextension-packages/pull/113) ([@chrmod](https://github.com/chrmod))
- Reorganise RequestMonitor file structure [#112](https://github.com/whotracksme/webextension-packages/pull/112) ([@chrmod](https://github.com/chrmod))
- Remove WebRequest Pipeline [#111](https://github.com/whotracksme/webextension-packages/pull/111) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.29 (Mon Nov 04 2024)

#### 🐛 Bug Fix

- Snapshot tests + keysv2 batching fix [#109](https://github.com/whotracksme/webextension-packages/pull/109) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.28 (Tue Oct 29 2024)

#### 🐛 Bug Fix

- Fix: page store tab active listener [#110](https://github.com/whotracksme/webextension-packages/pull/110) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.27 (Wed Oct 23 2024)

#### 🐛 Bug Fix

- Remove main_frame redirect detection [#108](https://github.com/whotracksme/webextension-packages/pull/108) ([@chrmod](https://github.com/chrmod))

#### 🏠 Internal

- webrequest-pipeline cleanup [#106](https://github.com/whotracksme/webextension-packages/pull/106) ([@chrmod](https://github.com/chrmod))
- PageStore cleanup [#105](https://github.com/whotracksme/webextension-packages/pull/105) ([@chrmod](https://github.com/chrmod))
- PageStore cleanup [#104](https://github.com/whotracksme/webextension-packages/pull/104) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.26 (Wed Oct 02 2024)

#### 🐛 Bug Fix

- Basic tp_events integration test [#103](https://github.com/whotracksme/webextension-packages/pull/103) ([@chrmod](https://github.com/chrmod))
- Preserve "openedFrom" information during redirects that are openend in a new tab. [#97](https://github.com/whotracksme/webextension-packages/pull/97) ([@philipp-classen](https://github.com/philipp-classen))
- Filter out uncommon URLs where the hostname is an IPv4 address. [#101](https://github.com/whotracksme/webextension-packages/pull/101) ([@philipp-classen](https://github.com/philipp-classen))
- Unit test: play pre-recorded events [#98](https://github.com/whotracksme/webextension-packages/pull/98) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.25 (Mon Sep 23 2024)

#### 🐛 Bug Fix

- The new tests assume Node 22. Also, upgrade to Ubuntu 24.04. [#100](https://github.com/whotracksme/webextension-packages/pull/100) ([@philipp-classen](https://github.com/philipp-classen))
- Fix page store persistance [#99](https://github.com/whotracksme/webextension-packages/pull/99) ([@chrmod](https://github.com/chrmod))
- Fix storage values [#99](https://github.com/whotracksme/webextension-packages/pull/99) ([@chrmod](https://github.com/chrmod))
- Basic unit test setup [#94](https://github.com/whotracksme/webextension-packages/pull/94) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.24 (Fri Sep 13 2024)

#### 🐛 Bug Fix

- When parsing JSON, we should no attempt to extract implicitly [#96](https://github.com/whotracksme/webextension-packages/pull/96) ([@philipp-classen](https://github.com/philipp-classen))
- Test fixed: lifted the unintended dependency on the LANG environment [#95](https://github.com/whotracksme/webextension-packages/pull/95) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.23 (Wed Sep 11 2024)

#### 🐛 Bug Fix

- New builtin: "trim" [#92](https://github.com/whotracksme/webextension-packages/pull/92) ([@philipp-classen](https://github.com/philipp-classen))
- Fix chrome example [#93](https://github.com/whotracksme/webextension-packages/pull/93) ([@chrmod](https://github.com/chrmod))
- Fixes a problem where the in-memory session could not be restored: [#90](https://github.com/whotracksme/webextension-packages/pull/90) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.22 (Wed Sep 04 2024)

#### 🐛 Bug Fix

- Update web-ext [#91](https://github.com/whotracksme/webextension-packages/pull/91) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.1.21 (Mon Aug 26 2024)

#### 🐛 Bug Fix

- Extend the list of public search engines [#89](https://github.com/whotracksme/webextension-packages/pull/89) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.20 (Thu Aug 01 2024)

#### 🐛 Bug Fix

- Support expansion for plain objects in deduplicator expressions [#86](https://github.com/whotracksme/webextension-packages/pull/86) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.19 (Thu Aug 01 2024)

#### 🐛 Bug Fix

- New builtin: filterExact [#87](https://github.com/whotracksme/webextension-packages/pull/87) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.1.18 (Thu Aug 01 2024)

#### 🐛 Bug Fix

- Abort if a transform rule is not well-formed [#88](https://github.com/whotracksme/webextension-packages/pull/88) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.17 (Mon Jul 08 2024)

#### 🐛 Bug Fix

- Reorganize the codebase [#85](https://github.com/whotracksme/webextension-packages/pull/85) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.0.16 (Mon Jun 10 2024)

#### 🐛 Bug Fix

- Better handling of situation where encoding gets broken after doublefetch [#84](https://github.com/whotracksme/webextension-packages/pull/84) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.15 (Tue Jun 04 2024)

#### 🐛 Bug Fix

- Improve the heuristics for double-fetch on pages where the [#83](https://github.com/whotracksme/webextension-packages/pull/83) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.14 (Thu May 16 2024)

#### 🐛 Bug Fix

- Clean up the handling of "ver" among messages. [#82](https://github.com/whotracksme/webextension-packages/pull/82) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.13 (Mon May 13 2024)

#### 🐛 Bug Fix

- Improves the pattern DSL: [#81](https://github.com/whotracksme/webextension-packages/pull/81) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.12 (Mon Apr 29 2024)

#### 🐛 Bug Fix

- Do not use sub-millisecond resolution for times. [#80](https://github.com/whotracksme/webextension-packages/pull/80) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.11 (Mon Apr 22 2024)

#### 🐛 Bug Fix

- Improve the heuristic that compares URLs before and after double-fetch. [#79](https://github.com/whotracksme/webextension-packages/pull/79) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.10 (Mon Apr 22 2024)

#### 🐛 Bug Fix

- reporting still had an overwrite of linkedom with an old version. [#78](https://github.com/whotracksme/webextension-packages/pull/78) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.9 (Fri Apr 12 2024)

#### 🐛 Bug Fix

- Fixed: do not depend on Array.toString for sorting Object.entries [#77](https://github.com/whotracksme/webextension-packages/pull/77) ([@philipp-classen](https://github.com/philipp-classen))
- * Rename "accumulator" argument in the builtins [#76](https://github.com/whotracksme/webextension-packages/pull/76) ([@philipp-classen](https://github.com/philipp-classen))
- Improvements to patterns and URL detection. Includes [#76](https://github.com/whotracksme/webextension-packages/pull/76) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.8 (Mon Apr 08 2024)

#### ⚠️ Pushed to `main`

- Request reporting ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v5.0.7 (Mon Mar 25 2024)

#### 🐛 Bug Fix

- Update to latest linkedom (fixes empty document.title) [#74](https://github.com/whotracksme/webextension-packages/pull/74) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.6 (Fri Mar 22 2024)

#### 🐛 Bug Fix

- Fixed: empty strings should also be treated as missing titles [#72](https://github.com/whotracksme/webextension-packages/pull/72) ([@philipp-classen](https://github.com/philipp-classen))
- Remove unused fields in the page structure analyzer [#73](https://github.com/whotracksme/webextension-packages/pull/73) ([@philipp-classen](https://github.com/philipp-classen))
- Enable linkedom caching. [#73](https://github.com/whotracksme/webextension-packages/pull/73) ([@philipp-classen](https://github.com/philipp-classen))
- Upgrade linkedom and pako [#73](https://github.com/whotracksme/webextension-packages/pull/73) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.5 (Mon Mar 18 2024)

#### 🐛 Bug Fix

- Improve static URL filtering [#71](https://github.com/whotracksme/webextension-packages/pull/71) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.4 (Wed Mar 13 2024)

#### 🐛 Bug Fix

- Fixed a regression with "auto" [#70](https://github.com/whotracksme/webextension-packages/pull/70) ([@philipp-classen](https://github.com/philipp-classen))
- Requests: backwards compatibility for telemetry messages [#69](https://github.com/whotracksme/webextension-packages/pull/69) ([@chrmod](https://github.com/chrmod))
- Improved alive messages [#68](https://github.com/whotracksme/webextension-packages/pull/68) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.3 (Wed Feb 14 2024)

#### 🐛 Bug Fix

- Improve sanitizers [#67](https://github.com/whotracksme/webextension-packages/pull/67) ([@philipp-classen](https://github.com/philipp-classen))
- Fixed missing redirects [#66](https://github.com/whotracksme/webextension-packages/pull/66) ([@philipp-classen](https://github.com/philipp-classen))
- Limit assumption about browser APIs [#65](https://github.com/whotracksme/webextension-packages/pull/65) ([@philipp-classen](https://github.com/philipp-classen))
- Reporting: fix example [#62](https://github.com/whotracksme/webextension-packages/pull/62) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.2 (Wed Feb 07 2024)

#### 🐛 Bug Fix

- Improve logging [#64](https://github.com/whotracksme/webextension-packages/pull/64) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.1 (Tue Feb 06 2024)

#### 🐛 Bug Fix

- Fixed: detect more types of opaque requests in doublefetch [#63](https://github.com/whotracksme/webextension-packages/pull/63) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v5.0.0 (Mon Feb 05 2024)

#### 💥 Breaking Change

- wtm.page messages [#61](https://github.com/whotracksme/webextension-packages/pull/61) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v4.0.6 (Wed Dec 13 2023)

#### 🐛 Bug Fix

- Fix compatibility list check [#60](https://github.com/whotracksme/webextension-packages/pull/60) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v4.0.5 (Tue Oct 10 2023)

#### 🐛 Bug Fix

- Fix stats leakage [#58](https://github.com/whotracksme/webextension-packages/pull/58) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v4.0.4 (Tue Oct 03 2023)

#### ⚠️ Pushed to `main`

- Fix type in oAuthDetector ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v4.0.3 (Tue Sep 19 2023)

#### 🐛 Bug Fix

- Naming consistency (request-reporter != url-reporter) [#57](https://github.com/whotracksme/webextension-packages/pull/57) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v4.0.2 (Mon Sep 18 2023)

#### 🐛 Bug Fix

- Introduce new messages for MV3 anti-tracking. [#56](https://github.com/whotracksme/webextension-packages/pull/56) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v4.0.1 (Wed Sep 13 2023)

#### 🐛 Bug Fix

- Added "json" primitive to handle JSON data [#53](https://github.com/whotracksme/webextension-packages/pull/53) ([@philipp-classen](https://github.com/philipp-classen))
- Only warn once about missing listeners [#55](https://github.com/whotracksme/webextension-packages/pull/55) ([@philipp-classen](https://github.com/philipp-classen))
- fixed: unload should not throw if it called before the object is initialized [#54](https://github.com/whotracksme/webextension-packages/pull/54) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v4.0.0 (Tue Sep 05 2023)

#### 💥 Breaking Change

- Clean up `trackers-preview` and `prevent-serp-tracking` [#52](https://github.com/whotracksme/webextension-packages/pull/52) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v3.1.0 (Fri Sep 01 2023)

#### 🚀 Enhancement

- Cleanup [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- ChromeStorageMap check ttl on get [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- ChromeStorageMap stored in chrome.storage.session [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Bring back TempSet [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Backporting fixes from ghostery/common [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- WebRequestPipeline MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- CnameUnloak MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Remove SerializableMap [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Remove SerializableSet [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Await chrome storage maps and sets [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Cleanup and fix page-logger [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Remove DefaultMap [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Clean Firefox manifest for example extension [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- TokenTelemetry MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Reorganise token-telemetry [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- reorganise token checker [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- TokenDomain MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- TokenExaminer MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Replace TempSet with ChromeStorageSet [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- General purpose stored Map and Set [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- PageLogger MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- CookieContext MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Oauth-detector MV3 ready [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Expose time constants [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Encapsulate currentDay logic [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))
- Non persistant background for firefox example [#51](https://github.com/whotracksme/webextension-packages/pull/51) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v3.0.2 (Tue Aug 08 2023)

#### 🐛 Bug Fix

- Trackers preview: fix search results selector [#49](https://github.com/whotracksme/webextension-packages/pull/49) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v3.0.1 (Thu Aug 03 2023)

#### 🐛 Bug Fix

- Update auto [#48](https://github.com/whotracksme/webextension-packages/pull/48) ([@chrmod](https://github.com/chrmod))
- Fix reporting dependencies [#47](https://github.com/whotracksme/webextension-packages/pull/47) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v3.0.0 (Thu Aug 03 2023)

#### 💥 Breaking Change

- Import Anti-Tracking codebase [#44](https://github.com/whotracksme/webextension-packages/pull/44) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v2.1.7 (Tue Jul 18 2023)

#### 🐛 Bug Fix

- Update tldts to the latest version [#46](https://github.com/whotracksme/webextension-packages/pull/46) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v2.1.6 (Tue May 23 2023)

#### 🐛 Bug Fix

- Improve the heuristic to decide whether queries are safe to share [#45](https://github.com/whotracksme/webextension-packages/pull/45) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v2.1.5 (Fri Jan 27 2023)

#### 🐛 Bug Fix

- Fixed: caching keys didn't work since chrome.local doesn't support [#43](https://github.com/whotracksme/webextension-packages/pull/43) ([@philipp-classen](https://github.com/philipp-classen))
- Support more search pages [#42](https://github.com/whotracksme/webextension-packages/pull/42) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v2.1.4 (Wed Jan 11 2023)

#### ⚠️ Pushed to `main`

- Fix trackers-preview iframe styling ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v2.1.3 (Mon Jan 09 2023)

#### 🐛 Bug Fix

- Improve the test suite runner ("." should not match any char and [#41](https://github.com/whotracksme/webextension-packages/pull/41) ([@philipp-classen](https://github.com/philipp-classen))
- Update the comment in ProxiedHttp [#39](https://github.com/whotracksme/webextension-packages/pull/39) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v2.1.2 (Wed Dec 14 2022)

#### 🐛 Bug Fix

- Trackers Preview: fix import of pre-generated data [#40](https://github.com/whotracksme/webextension-packages/pull/40) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v2.1.1 (Thu Dec 08 2022)

#### 🐛 Bug Fix

- Adds functional tests, including optionally running external test [#38](https://github.com/whotracksme/webextension-packages/pull/38) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v2.1.0 (Thu Dec 01 2022)

#### 🚀 Enhancement

- Backport 0.4 changes [#37](https://github.com/whotracksme/webextension-packages/pull/37) ([@chrmod](https://github.com/chrmod) [@smalluban](https://github.com/smalluban))

#### 🐛 Bug Fix

- Fix trackers-preview iframe UI [#35](https://github.com/whotracksme/webextension-packages/pull/35) ([@smalluban](https://github.com/smalluban))

#### Authors: 2

- Dominik Lubański ([@smalluban](https://github.com/smalluban))
- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v2.0.1 (Thu Dec 01 2022)

#### 🐛 Bug Fix

- Fixed: URL#protocol ends with trailing colon [#36](https://github.com/whotracksme/webextension-packages/pull/36) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v2.0.0 (Thu Nov 17 2022)

#### 💥 Breaking Change

- Integrate reporting in Ghostery (Manifest V3) [#31](https://github.com/whotracksme/webextension-packages/pull/31) ([@philipp-classen](https://github.com/philipp-classen))

#### 🐛 Bug Fix

- Update README.md [#34](https://github.com/whotracksme/webextension-packages/pull/34) ([@chrmod](https://github.com/chrmod))

#### Authors: 2

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v1.0.0 (Wed Nov 16 2022)

#### 💥 Breaking Change

- Integrate reporting in Ghostery (Manifest V3) [#31](https://github.com/whotracksme/webextension-packages/pull/31) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v0.4.8 (Wed Nov 16 2022)

#### 🐛 Bug Fix

- Use native fetch [#28](https://github.com/whotracksme/webextension-packages/pull/28) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v0.4.7 (Wed Nov 16 2022)

#### 🐛 Bug Fix

- Fix regression in the Github release hook [#33](https://github.com/whotracksme/webextension-packages/pull/33) ([@philipp-classen](https://github.com/philipp-classen))
- Avoid parsing the trackers-preview-data on each startup. Instead ship [#30](https://github.com/whotracksme/webextension-packages/pull/30) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v0.4.6 (Tue Nov 15 2022)

#### 🐛 Bug Fix

- Add dependencies of reporting [#32](https://github.com/whotracksme/webextension-packages/pull/32) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v0.4.5 (Fri Oct 14 2022)

#### 🐛 Bug Fix

- Show errors when rendering the tracker preview [#29](https://github.com/whotracksme/webextension-packages/pull/29) ([@philipp-classen](https://github.com/philipp-classen))

#### Authors: 1

- Philipp Claßen ([@philipp-classen](https://github.com/philipp-classen))

---

# v0.4.4 (Thu Oct 13 2022)

#### 🐛 Bug Fix

- Remove dexie [#27](https://github.com/whotracksme/webextension-packages/pull/27) ([@chrmod](https://github.com/chrmod))
- Improve the storage key prefixes [#27](https://github.com/whotracksme/webextension-packages/pull/27) ([@chrmod](https://github.com/chrmod))
- Decuple code and competences of anonymouse-credentials and reporting [#27](https://github.com/whotracksme/webextension-packages/pull/27) ([@chrmod](https://github.com/chrmod))
- New package: reporting [#27](https://github.com/whotracksme/webextension-packages/pull/27) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v0.4.3 (Fri Sep 02 2022)

#### 🐛 Bug Fix

- Remove unused dependencies [#26](https://github.com/whotracksme/webextension-packages/pull/26) ([@smalluban](https://github.com/smalluban))

#### ⚠️ Pushed to `main`

- [trackers-preview] remove unused `setupCtx` ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.4.2 (Thu Sep 01 2022)

#### ⚠️ Pushed to `main`

- Merge branch 'main' of github.com:whotracksme/webextension-packages ([@smalluban](https://github.com/smalluban))
- Fix google search result anchor selector ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.4.1 (Thu Sep 01 2022)

#### ⚠️ Pushed to `main`

- Move height observer back to the trackers-preview package ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.4.0 (Thu Sep 01 2022)

#### 🚀 Enhancement

- Remove ui from the trackers-preview package [#25](https://github.com/whotracksme/webextension-packages/pull/25) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.3.2 (Fri Jul 15 2022)

#### ⚠️ Pushed to `main`

- Update ghostery/ui ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.3.1 (Mon May 16 2022)

#### 🐛 Bug Fix

- Update ghostery UI [#24](https://github.com/whotracksme/webextension-packages/pull/24) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.3.0 (Mon May 16 2022)

#### 🚀 Enhancement

- Move out the ui and use bare imports [#23](https://github.com/whotracksme/webextension-packages/pull/23) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.2.6 (Thu Apr 07 2022)

#### ⚠️ Pushed to `main`

- Force push trackers preview data to npm package ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.2.5 (Wed Apr 06 2022)

#### 🐛 Bug Fix

- Use new source for trackers-preview data [#22](https://github.com/whotracksme/webextension-packages/pull/22) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.2.4 (Tue Apr 05 2022)

#### 🐛 Bug Fix

- fix: account for message.data any type [#20](https://github.com/whotracksme/webextension-packages/pull/20) ([@chris-perts](https://github.com/chris-perts))

#### Authors: 1

- [@chris-perts](https://github.com/chris-perts)

---

# v0.2.3 (Tue Apr 05 2022)

#### 🐛 Bug Fix

- Add missing dexie dependency [#21](https://github.com/whotracksme/webextension-packages/pull/21) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.2.2 (Fri Apr 01 2022)

#### 🐛 Bug Fix

- New package: anonymous-communication [#18](https://github.com/whotracksme/webextension-packages/pull/18) ([@chrmod](https://github.com/chrmod))

#### Authors: 1

- Krzysztof Modras ([@chrmod](https://github.com/chrmod))

---

# v0.2.1 (Mon Mar 21 2022)

#### 🐛 Bug Fix

- Close popup when user clicks on a link [#17](https://github.com/whotracksme/webextension-packages/pull/17) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.2.0 (Thu Mar 03 2022)

#### 🚀 Enhancement

- Add support for mobile Firefox old layout for google [#14](https://github.com/whotracksme/webextension-packages/pull/14) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.1.5 (Wed Feb 23 2022)

#### 🐛 Bug Fix

- Use relative paths for vite support [#12](https://github.com/whotracksme/webextension-packages/pull/12) ([@smalluban](https://github.com/smalluban))

#### Authors: 1

- Dominik Lubański ([@smalluban](https://github.com/smalluban))

---

# v0.1.1 (Wed Feb 23 2022)

#### 🐛 Bug Fix

- Release automation [#13](https://github.com/whotracksme/webextension-packages/pull/13) ([@chrmod](https://github.com/chrmod))
- Add eslint & prettier [#11](https://github.com/whotracksme/webextension-packages/pull/11) ([@smalluban](https://github.com/smalluban))
- Update components for hybrids v7 [#8](https://github.com/whotracksme/webextension-packages/pull/8) ([@smalluban](https://github.com/smalluban))
- Version bump ([@chrmod](https://github.com/chrmod))
- Add option to disable trackers preview from the iframe directly [#7](https://github.com/whotracksme/webextension-packages/pull/7) ([@smalluban](https://github.com/smalluban))

#### Authors: 2

- Dominik Lubański ([@smalluban](https://github.com/smalluban))
- Krzysztof Modras ([@chrmod](https://github.com/chrmod))
