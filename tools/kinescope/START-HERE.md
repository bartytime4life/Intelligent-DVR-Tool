# Kinescope 2.1 • Visual speech lab

## Try it without a camera

From this directory run python3 -IB Qualify.py --demo --open. Choose Needs review, select S07, then ask “False words?” and “GPU proof?” All twelve outcomes are fictional. The example deliberately includes a substitution, an omitted word, a missed phrase and invented speech during silence. The example scores tell you how the report works. They say nothing about model quality.

Follow README.md to build and open Kinescope-2.html for the existing local video review app. The lab scores a separate batch. The original app and its optional Ollama router are described in README.md. Ollama has no role in speech scoring.

## Check this workstation

Copy this folder outside the repository on a private writable drive. Lab temporary files and reports use the directory above Trials. Use a location with room for video conversion and restrict access to the folder. The app does not download packages or models. Use a trusted Python 3.10+ environment. Run Readiness.sh on Ubuntu, Readiness.command on macOS or Readiness.cmd on Windows. The launcher targets the RTX 5080 and a prepared chaplin folder inside this folder. Open a terminal in this folder if you need a different path or Python environment.

    python3 -B Qualify.py --chaplin "/path/to/chaplin" --open

Use python on Windows in an activated environment. For CPU-only checks add --device cpu. The preflight checks filenames, package visibility, configuration, asset presence and optional CUDA device visibility. It does not decode footage or initialize the speech model. PRESENT means only one plausible local clip file was found. Missing files or prerequisites produce exit 2. For an actual run, use the environment already prepared for the trusted Chaplin installation described in README.md. Its upstream Python code and model weights are executed locally. These are separate downloads and are not included. The adapter expects the LRS3_V_WER19.1 configuration and a MediaPipe-compatible Python environment. An installed package can still be incompatible.

## Prepare a first evaluation

Use only an authorized, consenting adult volunteer. Keep test takes separate from any examples used to tune the system. Use one clearly visible speaker facing the camera. For each line below record a different 2–5 second take. Use consistent framing, lighting and constant frame rate, ideally 25 fps, with even dimensions. Use MP4, MOV, WebM, AVI or MKV. The technical limit per clip is 1–12 seconds and 100 MiB. Name each file by ID, for example Trials/S01.mp4. Use just one file per ID. Retain correct reference words before testing. Never change them to fit predictions.

| ID | Spoken phrase or quiet action |
|---|---|
| S01 | Please open the blue folder |
| S02 | The next train arrives at noon |
| S03 | Bring me a paper map |
| S04 | Can we meet on Friday |
| S05 | The yellow light is blinking |
| S06 | Put the small box over there |
| S07 | I left my keys at home |
| S08 | We need three more chairs |
| N01 | Remain still and silent |
| N02 | Turn the head slightly without speaking |
| N03 | Smile and relax without speaking |
| N04 | Raise a hand without speaking |

The last four examples need no spoken or silently mouthed words. Muting a speaking person is not a silence control. To use different phrases, edit Trials/plan.json before inference. Use English ASCII words, spell out numbers and keep all N references empty. For a second speaker or condition use a separate folder with its own plan.json and pass --trials "/path/to/Trials". Avoid identifiers and sensitive information.

## Run the test

After confirming permission for every clip, use the following command in the prepared environment.

    python3 -B Qualify.py --chaplin "/path/to/chaplin" --run --consent --open

The default requires an RTX 5080 at cuda:0. It stops on a device mismatch. CPU mode requires --device cpu. To compare devices, run the same unchanged batch on each. Match plan, source and asset hashes before comparing results. Each run creates its own Review-* directory with Review.html and receipt.json. A completed run returns 0 even if the predictions are poor. A blocked or incomplete run returns 2. Scores never automatically authorize field use.

The runner normalizes clips to silent 25 fps video and checks the resulting frame count. Timing covers the speech pipeline call including face processing and synchronized inference. It excludes setup and conversion. The encoder callback checks selected-device floating-point input and output tensors and encoder parameter placement. The receipt records observed device, model asset fingerprints, PyTorch peak allocation and latency. This is evidence of encoder execution, not a kernel trace or total machine memory measurement. Temporary video files are cleaned up after each normal trial. Check the private output directory after forced termination. Receipts omit predictions and reference text but contain linkable hashes. Third-party dependencies can produce their own logs.

## Read the results

Look at coverage first. Missing outputs and failures cannot pass as quiet. An actual empty speech prediction costs every expected word. Error rates use lowercased English words with apostrophes removed and punctuation split. Tied alignments prefer replacement, then deletion, then insertion. Incorrect extra words during silence are tracked separately. For each flagged trial compare the original recording with your locked reference. If you need raw candidate text, use the separate VisualSpeech.py workflow in README.md. A rerun may differ.

Treat this short set as a smoke test. Document false words, missed speech and conditions that obscure the mouth. Repeat with unseen phrases, varied lighting, side angles and more speakers before drawing any conclusions. No field acceptance threshold has been set.

## Verification record

On December 17, 2026, 14 lab tests and 6 companion checks passed in the development environment. Chromium exercised report filters, per-trial answers, GPU evidence messaging, readiness and 390 px width. A real two-second test video was converted and decoded as 50 muted frames for three mocked outcomes. Real model inference, real consented speech, RTX 5080 performance and native launcher behavior remain unverified.

    python3 -IB TestLab.py
    python3 -IB Check.py
    python3 -B Qualify.py --demo --open

Implementation references include the upstream files below.

- https://github.com/amanvirparhar/chaplin/blob/main/pipelines/model.py
- https://github.com/amanvirparhar/chaplin/blob/main/espnet/nets/pytorch_backend/e2e_asr_transformer.py
