# 02 · Data contracts

[Engineering manual](../engineering-manual.md) · [Guide index](../README.md) · [Evidence](../verification/README.md)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## Keep the artifacts distinct

| Artifact | Contract / validator | Meaning |
| --- | --- | --- |
| Analyzer receipt | `intelligent-dvr.receipt.v1`; [analyzer](../../edge/analyze.py) | Processing provenance and sampled observations |
| Recognition bundle | `intelligent-dvr.recognition-review.v1`; [recognition.mjs](../../src/recognition.mjs) | Browser review input with source-bound samples |
| Evaluation | `intelligent-dvr.evaluation.v1`; [evaluation.py](../../edge/evaluation.py) | Metrics under an explicit annotation/coverage protocol |
| Kinescope attachment | `kinescope.review.v2`; [kinescope.mjs](../../src/kinescope.mjs) | Unsigned optional measurements for one exact clip |
| Pose field | `kinescope.pose.v1`; [kinescope-motion.mjs](../../src/kinescope-motion.mjs) | Twelve ordered image-space joints per sample |
| Motion summary | `kinescope.motion-report.v1`; [motion-summary.mjs](../../src/motion-summary.mjs) | Selected-range measurements with HOLD status |
| Context timeline | `intelligent-dvr.context-timeline.v10`; [context-timeline.mjs](../../src/context-timeline.mjs) | Joined, unsigned summary of one recording, one [recording analyzed in parts](../whole-recordings.md) or one [live camera](../live-timeline.md); export only ([guide](../context-timeline.md)) |
| Movement in parts | `intelligent-dvr.whole-movement.v1`; [whole-movement.mjs](../../src/whole-movement.mjs). Service manifest `intelligent-dvr.whole-recording.v2` | Per-part `movement.v1` records of one recording analyzed in parts, placed on its clock under the joined track numbers; parts left out carry a reason ([guide](../full-analysis.md)) |
| Picture health | `intelligent-dvr.picture-health.v1`; [picture-health.mjs](../../src/picture-health.mjs) | Numbers measured on small grey copies of sampled pictures of one recording; no pictures are kept ([guide](../picture-health.md)) |
| Sound | `intelligent-dvr.sound.v1`; [sound.py](../../edge/sound.py), [sound.mjs](../../src/sound.mjs) | Speech with machine-written words, listed sounds, loud moments and the time that was listened to, for one recording; no audio is kept and no speaker is named ([guide](../sound.md)) |
| Printed clock | `intelligent-dvr.printed-clock.v1`; [printed_clock.py](../../edge/printed_clock.py), [printed-clock.mjs](../../src/printed-clock.mjs) | Text read from the printed date and time at sampled moments of one recording; meaning, jumps and date order are fixed rules in the page, used only after a person confirms ([guide](../printed-clock.md)) |
| Trial worksheet | `intelligent-dvr.trial-worksheet.v1`; [trial.mjs](../../src/trial.mjs) | A sample of timeline entries, quiet stretches and unmeasured stretches of one recording, with the person's marks and notes and the counts report; no pictures; kept in this browser ([guide](../first-trial.md)) |
| Combined trial report | `intelligent-dvr.trial-set-report.v1`; [trial-set.mjs](../../src/trial-set.mjs) | Marks from 2 to 12 trial worksheets counted by kind of entry and by the person's label for each recording; a range only from 30 clear marks; export only ([guide](../first-trial.md#read-the-three-together)) |
| Saved timeline | `intelligent-dvr.saved-timeline.v1`; [saved-timeline.mjs](../../src/saved-timeline.mjs) | Results, areas, thresholds and per-person movement of one recording, re-validated on open and matched to the recording by fingerprint; no video or stills ([guide](../find-and-ask.md)) |
| Saved live timeline | `intelligent-dvr.saved-live-timeline.v1`; [saved-live.mjs](../../src/saved-live.mjs). Live picture health `intelligent-dvr.live-picture-health.v1`; [live-timeline.mjs](../../src/live-timeline.mjs) | Samples, rules met, gaps, sessions and picture-health numbers of one live camera, re-validated on open and read-only; `recording` is null and no picture is held ([guide](../live-timeline.md#save-and-reopen)) |
| Period | `intelligent-dvr.period.v1`; [period.mjs](../../src/period.mjs) | Two to four context timelines on one shared clock with per-camera offsets; entries carry their camera and are never joined across cameras; export only ([guide](../several-cameras.md)) |
| Recording report | `intelligent-dvr.recording-report.v1`; [chapters.mjs](../../src/chapters.mjs) | Chapters and key moments made by fixed rules from one context timeline; export only, no pictures ([guide](../chapters.md)) |
| Whole-recording run | `intelligent-dvr.whole-recording.v1`; [whole_recording.py](../../edge/whole_recording.py) · [recording-parts.mjs](../../src/recording-parts.mjs) | Private local manifest of the parts of one long recording and their results ([guide](../whole-recordings.md)) |
| Movement per track | `intelligent-dvr.movement.v1`; [movement.py](../../edge/movement.py) | Estimated joints and gaps for each person track of one analysis run ([guide](../person-movement.md)) |
| Playable copy | `intelligent-dvr.playback-copy.v1`; [playback_copy.py](../../edge/playback_copy.py) | Ties a viewing copy to its original; never analysis input ([guide](../recording-formats.md)) |
| Facility model | [facility.mjs](../../src/facility.mjs), [portable plan guide](../saved-facilities.md) | Validated planning geometry; preserve v2 features |

These are not interchangeable files. A Training Lab receipt is also a distinct
contract, not an analyzer bundle. Use its [dedicated validator](../../src/lab-receipt.mjs).

## Validation pipeline

```mermaid
flowchart TD
  INPUT["Explicit input"] --> BOUNDS["Size and shape limits"]
  BOUNDS --> FIELDS["Schema, types and finite values"]
  FIELDS --> BIND["Source and configuration binding"]
  BIND --> VALID["Validated internal representation"]
  VALID --> REVIEW["Human review"]
  BOUNDS -->|"Refuse"| KEEP["Retain prior valid state"]
  FIELDS -->|"Refuse"| KEEP
  BIND -->|"Refuse"| KEEP
```

Use the validator's returned representation. Do not pass unvalidated imported
objects directly to rendering, exports or calculations. Bind the loaded video
before applying sample boxes. Hash agreement identifies bytes, not authenticity,
annotation quality or chain of custody.

## Source binding and time

Recording source matching retains a 512 MiB ceiling and hashes in 4 MiB slices.
Worker-based hashing avoids holding the whole recording in one buffer; cancellation
must stop an obsolete opening. The [service reference](../local-analysis-service.md)
describes the fallback and its measurement context.

### Recording timing

Within the v1 review envelope, `decision_clock` distinguishes three cases.
The receipt and trace must agree.

| Value | Rules and tracks | Playback and event stills |
| --- | --- | --- |
| `source-pts-v1` | Use presentation timestamps relative to the first decoded video frame | Require a complete aligned timeline and confirmation of the presented picture |
| `nominal-unverified-v1` | Estimated index divided by metadata FPS | Approximate navigation only |
| Absent in historical results | Preserve original index-based decisions | A validated historical PyAV sample timeline can supply targets. Otherwise withhold boxes and stills |

[The analyzer](../../edge/analyze.py) stages bounded detection metadata before
applying rules and tracking. The 100,000-detection ceiling includes receipt-only
runs. An independent [decode pass](../../edge/media_coverage.py) checks alignment,
records the first PTS and rational time base, and derives sample starts and ends.
For each sample, subtract `source_start_pts` from `source_pts` before multiplying
by the time base. The exclusive end is the next **decoded** frame start, even
when the analyzer skips frames. The final frame requires a usable duration.
A partial frame cap skips this check. The 1,000-event cap now applies during
decision replay, so inference can finish before the result is limited to the
processed prefix. A capped prefix cannot authorize overlays.

New events bind directly to a zero-based frame index. The clock version and
index contribute to event identity. JSON and CSV exports keep issued rule time
and source time distinct. A full-file match identifies bytes only. In
[playback and capture](../../src/presented-frame.mjs) the player aims inside
the frame and waits for both seek completion and a matching compositor time.
The tolerance is at most five microseconds and never more than one quarter of
a known frame interval. A callback for an earlier seek cannot restore old boxes.
A timeout, missing browser support or manual playback leaves boxes hidden.
These checks cannot authenticate unsigned metadata or infer camera wall time.

### Reproduce the timing checks

Run with the pinned qualification dependencies and the repository browser test
environment. The native test uses a generated model and synthetic clips. The
browser tests use generated colored frames, including a variable-rate final frame.

```sh
python -m unittest discover -s tests -p "test_training_timing.py"
python -m unittest discover -s tests -p "test_replay_source_clock.py"
node --test tests/recognition.test.mjs tests/recognition-report.test.mjs tests/local-images.test.mjs
npx playwright test --config=playwright.facility.config.mjs recognition.spec.mjs recognition-transfer.spec.mjs review-workflow.spec.mjs
```

To isolate clock changes from detector changes, use
[the replay tool](../../scripts/replay-source-clock.py) with a validated legacy
YOLOX-S review. Supply the SHA-256 of that review from a trusted manifest.
The destination must be new. Keep all inputs and outputs on the approved host.

```sh
python scripts/replay-source-clock.py --video original.mp4 --review old-review.json --review-sha256 "$REVIEW_SHA256" --output new-replay.json
```

Replay uses the existing detections. A fresh model pass is a separate check.
For the paired 360-frame regression, compare frames 30 through 330 in steps
of 30 against independent decoded timestamps and pixels. Require all 22 within
one millisecond, first one-second dwell at frames 30 and 60 respectively, no
wrong overlays and a silent blank control. Check stills, queue reload, event
reopening and exports against each original sample. Field acceptance stays on
HOLD pending separate device qualification.

### Kinescope attachment

Kinescope attachment validation is deliberately narrower:

| Field / boundary | Accepted behavior |
| --- | --- |
| Declared model | `MediaPipe Holistic 0.5.1675471629` |
| Source | `local single clip`, matching lowercase 64-character SHA-256 |
| Metadata input | Up to 256 KiB; parser and file controls enforce their respective bounds |
| Duration | Positive, at most 12.01 s; differs from matched duration by at most 0.05 s |
| Samples | At most 145; exact parser count formula and nominal 12 Hz positions |
| Pose dimensions | Integer width/height from 64 through 16,384 |
| Pose points | Exactly 12 pairs or nulls per sample; integer pixels inside the image |
| Optional speech | Separate bounded text; may be withheld by timing/coverage checks |

For nominal sample count, the parser uses
`ceil((durationSeconds - 0.001) * 12 - 1e-10)`, not a general video frame count.
It recomputes movement windows and ignores imported summaries. See the
[exact parser](../../src/kinescope.mjs) and [pose validator](../../src/kinescope-motion.mjs)
when extending the format.

<details>
<summary><strong>Schema evolution: reviewer checklist</strong></summary>

- Identify every producer, validator, export and historical reader.
- Decide which absent fields mean unknown and which require rejection.
- Preserve `null` as unknown; never coerce it into a measured zero.
- Include wrong-source, truncated, nonfinite and boundary-size cases.
- Keep prior valid UI state after rejection or cancellation.
- Preserve old evidence; generate new outputs under new required fingerprints.

</details>

## Provenance is part of the interface

A useful evidence record names source revision, input class (generated or real),
environment, commands, observed outcomes and unresolved scope. Current evaluation
may require current tracker/rule fingerprints even when old review bundles remain
readable. Editing a historical trace fingerprint to make it pass would destroy
that distinction. See [tracking provenance](../tracking-evaluation.md#metric-provenance-and-reproducibility).

**Continue:** [recording coverage](../recording-coverage.md) · [recognition details](../recording-recognition.md) · [Kinescope](../kinescope.md)

---

[← 01 · System architecture](architecture.md) · [03 · Motion measurement →](motion.md)
