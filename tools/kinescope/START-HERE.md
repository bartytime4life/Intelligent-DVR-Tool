# Kinescope 2.1 • Visual speech lab

## Try it without a camera

From this directory run python3 -IB Qualify.py --demo --open. Choose Needs review, select S07, then ask “False words?” and “GPU proof?” All 12 outcomes are fictional. The example deliberately includes a substitution, an omitted word, a missed phrase and invented speech during silence. The example scores tell you how the report works. They say nothing about model quality.

Follow README.md to build and open Kinescope-2.html for the existing local video review app. The lab scores a separate batch. The original app and its optional Ollama router are described in README.md. Ollama has no role in speech scoring.

## Check this workstation

Copy this folder outside the repository on a private writable drive. Lab temporary files and reports use the directory above Trials. Use a location with room for video conversion and restrict access to the folder. The app does not download packages or models. Use a trusted Python 3.10+ environment. Run Readiness.sh on Ubuntu, Readiness.command on macOS or Readiness.cmd on Windows. The launcher targets the RTX 5080 and a prepared chaplin folder inside this folder. Open a terminal in this folder if you need a different path or Python environment.

    python3 -B Qualify.py --chaplin "/path/to/chaplin" --open

Use python on Windows in an activated environment. For CPU-only checks add --device cpu. The preflight checks filenames, package visibility, configuration, asset presence and optional CUDA device visibility. It does not decode footage or initialize the speech model. PRESENT means only one plausible local clip file was found. Missing files or prerequisites produce exit 2. For an actual run, use the environment already prepared for the trusted Chaplin installation described in README.md. Its upstream Python code and model weights are executed locally. These are separate downloads and are not included. The adapter expects the LRS3_V_WER19.1 configuration and a MediaPipe-compatible Python environment. An installed package can still be incompatible.

## Prepare the recordings

The [lip-reading test guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/lip-reading-test.md) lists the 40 clips to record, the camera settings and the model's terms of use. Use only authorized, consenting adult volunteers. Name each file by its ID, for example Trials/S101.mp4, with one file per ID. Muting a speaking person is not a silence control.

Trials/plan.json holds the locked lines. Each clip has an id (S for speech, N for silence), says, and optional speaker and condition names used to group results. An R entry names a clip with made_from. The runner makes a copy of it with broken timing and checks that the copy is refused. The older plan, a list of [id, words] pairs, still works. Use English ASCII words, spell out numbers and avoid identifiers. For other speakers or conditions use a separate folder with its own plan.json and pass --trials "/path/to/Trials".

Check the clips before preparing the model. This needs only PyAV and OpenCV:

    python3 -B Qualify.py --check-clips --consent --open

To exercise the whole runner on drawn clips with scripted answers:

    python3 -B Qualify.py --generated --open

## Run the test

After confirming permission for every clip, use the following command in the prepared environment.

    python3 -B Qualify.py --chaplin "/path/to/chaplin" --run --consent --open

The default requires an RTX 5080 at cuda:0. It stops on a device mismatch. CPU mode requires --device cpu. To compare devices, run the same unchanged batch on each. Match plan, source and asset hashes before comparing results. Each run creates its own Review-* directory with Review.html and receipt.json. A completed run returns 0 even if the predictions are poor or clips were refused. A blocked or failed run returns 2, and so does a damaged copy that was accepted. Add --against with an earlier receipt.json to check that a repeat on the same inputs gives the same results. Scores never automatically authorize field use.

The runner normalizes clips to silent 25 fps video and checks the resulting frame count. Timing covers the speech pipeline call including face processing and synchronized inference. It excludes setup and conversion. The encoder callback checks selected-device floating-point input and output tensors and encoder parameter placement. The receipt records observed device, model asset fingerprints, PyTorch peak allocation and latency. This is evidence of encoder execution, not a kernel trace or total machine memory measurement. Temporary video files are cleaned up after each normal trial. Check the private output directory after forced termination. Receipts omit predictions and reference text but contain linkable hashes. Third-party dependencies can produce their own logs.

## Read the results

Look at refused clips first. REJECTED means the clip did not suit the test, with the reason. ERROR means the software failed. Neither can pass as quiet, and a second word error figure counts all their words as missed. An actual empty speech prediction costs every expected word. Error rates use lowercased English words with apostrophes removed and punctuation split. Tied alignments prefer replacement, then deletion, then insertion. Incorrect extra words during silence are tracked separately. For each flagged trial compare the original recording with your locked reference. If you need raw candidate text, use the separate VisualSpeech.py workflow in README.md. A rerun may differ.

Treat this short set as a smoke test. Document false words, missed speech and conditions that obscure the mouth. Repeat with unseen phrases, varied lighting, side angles and more speakers before drawing any conclusions. No field acceptance threshold has been set.

## Verification record

On January 1, 2027, the runner gained refusal reasons, grouped results, a repeat check, a clip check and a generated run. Its checks run with the repository's Python tests. They use drawn clips and scripted answers. The real model was not run.

On December 17, 2026, 14 lab tests and 6 companion checks passed in the development environment. Chromium exercised report filters, per-trial answers, GPU evidence messaging, readiness and 390 px width. A real two-second test video was converted and decoded as 50 muted frames for three mocked outcomes. Real model inference, real consented speech, RTX 5080 performance and native launcher behavior remain unverified.

    python3 -IB TestLab.py
    python3 -IB Check.py
    python3 -B Qualify.py --demo --open

Implementation references include the upstream files below.

- https://github.com/amanvirparhar/chaplin/blob/main/pipelines/model.py
- https://github.com/amanvirparhar/chaplin/blob/main/espnet/nets/pytorch_backend/e2e_asr_transformer.py
