# Research → real data → defensible features

Research review: **December 21, 2026**. Implementation baseline: `490442fe82ae576176555986b0a3085dfda0d9e6`.

This is an engineering research plan, not a benchmark result. No datasets or model weights were downloaded and no new real-footage experiments were run for this review. Public datasets establish repeatable comparisons; consented recordings and measurements from the intended installation establish whether the application works there.

## What to build next

Prioritize **dataset provenance and evaluation adapters**, then a **small private capture pilot**, then **measured performance**. Keep the existing detector and measurement implementation as a frozen baseline before comparing new models. Training a larger model first would leave us unable to explain whether it improved the product.

```mermaid
flowchart TD
  SOURCE["Dataset or consented capture"] --> RIGHTS["Rights and provenance record"]
  RIGHTS --> SPLIT["Independent development and test groups"]
  SPLIT --> LABEL["Human labels and quality review"]
  LABEL --> BASE["Frozen current baseline"]
  LABEL --> CANDIDATE["Versioned candidate"]
  BASE --> COMPARE["Paired accuracy and resource report"]
  CANDIDATE --> COMPARE
  COMPARE --> DECISION["Accept, revise or withhold claim"]
```

## Research map

The metrics and experiments below are **proposed protocols**, not claims made by the cited sources or features already implemented.

| Project track | Evidence to use | Experiment and decision | Existing project entry point |
| --- | --- | --- | --- |
| Object detection | COCO plus separately labeled local clips | Report class-specific precision/recall and AP, small-object errors, false alarms per hour and processing latency. Freeze thresholds before held-out evaluation. | [Offline evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation) |
| Anonymous tracking | MOT17 and local crossing/occlusion sequences | Compare HOTA/IDF1, identity switches, fragmentation and coverage with a pinned TrackEval adapter. Preserve anonymous track IDs. | [Tracking evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation) |
| Body landmarks and motion | COCO-WholeBody plus consented footage with independent image-point labels | Landmark error, visibility failures, interval coverage, angle error and path error; stratify by camera view, blur and joint size. | [Motion engineering](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-motion), [multi-angle review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Multi-angle-review) |
| Optical flow | KITTI Flow 2015 plus stationary-camera local controls | Endpoint error on valid labeled pixels and outlier rate; separately test camera shake, illumination changes and occlusions. | [Algorithms](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Science-and-algorithms) |
| Visual speech and taught phrases | Authorized speaker recordings; assess available official speech datasets before acquisition | Speaker/session-disjoint tests, word error rate, phrase confusion and false speech on silence. Include rejected inputs in coverage reporting. | [Kinescope companion](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tools/kinescope/README.md) |
| Consented enrollment | Private volunteers who explicitly enroll, with separate unknown-person controls | False matches, false nonmatches, enrollment failures and threshold sensitivity; no cross-camera identity expansion. | [Person enrollment](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-enrollment) |
| Enhancement | Original clean captures with controlled degradations, then real low-light captures | Paired fidelity where a reference exists; downstream detection changes and invented-detail review. Never replace the source recording. | [Enhancement comparison](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Enhancement-comparison) |
| Camera and recorder integration | Authorized device streams and known recorded intervals | Decode, timestamp continuity, reconnect, recording completeness, retrieval and playback compatibility on each device/firmware. | [Camera sources](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources), [XProtect](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Milestone-XProtect), [OEM acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-field-acceptance) |
| Facility geometry | Measured calibration board, surveyed distances and held-out check points | Reprojection error, distance error and actual target visibility; keep map context separate from survey measurements. | [Planar calibration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Planar-calibration) |
| GPU and camera capacity | Repeated runs on each actual target machine and stream configuration | Decode/inference/end-to-end latency, frame age, drops, memory and endurance; qualify increasing load in stages. | [GPU planning](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/GPU-planning), [100-camera plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/100-camera-plan) |
| Review UX and visual effects | Instrumented tasks and user observations on real exports | Task completion, wrong-source selection, export errors, motion preference, keyboard access and narrow-screen usability. | [Facility study kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-study-kit), [visual experience](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-experience) |
| Local question routing | Curated questions with expected routes and refusal/unknown cases | Route accuracy, unsupported-answer rate and time-to-source; retain deterministic measurement answers. | [Kinescope](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) |

## Dataset and model decisions

### Detection and tracking

[COCO terms](https://cocodataset.org/dataset/termsofuse.htm) distinguish CC BY 4.0 annotations from images owned by their original copyright holders and subject to Flickr terms. Do not label the whole download as unrestricted commercial material. Record image rights and intended use before acquisition or redistribution.

The [official MOT17 archive](https://motchallenge.net/data/MOT17/) now states that online submissions and evaluation are closed. Its training listing repeats the same seven scenes for three detector variants: those are not 21 independent scenes. Group by underlying scene when splitting data. Confirm applicable dataset terms before acquisition; this review did not establish a blanket redistribution license.

[TrackEval](https://github.com/JonathonLuiten/TrackEval) is the reference comparison candidate. Pin its revision and format/ignore-region conventions. Our tracker is named `bytetrack-style-iou-kalman-v3`; do not substitute published canonical ByteTrack scores for measurements of this implementation. First establish conversion parity on small hand-checked sequences, then run real data. Keep public-detection and private-detection protocols distinct.

### Body measurements and observable movement

[COCO-WholeBody](https://github.com/jin-s13/COCO-WholeBody) supplies 133 annotated keypoints and distinguishes V0.5 from improved V1.0 annotations. Pin the release and explicitly map its indices to our 12 exported joints. Image benchmarks can test landmark localization, but do not establish temporal speed accuracy.

[MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) documents image and estimated world-coordinate outputs. It is a comparison candidate, not the installed companion: our companion pins legacy Holistic `0.5.1675471629`. A migration requires export compatibility and fresh validation. Predicted world coordinates alone do not establish calibrated physical measurements.

Our current body panel computes projected elbow/knee angles, excursion and paired left/right differences. Validate against independently labeled **image-plane** joints. Three-dimensional joint range, physical speed and clinical assessments require separate calibration and reference instruments. Evaluate near-frontal and oblique views separately; report missing-joint coverage alongside error. Do not interpret gestures as emotion, deception or intent.

[KITTI Flow 2015](https://www.cvlibs.net/datasets/kitti/eval_scene_flow.php?benchmark=flow) has 200 training and 200 test scenes with dynamic-scene ground truth. It is an automotive-domain benchmark, not evidence for indoor CCTV performance. Its published outlier criterion uses both pixel and relative error. Follow the development kit's validity masks; document density rather than silently filling missing predictions. Download access and reuse terms remain an acquisition gate.

### Visual speech

The [lip-reading test](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Lip-reading-test) is ready for consented recordings. It also records the use limits found for the model it expects.

The [official LRS3 page](https://mm.kaist.ac.kr/datasets/lip_reading/) says downloads are no longer available there. It describes research use and retained original video copyrights. Do not make LRS3 an automatic dependency or replace it with an unverified mirror.

[Auto-AVSR](https://github.com/mpc001/auto_avsr) is a reproducible model-comparison candidate. Its code is Apache 2.0, while pretrained model terms may depend on training datasets. Review the exact checkpoint separately. Its published LRS3 results are not expected performance on distant, compressed surveillance footage.

The existing companion adapter targets a prepared local Chaplin environment and `LRS3_V_WER19.1`; it does not bundle those weights. Preserve that baseline. Test raw predictions without language-model correction against independently transcribed utterances, plus silent mouth movement, unrelated phrases, occlusion and out-of-vocabulary content. Keep audio unavailable to the visual-only inference path. Human transcription may use separately consented reference audio.

Word error rate is `(substitutions + deletions + insertions) / reference words`. Silence has zero reference words, so report its false-transcript rate separately. Also report eligibility rejection rates: scoring only accepted clips can conceal failure. Same-speaker taught-phrase matching needs unseen takes; it cannot substantiate general sentence recognition.

### Enhancement and facility measurement

[Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) is a candidate restoration baseline. Pin code and checkpoint terms before an experiment. Compare source and enhanced views side by side. Synthetic degradation pairs can measure reconstruction error; unpaired real footage cannot provide the same ground truth. A visually sharper face or inscription is not recovered factual detail.

[OpenCV ChArUco calibration](https://docs.opencv.org/4.13.0/da/d13/tutorial_aruco_calibration.html) provides a practical route to camera intrinsics and distortion estimates, including reprojection error. Measure the printed board, cover the image field and evaluate held-out views. Validate a planar mapping against independent floor measurements; points above the calibrated plane need a different model. Planned camera cones remain estimates until visibility is checked on site.

[OpenStreetMap](https://www.openstreetmap.org/copyright) provides ODbL map data with attribution obligations. Check derivative-database requirements for the intended distribution. A map outline is context, not a surveyed building model; map data rights do not automatically grant use of third-party imagery or unlimited tile service access.

### Cameras and compute

[ONVIF Profile T](https://www.onvif.org/profiles/profile-t/) addresses advanced streaming; [Profile G](https://www.onvif.org/profiles/profile-g/) addresses recording/storage retrieval. Check each device's supported features. A successful RTSP preview does not prove recorder search, playback or full ONVIF conformance.

[Milestone's Open Network Bridge documentation](https://doc.milestonesys.com/tools/milestone-open-network-bridge/2026r2/en/milestone-open-network-bridge-for-administrators.html) describes access to live and recorded XProtect streams. Verify the installed product version and permissions before testing the adapter. Start with an authorized local webcam/clip if recorder hardware is unavailable; record that recorder qualification remains pending.

[ONNX Runtime CUDA documentation](https://onnxruntime.ai/docs/execution-providers/CUDA-ExecutionProvider.html) makes CUDA/cuDNN compatibility part of deployment. Preserve our pinned environment; test upgrades in an isolated candidate environment. Record actual execution provider and fallback behavior. Advertised GPU specifications cannot establish camera capacity.

For capacity runs, record codec, resolution, source FPS, analysis sampling rate, concurrent streams, model hash, precision, runtime, drivers, CPU/GPU and memory. Separate warm-up from steady state. Report p50/p95/p99 latency, fresh-frame age, dropped/failed frames and peak memory. Increase load through 1, 5, 25, 50 and 100 streams only as preceding stages satisfy a predeclared service budget. These are proposed stages, not achieved capacity.

## First private capture pilot

Proposed starting scope: a few consenting adults, at least two sessions, frontal and oblique views, bright and dim lighting, partial occlusion and controlled movement, plus empty-scene and silence controls. This is a pipeline pilot, not a statistically sufficient population study. Preserve the companion's single-person, 1–12 second clip and timing constraints. Wider body framing and mouth detail may require separate captures.

1. Establish retention, withdrawal and allowed-use records before recording. Keep recordings, enrollment data and speech outputs outside the repository.
2. Capture original timestamps and codec metadata. Derivatives retain a parent identifier and exact transformation recipe. Never invent constant-rate timing for variable-rate sources.
3. Assign pseudonymous participant/session/scene groups. Lock a test partition before model or threshold tuning; no adjacent frames or alternate encodes of the same scene across partitions.
4. Annotate boxes, visible joints, events or utterances independently of model predictions. Double-label a subset, measure disagreement and resolve disagreements before the final run.
5. Run the unchanged baseline. Store successful, rejected and failed samples with reasons. Aggregate by independent clip/session, not millions of correlated frames.
6. Compare one candidate at a time on identical inputs. Report denominators, uncertainty and condition-level failures alongside aggregate scores. Set acceptance budgets before opening test results.

## Minimum evidence record

| Field group | Required contents |
| --- | --- |
| Rights | Official source URL, accessed date, exact terms/version, allowed use, redistribution decision; consent reference for private capture |
| Input | Dataset release, original/derivative relation, byte hash, duration, dimensions, codec, timing declaration, frame count |
| Split | Pseudonymous participant/session/scene group, development or test, duplicate-group policy |
| Labels | Annotation schema/version, annotator and reviewer identifiers, disagreement record, visibility/ignore rules |
| Run | Source commit, model/checkpoint hash, preprocessing, thresholds, seed where relevant, environment and hardware |
| Result | Metric definition, numerator/denominator, failures/rejections, condition breakdown, uncertainty, duration and resource use |

A byte hash establishes file identity; it does not verify label truth or permission. Public research documentation should contain aggregate results and recipes, not private participant records. Dataset metadata can be public only where its disclosure is permitted.

## Implementation queue

| Order | Concrete change | Completion evidence |
| --- | --- | --- |
| 1 | Add dataset/run manifests and COCO/MOT import adapters around existing evaluators | Validated mappings, duplicate-scene rejection, missing-label handling and hand-checked metric parity |
| 2 | Build the private capture/annotation workflow | Rights record, frozen split, independently reviewed labels and all failures retained |
| 3 | Produce current-model detection/tracking/body baseline reports | Actual run receipts with coverage, condition breakdowns and reproducible commands |
| 4 | Compare pose and visual-speech candidates | Compatible exports, exact checkpoint terms, paired held-out scores and silence controls |
| 5 | Run device and performance acceptance | Tested device/firmware matrix, latency and endurance receipts, measured capacity boundary |
| 6 | Update product claims and Wiki with measured results | Claims link to report versions; concept imagery remains explicitly labeled |

The present review identifies suitable sources and methods. Dataset acquisition, exact weight licensing, physical capture, model accuracy and hardware capacity remain unverified until the corresponding evidence records exist.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/research-and-real-data.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
