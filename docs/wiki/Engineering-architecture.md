# 01 · System architecture

[Engineering manual](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Home) · [Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Evidence](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## Execution domains

```mermaid
flowchart TD
  UI["React workspace"] -->|"Explicit recording job"| API["Python loopback service"]
  API --> CPU["Isolated analysis worker"]
  UI -->|"Start AI; displayed frames"| LIVE["Bounded live worker"]
  UI -->|"Measure selected clip"| POSE["Browser Holistic runtime"]
  CPU --> REVIEW["Source-matched human review"]
  LIVE --> REVIEW
  POSE --> REVIEW
  UI --> PLAN["Facility geometry workers"]
```

This is a responsibility map, not a deployment topology or a claim that all paths
run simultaneously. Recording detection runs in the local Python worker. The
optional Motion Lab runs MediaPipe Holistic in the browser. Facility workers
calculate planning geometry. The optional Ollama adapter routes explicitly
submitted questions; it does not replace the detector or validate evidence.

| Domain | Entry / implementation | Responsibility |
| --- | --- | --- |
| Workspace | [App.jsx](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/App.jsx), [GoalGuide.jsx](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/GoalGuide.jsx) | Navigation, shared review state, explicit task entry |
| Recording review | [RecognitionReview.jsx](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/RecognitionReview.jsx), [recognition.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/recognition.mjs) | Validate bundle, match original bytes, display samples |
| Local service | [local_service.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/local_service.py), [analysis_worker.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/analysis_worker.py) | Frozen inputs, bounded execution, cancellation, result publication |
| Detector / rules | [analyze.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/analyze.py), [model_profiles.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/model_profiles.py), [rules.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/rules.py) | Profile-bound decoding and sampled presence observations |
| Live processing | [live_analysis.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/live_analysis.py), [live_worker.py](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/live_worker.py) | Explicit per-camera sessions and temporary review candidates |
| Motion | [MotionLab.jsx](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/MotionLab.jsx), [local-holistic.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/local-holistic.mjs) | Local pose generation and review controls |
| Facility | [facility.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/facility.mjs), [facility-visibility-worker.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/facility-visibility-worker.mjs) | Plan validation and isolated geometry calculation |

## Recording analysis: ownership and handoff

```mermaid
sequenceDiagram
  participant U as Operator
  participant B as Browser
  participant S as Local service
  participant W as Worker
  U->>B: Select recording, model and rules
  B->>S: Explicit start
  S->>S: Validate and freeze inputs
  S->>W: Run bounded analysis
  W-->>S: Receipt, trace and review output
  S->>S: Verify before publication
  B->>S: Open completed result
  S-->>B: Bundle and matching source
  B->>B: Validate contract and source bytes
  U->>B: Review and explicitly send observations
```

A successful process exit is insufficient to publish a review. The service checks
output contracts and coverage; the browser independently validates the bundle
and source binding. A new file choice supersedes an older asynchronous opening,
even if the new file is rejected. A failed replacement must preserve the currently
loaded review. Leaving Recognition or hiding the page cancels pending openings.
See [review continuity](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details#review-continuity-and-recovery).

## Storage is split by owner

| Store | Holds | Preservation rule |
| --- | --- | --- |
| Browser memory / object URLs | Selected media, active review, unsent live observations | Session data; do not treat as durable storage |
| Browser localStorage | Review metadata, preferences, named facility plans | Origin/profile-specific; export before changing host or port |
| Browser IndexedDB | Explicit observation thumbnails and zone stills | Separate from JSON review exports |
| Service temporary directory | Frozen job inputs and result | Replaced by the next job or removed on graceful shutdown |
| Optional Linux state directory | Last job, checked metadata, diagnostics | One-job recovery, not a review database |
| OEM backup tree | Verified copies and private receipts/index | Separate from originals; no automatic deletion |
| LAN recorder directory | Captured segments | Bounded retention may delete completed or pending segments |

A checkout backup alone does not preserve browser data. Browser exports alone do
not preserve all images, models or service files. Follow [storage boundaries](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data#where-data-goes)
and [OEM backups](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) before migration.

## Design invariants

- Opening a workspace never starts a camera, recorder or inference job.
- A sample belongs to its exact recording bytes; transcoding creates a new source.
- Live candidates enter Events only after an explicit per-observation handoff.
- A plan is editable metadata; it does not configure a camera or prove visibility.
- A generated fixture can verify behavior but cannot qualify a device.

**Continue:** [full architecture reference](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data) · [local service](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service) · [security boundary](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary)

---

[Manual home](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Home) · [02 · Data contracts →](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-contracts)

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/engineering/architecture.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
