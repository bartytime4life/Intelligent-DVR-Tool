# Live AI lifetimes and bounded catalog reads

December 3, 2026 · Generated workers and temporary files

The live-AI service renewed its frame lease on status reads, admitted late frames
before the watchdog noticed expiry, and skipped the absolute session limit while
a frame was busy. It could also publish a reply after that limit or refuse a new
explicit start because expired sessions still occupied both slots. Labels/rules
were read in full before the existing size check, and a missing file escaped as
a filesystem exception instead of an actionable configuration error.

[Operator guide](../../live-detection.md) ·
[Service source](../../../edge/live_analysis.py) ·
[Regression cases](../../../tests/test_live_analysis.py)

## Reproduced baseline

The runtime baseline is
[7f1216b30b31934a46affcbd49910c008a12f47f](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/7f1216b30b31934a46affcbd49910c008a12f47f).
The regression-only commit
[41bf6729fbf418fb0e0a04c5e30cedd217d2a4e7](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/41bf6729fbf418fb0e0a04c5e30cedd217d2a4e7)
changes tests only.
[Ubuntu CI](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47212632114/job/144633786523)
ran 588 tests and reproduced all nine new cases: seven failures and two errors.
The oversized-read case observed an unbounded read request of -1, where only
limit + 1 bytes were needed. The missing-file case raised FileNotFoundError.
That failing run is counterexample evidence, not a passing candidate result.

## Corrected contract

| Boundary | Corrected behavior |
| --- | --- |
| Idle lease | Only an accepted frame arrival renews the lease after readiness. Status inspection does not extend it. Expired frames are refused before transfer. |
| Absolute lifetime | The 15-minute ceiling applies at request admission, before publishing a reply and on watchdog checks, including busy sessions. A late reply does not increment analyzed/observation/track totals. |
| Capacity | An explicit new start expires stale sessions before checking the two-session limit. Checking availability can release expired workers but starts no new work. |
| Catalog | Read at most limit + 1 bytes from an ordinary file, then verify the SHA-256 of those same bytes before parsing. Missing, unreadable or changed files produce CONFIG_CHANGED without exposing a private path or starting a worker. |
| Recovery | Expiry stops the existing worker through the normal cleanup path. Restart remains an explicit Start AI action. Earlier temporary observations remain available under the existing browser review policy. |

The lease starts at successful readiness before the first frame, then uses frame
arrival time, rather than reply completion time. In-flight frame deadlines still
bound transfer and reply; lease checks allow that existing in-flight operation,
while the absolute session ceiling applies during it. Background enforcement
runs on the existing half-second watchdog cadence, not a real-time guarantee.

## Repeat the checks

~~~bash
python -m unittest discover -s tests -p 'test_live_analysis.py'
python -m unittest discover -s tests -p 'test_*.py'
python scripts/check-docs.py
python scripts/build-wiki.py --check
~~~

Run in the repository's prepared Python 3.12 test environment. The associated
pull request links final source and full Windows/Ubuntu CI results; this record
retains the original failing counterexamples separately. The fix includes the
merged worksheet checker from PR #133 without changing its source or templates.

The nine new cases use fake workers, injected monotonic clocks and temporary
generated files. They do not start a physical camera or perform model inference.
The frozen inference, journal, supervision, scheduler and profiling files,
worker/model algorithms, configured limits, dependencies and hosting files are
unchanged. Physical quality, installed-host behavior and capacity retain their
separate acceptance gates.
