# Five-camera pilot acceptance scorer

The prototype runs the merged worksheet checker and calculates numeric gates from a generated campaign. The sample receipt reports PASS for all four installed load and endurance scopes and both optional virtual replay scopes. **Owner acceptance and physical acceptance stay HOLD.**

The offline entry point uses the repository’s [worksheet checker](Evidence-format.md) and records the SHA-256 digests of the checker and scorer source. It calculates gates using deterministic generated fixtures. The browser recovery worksheet and physical trial evidence have separate procedures.

## Run the generated controls

From the repository root, use Python 3.12 and the standard library. Use fresh output paths.

```bash
python -m unittest discover -s tests -p 'test_pilot_score.py'
python -m scripts.generate_pilot_score_fixture --output generated-pass
python -m edge.pilot_score --input generated-pass --output receipt-pass.json
```

On Windows use the same commands, or replace `python` with `py -3.12`. Exit 0 means both generated numeric summaries passed. Exit 1 means a summary is FAIL or HOLD. Exit 2 means invalid invocation or an unavailable output path. The commands operate offline and use generated files.

## Read the receipt

| Level | What it reports |
|---|---|
| Worksheet consistency | The merged output for the four CSVs in each scope. An INCOMPLETE or INVALID packet suppresses numeric scoring for that scope. Measurements.csv dispositions are retained in the checker counts. The scorer derives its own values. |
| Installed numeric scopes | A 2 h load and 24 h endurance scope for each of Ubuntu and Windows, with CAM-01 through CAM-05 in every scope. Each camera is scored separately. The summary keeps any measured failure visible. |
| Optional replay scopes | Ubuntu 120 s and 600 s generated five-source CUDA replay profiles. Each uses four simulated CUDA worker sessions. These scores stay independent of installed results. |
| Owner and physical acceptance | Both always HOLD. Stages A/B workflow checks, real source and truth provenance, installed-kit and hardware identity, operator review/export, and power-loss durability await separate evidence or review. |

PASS denotes a threshold met with the supplied generated evidence. FAIL denotes a measured miss or a reconciled accounting conflict. HOLD includes missing values, missing scope, insufficient denominators and unavailable scoring due to unusable input. N/A identifies deliberately out-of-scope drills. Failed measures take precedence over held measures in scope and campaign rollups. One camera's success cannot offset another camera's failure.

## What is measured

| Gate | Calculation and scope |
|---|---|
| OEM recording | Use a common scheduled wall-clock window and five distinct OEM channel aliases. Union strictly decoded, hash-matching playable intervals inside the schedule. Use the intersection of the five unions to quantify simultaneous playback. For each camera report steady and full wall-clock coverage. Exclude only fixed, bound link-drill windows for the affected camera. Steady coverage must be at least 99.9%, with no unexplained gap longer than 2 s. Finalized expected files must be present, playable and hash-matched, with file rotation in endurance. |
| Source-to-archive loss | Use an independently counted source denominator and archive count for the same declared interval. Require at most 0.5% loss per camera. Score the unaffected cameras during link drills against their fault-window recording and frame counters. |
| Detection, tracking and false alerts | Recompute precision, recall, IDF1, ID switches per 100 tracks and false alerts per negative hour. Retain separate daylight and low-light sample counts. Minimums are 100 visible truth boxes, 20 labeled tracks and 600 negative seconds per camera for detection. The alert gate uses 3,600 negative seconds per camera. Missing detections at scheduled opportunities count against recall. Report supplied MOTA, HOTA, misses and ID counts by stratum. The generator supplies fictitious counts and markers for the held-out, blind-label and pinned evaluator methods. |
| Rotating live AI | Validate half-open session intervals, explicit stops, the 900 s ceiling, at most two concurrent AI sessions and at most one CUDA-backed tile. Retain actual selected backend in the generated inputs. Check every camera has normal-motion and separate high-motion observations. In each observed fixed 60 s high-motion window, require at least 97% returned per submitted and at most 2% busy drops per eligible attempt. Report motion skips and errors separately. The live-off baseline must be free of sessions. |
| Replay reconciliation and scheduling | Join the frozen worksheet ledger to a separate intake counter and key ledger by scope, alias, sequence and generation. Compare capture times, category totals, observed two-per-second cadence, and steady/drain boundaries. Keep pre-admission rejects separate. Require at most 2% replacements, at least 97% in-window commits, and at least 95% parent returns within 1 s over **all admitted offers**. A drain return can meet its own 1 s deadline within the drain cutoff. It stays outside the steady throughput numerator and steady percentiles. No unexplained delta or source/worker errors can pass. |
| Durable latency | Compute nearest-rank p50, p95 and p99 using capture to successful in-window parent return, with p95 at most 750 ms. Report worker time separately. For the declared disposable consumer sample, use capture to durable write with p95 at most 2 s and report write-to-ack latency. Every selected sample must have both boundaries. Manual UI event handling needs a separate check. |
| Recovery | Score three generated 30 s link faults per load scope, using loss indication, time to playback for auto-retry or explicit reconnect, next verified copy, and first successful analysis. Check separate companion restart outcomes under Linux and Windows. The virtual journal drill reports supplied restart, unread-ID, deduplication and acknowledgment assertions separately from latency. |
| RTX 5080 and host | Use a timestamped 5 s sample grid. Require p95 GPU compute, VRAM and CPU at or below 80%, peak GPU temperature below 85°C, minimum available RAM and free recording space at or above 20%, and last-hour median RSS within 10% of the first stable hour. A recorded OOM, sustained throttling, growing backlog or I/O error fails the gate. The generated time grid begins after warm-up. |

Threshold comparisons use integer timestamps and exact rational arithmetic. In the JSON, a ratio object is numerator divided by denominator. Divide basis-point values by 100 for a percentage. The prototype uses half-open scheduled recording and replay intervals, treats a parent return at the replay stop as drain, and binds drain success to an explicit cutoff. It does not round the measured value before comparison.

## Negative controls

Run the same generation/scoring pair with `--case camera-gap` in the generation command and fresh paths, or use one of the other cases below. The unit test command runs these controls and tests exact boundaries, overlapping segments, bad worksheets, byte binding, report overwrite protection and privacy redaction.

| `--case` | Expected generated result |
|---|---|
| `camera-gap` | Ubuntu load CAM-03 FAIL on a four-second unexplained gap. Worksheet remains CONSISTENT. |
| `missing-os` | Installed numeric summary HOLD with both Windows scopes missing. |
| `offer-key-swap` | Replay CAM-03 FAIL on independent key reconciliation despite an accounting delta of zero. |
| `slow-return` | Replay CAM-04 FAIL for both p95 parent return and the all-offer deadline. |
| `missing-consumer` | Replay CAM-02 durable-consumer gate HOLD. Parent latency still scores. |
| `too-many-live` | Windows load FAIL when three live sessions overlap. |
| `bad-worksheet` | Duplicate replay offer fails the upstream worksheet check. Numeric replay scoring is held for that scope. |

## Evidence contract and privacy

Each fixed scope folder has the unchanged four CSV headers. `Scoring-evidence.json` contains generated intervals, counters and evidence assertions. In the two replay scopes `Independent-offers.json` supplies the upstream admission count, independent per-offer identities and capture times, the monotonic bounds, and the expected consumer sample keys. In the fixture the independent table and the worksheet share a deterministic scenario. A future field exporter must obtain the independent table from acquisition/admission instrumentation, before reconstructing the worksheet from terminal states. Deriving that table from the same final ledger would defeat reconciliation.

Inputs are bound by SHA-256. The worksheet files used for scoring are reread and compared with the checker's digests. The receipt shows fixed aliases, stage and OS scope, aggregate counts, gate reasons, row/column locations from the checker, thresholds, and input and code hashes. It excludes raw times, input paths, media, camera endpoints, credentials, journal-instance strings and worksheet free text. The scorer opens only the declared worksheet and JSON files in the generated campaign and never follows evidence links. Hashes identify input bytes, with no claim about who created or signed them.

The prototype uses sidecar assertions to exercise decoder verification, evaluator input, hardware identity, sample provenance and restart behavior. It does not decode or hash private media, inspect actual installed headroom, authenticate approvals, or run the field exporter. No camera, model, service or installed software participates in this prototype.

## Field-evidence boundary

The generated marker identifies a fixture format and does not authenticate provenance. Field adapters, independent acquisition data, reviewer decisions and physical trials remain required for field acceptance. Keep field packets on the [existing worksheet path](Evidence-format.md).
