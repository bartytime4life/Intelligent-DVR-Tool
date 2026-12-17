# Kinescope 2 • Intelligent DVR companion

## Build the companion

This separate local tool generates kinescope.review.v2 metadata. It does not change the DVR package dependencies. For real footage, copy this source directory to a private working location outside any repository before building. Keep recordings, speech candidates, model files and test reports out of source control. Use Python 3.10 or newer. On Windows substitute py -3 for python3.

From the copied directory run the following commands. Only the first needs npm and registry access. For offline use transfer the exact archive from a trusted connected machine and skip that command.

    npm pack --ignore-scripts @mediapipe/holistic@0.5.1675471629
    python3 -IB Build.py
    python3 -IB Check.py
    python3 -IB TestLab.py

Build.py checks the archive SHA-256 against 8a3c0632e40e761e637d020738e96dc54d9bbbd4330ce2b206469fe467fd708b and bundles the needed runtime, models and Apache license into Kinescope-2.html. The generated file is about 47 MiB. No archive extraction or package installation is needed. The separate visual speech model is optional and is not in this archive.

For a no-camera scoring example run python3 -IB Qualify.py --demo --open. See [the lab guide](START-HERE.md) for real measurement prerequisites. A readiness check requires the appropriate external environment. No qualification is implied by successful assembly or synthetic scores.

## First review

Double-click Kinescope-2.html in desktop Chrome or Edge with WebGL enabled. The opening scene is synthetic. Press Play, try Overlap, then click the time in the answer. No installation is needed for this mode.

Open clip uses an authorized, browser-decodable video up to 12 seconds and 100 MiB. Keep one consenting speaker in frame. Keep the mouth at least 32 pixels wide and both shoulders visible. Use a steady camera. Wait for MEASURED. Try “What happened at 2s?”, “Read lips”, “Body language”, “Overlap”, “Quality” and “Again”. Reset discards the in-tab session. MediaPipe Holistic is included. Large clips can take a few minutes on software graphics.

Teach phrases compares short takes from the same speaker. Label two different takes each of at least two phrases, then test a fresh take. The closest shape match is an experimental suggestion. Review accuracy on unseen clips and include unrelated phrases and silence. Hand and head movements cannot establish intent, deception, identity or emotion.

## Join an Intelligent DVR review

In Intelligent DVR use Save analyzed recording and Save recognition results. Open that exact short recording here, then Attach JSON and select its recognition results. A report summary, trimmed copy or observation CSV cannot substitute. Use DVR to show the closest sample and time difference. Markers show up to four nonempty DVR samples. Partial results stay labeled. Counts include all detection types. Timing uses source_seconds for pyav-relative-pts-v1 and otherwise seconds from the trace. The importer checks selected fields, time ranges and the two source hashes. Unsigned metadata can still be inaccurate or fabricated. The original files and DVR installation are unchanged.

Metadata exports a separate kinescope.review.v2 JSON with the clip digest, sampled measurements, estimated windows, imported counts and any phrase or speech suggestion. It is not a DVR reimport format. Treat exported guesses as sensitive. Original media, training sequences and the question log are omitted. The graph tracks mouth opening and the highest measurable wrist. A mouth window combines overlapping five-sample spans with gap variation of at least 0.09 mouth widths. A wrist interval requires at least three consecutive observations more than 0.12 shoulder widths above its shoulder. The timeline uses requested sampling times at 12 Hz. Individual video frames may repeat. Windows can overlap even when landmarks change at different instants.

## Optional local question routing

Requires Python 3.10+ and a running local Ollama with qwen3:8b already installed. Start.command is for macOS, Start.cmd for Windows, and Start.sh for Ubuntu. Alternatively run python3 -IB Start.py from this folder (Windows uses py -3 -IB Start.py). If a browser does not open, use the loopback address displayed in the terminal. Select Use Ollama. Keep the terminal open. Stop with Ctrl+C.

The companion uses an automatically selected loopback port. Only typed questions requiring routing go to the local Ollama endpoint on port 11434. It receives no footage, labels, imported text or landmark arrays. Keep private details out of questions. A fixed set of response types keeps generated prose out of the evidence. Time queries use rules. If routing fails the built-in rules continue. No model is pulled or installed. This is a single-user workstation tool.

## Optional visual speech experiment

VisualSpeech.py is an adapter for an already prepared and trusted local copy of amanvirparhar/chaplin with its Python environment, PyAV, OpenCV, MediaPipe detector, PyTorch, English LRS3_V_WER19.1 model and language model. These dependencies and weights are not included. Review their licenses before use. Only load code and weights you trust. The adapter imports the pipeline directly. It does not invoke the webcam, keyboard, text-to-speech or LLM correction parts of Chaplin.

In the prepared environment use an authorized constant-frame-rate, even-sized, front-facing 1–12 second recording. Set TMPDIR or TEMP to an approved private working drive if needed. Temporary files include a copy of the original plus a muted 25 fps conversion. Normal exit removes the temporary directory. Keep the output private.

    python -B VisualSpeech.py "clip.mp4" --chaplin "/path/to/chaplin" --consent

CPU is the default. For a configured CUDA environment append --device cuda:0. Existing output files are never overwritten. Open the original clip and Attach JSON → clip.vsr.json. Read lips displays the raw whole-clip guess only when the timing and movement checks pass. Word timestamps and calibrated probabilities are unavailable. The external model may hallucinate words even during silence. Never use guesses alone to make decisions about people.

## Timing and visibility checks

Rebuild the page after updating this directory. The original recording must have one video stream with a known constant rate (5–120 fps) and a checkable duration. PyAV decodes presentation timestamps. Missing, repeated or backward timestamps, nonzero origins, gaps, drift and duration mismatches beyond the 2 ms tolerance stop conversion before inference. The adapter samples the last presented frame at each 25 Hz output time. The lab records rejected timing as an unscored error, including for silence controls. It still evaluates raw model outputs on eligible recordings so silence errors remain measurable.

The companion accepts only unverified candidates with a continuous-pts-v1 timing declaration, at least 90% usable mouth measurements and a five-sample movement window. The DVR also checks these conditions before reveal. These rules cannot establish speech or authenticate a file. Regenerate old candidates in a private working folder with no existing output of the same name. Timing tests use generated constant-rate and interrupted MP4 clips with the optional video dependencies installed. Run python -B TestLab.py in that environment to include the media test.

## Test record • December 17, 2026

Run python3 -IB Check.py for six offline checks. In development, Chromium analyzed a two-second WebM made from a still image, measuring the mouth in 24/24 samples and reporting missing arms in 24/24. The 390 px width check, export, mock Ollama routing, matching partial DVR fixture, matching mock speech fixture, wrong-hash rejections and marker seek passed. FFprobe verified one silent video stream with 50 frames at 25 fps. Synthetic geometry tests exercised distinct and tied phrase comparisons. A still image cannot validate speech recognition, movement accuracy or live cameras. Native Windows/macOS launch, real Ollama inference, actual Chaplin weights, GPU performance and field DVR exports remain unverified.

## Implementation references

- https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/analyze.py
- https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/recording-workflow.md
- https://github.com/amanvirparhar/chaplin/blob/main/pipelines/pipeline.py
- https://github.com/amanvirparhar/chaplin/blob/main/configs/LRS3_V_WER19.1.ini
- https://docs.ollama.com/api/chat
- https://www.npmjs.com/package/@mediapipe/holistic (0.5.1675471629, Apache 2.0 license in the HTML)

## Optional body joint export

Rebuild the HTML after updating. For a local clip, select **Include 12 body joint positions in JSON** before choosing Metadata. It starts off and resets on a new clip. If the camera was stationary throughout without zoom or cuts, you may also confirm that condition. Without confirmation the DVR withholds direction and transitions. The global movement export still works without either option.

Load the resulting file in the updated Intelligent DVR Recognition panel for posture estimates, arm extension, screen travel and a diagram synchronized with video playback. Only one consenting person should appear. Keep the whole body in view. Missing joints remain missing. This may reduce mouth visibility in wide shots. Store joint exports privately and keep them out of source control. See docs/kinescope.md in the repository for limitations.
