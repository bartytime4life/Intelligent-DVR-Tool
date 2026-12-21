# 02 · Data contracts

[Engineering manual](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Home) · [Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Evidence](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## Keep the artifacts distinct

| Artifact | Contract / validator | Meaning |
| --- | --- | --- |
| Analyzer receipt | `intelligent-dvr.receipt.v1`; [analyzer](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/analyze.py) | Processing provenance and sampled observations |
| Recognition bundle | `intelligent-dvr.recognition-review.v1`; [recognition.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/recognition.mjs) | Browser review input with source-bound samples |
| Evaluation | `intelligent-dvr.evaluation.v1`; [evaluation.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/evaluation.py) | Metrics under an explicit annotation/coverage protocol |
| Kinescope attachment | `kinescope.review.v2`; [kinescope.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/kinescope.mjs) | Unsigned optional measurements for one exact clip |
| Pose field | `kinescope.pose.v1`; [kinescope-motion.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/kinescope-motion.mjs) | Twelve ordered image-space joints per sample |
| Motion summary | `kinescope.motion-report.v1`; [motion-summary.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/motion-summary.mjs) | Selected-range measurements with HOLD status |
| Facility model | [facility.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/facility.mjs), [portable plan guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Saved-facilities) | Validated planning geometry; preserve v2 features |

These are not interchangeable files. A Training Lab receipt is also a distinct
contract, not an analyzer bundle. Use its [dedicated validator](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/lab-receipt.mjs).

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
must stop an obsolete opening. The [service reference](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service)
describes the fallback and its measurement context.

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
[exact parser](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/kinescope.mjs) and [pose validator](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/kinescope-motion.mjs)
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
that distinction. See [tracking provenance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation#metric-provenance-and-reproducibility).

**Continue:** [recording coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage) · [recognition details](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details) · [Kinescope](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope)

---

[← 01 · System architecture](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-architecture) · [03 · Motion measurement →](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-motion)

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/engineering/contracts.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
