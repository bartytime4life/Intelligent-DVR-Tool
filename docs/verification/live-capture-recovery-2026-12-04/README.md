# Live AI capture recovery and freshness

December 4, 2026 · Generated frames, clocks and browser webcam

The browser's live-AI loop retried null/failed captures indefinitely and awaited
an unresolved capture without a page deadline. Its active state could outlive the
service's frame lease. Capture timestamps were taken after encoding, allowing
a slow capture to appear fresh and dating its observations too late.

[Operator guide](../../live-detection.md) ·
[Client controller](../../../src/live-ai.mjs) ·
[Unit regressions](../../../tests/live-ai.test.mjs) ·
[Browser cases](../../../tests/browser/live-ai-status.spec.mjs)

## Reproduced baseline

The client baseline is
[29712334ed768da953093f568a98bb27f33cf0c5](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/29712334ed768da953093f568a98bb27f33cf0c5).
The regression-only commit
[353f24e9fd70a134775a6ba47134b42b91122848](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/353f24e9fd70a134775a6ba47134b42b91122848)
changes tests only.
[Ubuntu](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47280811578/job/144865673574)
and
[Windows](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47280811578/job/144865673217)
each ran 702 frontend tests: 697 passed and five failed. Missing/null captures,
capture errors, unresolved capture and renewed-then-lost frames did not end the
active state; a simulated two-second encode incorrectly set its result time to
2000 instead of capture-start 0. The existing late-start/explicit-restart behavior
remained passing.

## Corrected contract

- Wait at most 15 seconds for a new page capture after readiness or the previous
  available image, retaining one deadline across null/error retries.
- Apply the wait to unresolved capture promises too. On expiry end this page's
  AI run, clear its current result and request Stop for the accepted session ID.
  Keep preview and prior observations; restart remains explicit.
- Ignore late capture completions. Cancellation and generation checks prevent
  an old timer or result from affecting a newer run.
- Record monotonic and wall capture-start timestamps before encoding. Existing
  1.5-second box/count freshness includes encoding and response time.
- Keep the in-flight request deadlines, backend 15-second lease, 15-minute
  session ceiling and existing review limits unchanged.

Seven unit cases cover null/error input, unresolved/late capture, encode age,
renewal by a fresh image, cancellation/restart isolation and a readiness callback
that stops/restarts before the old loop begins. The loop checks its epoch before
accessing a session, so that callback cannot open a retired capture loop. Controlled clocks
exercise the time boundaries; real short timers check a never-settling promise.
The restart-timer case isolates epochs from host scheduling with a steady clock.

Two browser cases at 1440 px and 390 px use Chromium's generated webcam and
mocked local-AI replies. They remove capture availability while preserving the
live preview track, advance the page clock, assert the error/Start control,
retained review and no overflow, then restore capture and explicitly restart.
Restoring a picture alone cannot send frames. Generated screenshots are retained
by CI under qa-local/live-capture-recovery; they are not physical-camera evidence.

## Focused browser checks

The [scoped browser workflow](../../../.github/workflows/live-ai-browser.yml)
runs live setup, status and retained-review suites for relevant source/test
changes. It uses the same Ubuntu 24.04, Node 22 and pinned Playwright 1.56.1
configuration as the full browser workflow, with read-only repository permission.
The complete existing browser workflow remains in place.

~~~bash
node --test tests/live-ai.test.mjs
npx playwright test --config=playwright.facility.config.mjs live-ai-status.spec.mjs live-ai-catalogue.spec.mjs live-review-retention.spec.mjs
~~~

Use the prepared Node/browser test environment. Final source and unit/browser
CI results are linked from the associated pull request. The original failing
baseline remains separate evidence. This branch also includes merged PR #137
without changing its JSON-opening guard.

Page timers are subject to browser suspension. Timing out cannot interrupt
native browser encoding; any later result is ignored, and no automatic retry or
AI restart follows expiry. Unconfirmed Stop requests retain the service's
existing lease fallback. No worker, model/rule algorithm, dependency pin,
backend limit or frozen inference/journal/supervision/scheduler/profiling source
was changed. Generated checks do not establish recognition accuracy, physical
camera endurance, CUDA execution, installed-host behavior or capacity.
