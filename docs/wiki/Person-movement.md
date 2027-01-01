# Movement of each person

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Kinescope movement](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) · [Live and recorded tracks](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking)

Measures raised wrists, posture and reach for each tracked person in a recording of
several minutes. Each person gets a row on the [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline).
It runs on this computer and starts only when you press the button.

## Use it

For a recording analyzed in parts, movement is measured by [Full analysis](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Full-analysis),
part by part. The steps below are for one ordinary analysis.

1. In **Recognition**, [analyze a recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow) on this computer, or
   open a saved backup result.
2. Under the timeline summary, choose **Measure movement for … person tracks**. You can
   cancel at any time. The recording and its results do not change.
3. Read the **Person #…** rows. Each sentence in the summary opens its own moment.
   The measured joints are drawn on the picture when it shows that exact frame.
4. Tick **This camera does not move or zoom** only if that is true. It adds direction,
   and sitting or standing changes.
5. Choose **Save movement record** to keep the joints. The file contains body
   measurements, so keep it private. The timeline download holds the intervals only.

The movement is kept until you open another result or reload the page.

## What a gap means

A striped stretch was not measured. The timeline says why:

| Reason | What happened |
| --- | --- |
| People overlapped | Two person boxes share 30% of the smaller one, or two poses landed on the same body |
| The box was lost | The track is missing from the analyzed sample before or after this moment, or its box leapt away |
| The person is too small here | The box is under 80 pixels tall |
| No clear body | The model was not confident, or the shoulders were hidden |
| The pose jumped | The body moved more than 0.6 torso lengths between neighboring moments |
| The measurement stopped at its limit, or the recording is damaged or ended early | The rest of this track was not reached |
| Not in view | The track had not started or had ended |

Nothing is joined across a gap. After people pass each other, a track number can
continue on the other person. The gap marks where that could have happened. It does
not show which person the number follows afterwards.

## Limits

- About 12 moments a second, the 12 person tracks seen most often, and the analysis's own
  6,000-frame limit. Work is checked every 10 seconds of video. It stops after nine
  minutes or 20,000 poses, keeps the finished part and marks the rest as not measured.
- A recording under 4 frames a second has no measurable movement.
- Mouth movement still needs [Measure movement](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) for one person in up to 12 seconds.
- **The pose model was not made for surveillance.** Its
  [model card](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Full)
  lists surveillance, identity recognition, several people in one picture and people more than
  about 4 meters away as out of scope. Measuring inside one person's box deals with several
  people only. Expect worse results from high or distant cameras, and watch the video before
  relying on anything here.
- Movement does not show who someone is, what they feel or what they intend.

Accuracy on real footage is unmeasured, and field acceptance stays on **HOLD**.

## Why this model

Compared on January 1, 2027. Speed is per person on this project's 4-core test machine with
two threads. Models that were not run show published figures only.

| Model | License | Size | CPU speed | 12-joint match | Decision |
| --- | --- | --- | --- | --- | --- |
| MediaPipe BlazePose Lite | Apache-2.0 | 2.8 MB | 23 ms | Same joints | Faster, but its model card reports the largest differences between regions and skin tones |
| **MediaPipe BlazePose Full** | Apache-2.0 | 6.4 MB | 33 ms | Same joints and visibility score | **Chosen.** Already installed with the app, and the same model as the 12-second review |
| MediaPipe BlazePose Heavy | Apache-2.0 | 27.7 MB | 95 ms | Same joints | Three times slower |
| [RTMPose-m](https://arxiv.org/abs/2303.07399v2) | Code Apache-2.0; [its maintainers advise checking the training data terms](https://github.com/Tau-J/rtmlib) for commercial use | Not checked | Over 90 a second published, on a desktop i7 | 12 joints present; different score | Best candidate if real footage shows Full is not good enough. Needs a new download |
| [MoveNet MultiPose](https://huggingface.co/Xenova/movenet-multipose-lightning) | Apache-2.0 | Not checked | Not run | 12 joints present | Finds people itself, so poses would have to be matched to tracks |
| [YOLO11-pose](https://ultralytics.com/license) | AGPL-3.0 or paid | Not checked | Not run | 12 joints present | License does not fit this project |

Nothing new is downloaded or installed. The app checks the model's pinned SHA-256
before each measurement.

## File format

`intelligent-dvr.movement.v1` holds `seconds` (the moments measured), and for each track its
`joints` and `gaps`. Joints use the order of
[`kinescope.pose.v1`](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope#body-movement-review): left and right shoulder, elbow,
wrist, hip, knee and ankle, in source pixels. The record names its recording, analysis run
and model. It is unsigned, and a record from another run is refused.

Checks: [`tests/test_movement.py`](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tests/test_movement.py),
[`tests/track-movement.test.mjs`](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tests/track-movement.test.mjs) and
`tests/analysis-browser/person-movement.spec.mjs`. They use two drawn figures, not people.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/person-movement.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
