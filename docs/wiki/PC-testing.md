# Install for live PC testing

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) · [Screenshot atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) · [Troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting)

![Workflow diagram for pc testing.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/start.svg)

**Quick path:** Extract the PC kit → Install → Check → Start. Prepare verified
local models when using analysis or training; preview and copy-only DVR Companion
use need no model. Camera connections and inference remain explicit.

This kit prepares an interactive **single-user local test installation** on
Ubuntu 24.04 x86-64 or Windows 11 x64. It includes the built interface and local
CPU service, including the pinned detector's candidate metadata and label order
needed to validate an owner-supplied model. Packaging tests validate that binding
from an extracted kit without borrowing files from a source checkout. Python,
trained model weights, camera credentials and recordings
are not included. This is a portable test folder, not a Windows MSI or automatically started recording service.

After preparing analysis and a LAN source, the optional [one-camera recorder](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/LAN-recording)
uses `--analysis --recorder-config local-recorder.json` on Linux or
`-Analysis -RecorderConfig .\local-recorder.json` in PowerShell. It stays stopped
until Start recording & analysis in Recognition. Its segment recovery works on
both OSes; existing Linux-only manual last-analysis recovery is unchanged.

## Local addresses

| Open this | Address |
| --- | --- |
| DVR Monitor, Train and Facility | [Monitor](http://127.0.0.1:4298/#monitor) · [Train](http://127.0.0.1:4298/#train) · [Facility](http://127.0.0.1:4298/#facility) |
| Standalone Training Lab | [Open the Lab](http://127.0.0.1:4188/) after starting the extracted package with Start-Lab-Linux.sh or Start-Lab-Windows.cmd |
| Ollama runtime for a local assistant | `http://127.0.0.1:11434` |

The DVR also serves an [entry page for the standalone Lab](http://127.0.0.1:4298/ollama-lab/offline.html).
The full standalone workbench and its saved sessions live at the Lab address.
A frontend-only Vite preview uses the PC port too. Run the native launcher to use local DVR services.

**Updating an existing installation.** Browser reviews and facility plans belong
to the original browser profile, hostname and port. To keep using records made
on 4173 or 4299, start the DVR with that same port (for example
`bash Start-Training-Linux.sh --port 4299` or `Start-Windows.cmd --port 4299`).
Alternatively, export supported data at the old origin and import it at 4298.
For the native launcher, an explicit port takes precedence over `DVR_PORT`.
For Vite alone, pass `--port` to override the default. The macOS source launcher uses 4180.

## Get the PC kit

Open the [PC install kit workflow](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/workflows/pc-install.yml).
Choose a successful run for the reviewed revision. Download **pc-test-kit** under
Artifacts (GitHub sign-in required), extract that download, then extract the inner
**Intelligent-DVR-PC.zip** completely into a new writable folder owned by your OS
account. Do not run from inside a ZIP or a shared/public folder.

The download includes **Intelligent-DVR-PC.zip.sha256** for checking a transferred
archive. The inner **pc-kit.json** records the exact source commit and file hashes;
Check detects missing/changed files. These are integrity checks, not signatures.
Artifacts expire after 90 days; rerun the workflow for a new copy of the reviewed
revision. Do not treat an unreviewed PR artifact as a trusted install.

### Match a kit to its test results

For runs that include archive receipts, open the Linux and Windows
`pc-install-evidence-*` artifacts from the same successful workflow run.
Compare `source_commit` and `archive_sha256` in both copies of
`tested-archive.json`. Before extracting the inner `Intelligent-DVR-PC.zip`,
run `sha256sum Intelligent-DVR-PC.zip` on Linux or
`Get-FileHash Intelligent-DVR-PC.zip -Algorithm SHA256` in PowerShell.
Ignore letter case. If a hash differs or a receipt is missing, you cannot
use those receipts to establish that your copy passed both platforms.

In each artifact, check `tracking-1.json` and `tracking-2.json` for the two
clean installs. Alongside eight synthetic cases, `source_clock_controls`
records 12 scored samples at stride 30 from a generated 29 fps sequence.
A second case shortens frame 30 by 1/58 second while keeping the sampled
start times fixed. The expected result is a refusal at frame 30 with exit
code 2 and no tracking report. These checks cover sampled timing and
scoring behavior. Physical camera accuracy and playback still need separate tests.

## Prerequisites

- 64-bit **Python 3.12**, including pip and venv. On Ubuntu, use the supported
  python3.12 and python3.12-venv packages. On Windows, install the standard
  Python 3.12 distribution with its launcher; the embeddable ZIP is not intended.
- Full Chrome, Edge or Firefox, and a working webcam for webcam tests.
  WebGL is needed for the facility planner.
- Internet access for the initial pinned Python dependency installation.
  Local camera previews do not use cloud inference. Optional map requests are separate.
- A writable local folder and temporary disk space. Reserve 2 GiB for installation
  and several GiB more for recording analysis. Actual recording storage is separate.
  Begin with one feed. No GPU is required for these previews.

**Node.js and Git are not needed for the prebuilt kit.** A source checkout needs
Node.js 22 and npm to build the interface. Scripts do not install drivers, change
execution policy, open a firewall, provision disks, install autostart or activate cameras.

Official references: [Python on Windows](https://docs.python.org/3.12/using/windows.html),
[virtual environments](https://docs.python.org/3.12/library/venv.html),
[Node for source builds](https://nodejs.org/en/download).

## Windows: Install, Check, Start

Inside the extracted **Intelligent-DVR-PC** folder:

1. Double-click **Install-Windows.cmd**. It installs pinned CPU dependencies into
   this folder's .venv, creates an empty local-feeds.json if absent, then exits.
2. Double-click **Check-Windows.cmd**. Continue when it says
   **READY for explicit PC testing**. Recording analysis may say NOT_CONFIGURED;
   that is expected for webcam/DVR preview tests.
3. Double-click **Start-Windows.cmd**. Keep its terminal open. It opens
   **http://127.0.0.1:4298/** in your browser. Stop with Ctrl+C.

If Windows or organizational policy blocks the download, have the operator
review/approve it normally. Do not disable protections. The .cmd entry points do
not require changing PowerShell execution policy.

PowerShell alternatives, also supported in a source checkout:

~~~powershell
.\scripts\Start-IntelligentDvr.ps1 -Install
.\scripts\Start-IntelligentDvr.ps1 -Check
.\scripts\Start-IntelligentDvr.ps1
~~~

Add **-Python python** or a full Python 3.12 path when the py launcher does not
select it. **-NoBrowser** suppresses browser opening.

## Linux: Install, Check, Start

Open a terminal inside the extracted folder:

~~~bash
bash scripts/run-linux.sh --install
bash scripts/run-linux.sh --check
bash scripts/run-linux.sh
~~~

The last command opens **http://127.0.0.1:4298/**. Keep its terminal open and stop
with Ctrl+C. **DVR_PYTHON=/path/to/python3.12** selects an interpreter;
**--no-browser** suppresses browser opening.

Install runs pip with --only-binary and --require-hashes, so every pinned wheel
must match a PyPI-published SHA-256 for CPython 3.12 on Linux x86-64 or Windows
amd64. A changed or unexpected download stops the install. Other platforms or
Python versions are not covered by these hashes.

An incompatible existing .venv is refused and retained. Install in a fresh folder
instead of deleting an environment you may need. Reinstall preserves
local-feeds.json. After updating a source checkout, rerun Install to rebuild it.

## macOS: source checkout

There is no prebuilt Mac kit. On an Apple silicon Mac, follow the
[Mac Install / Check / Start guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup), including pinned dependencies,
verified model preparation and backups before updates. **Install-Mac.command**
preserves private data; **Check-Mac.command** tests software readiness without
contacting devices; **Start-Mac.command** serves **http://127.0.0.1:4180/**.
The worker has CPU-time and file-size limits but no memory cap on macOS.
Physical camera/DVR compatibility, the one-camera LAN recorder and the hardware
probe retain their separate platform and field-acceptance boundaries.

## First real-device test

1. **Webcam first:** Monitor → Connect source → This computer's webcam → Connect
   webcam. Grant permission for this local app. No microphone is requested.
   Verify moving frames, disconnect and reconnect. Leave Monitor or hide the
   page and confirm capture stops.
2. **DVR/IP camera:** for guided setup, stop the preview app and launch
   **Start-DVR-Companion-Linux.sh** or **Start-DVR-Companion-Windows.cmd**.
   This makes the setup connection available without requiring a recognition
   model; backup remains paused. In Monitor choose **Local DVR / IP camera →
   Add camera or DVR source**. Recognition opens **Use my existing DVR**;
   choose **Connect to this computer**, enter the authorized private IPv4,
   RTSP/TCP port, exact channel path and viewer account, then **Save camera
   source**. Saving does not connect or record. Return to Monitor, load/refresh
   configured DVR sources, select the saved channel and choose **Connect DVR
   channel**. A guided save updates this running service without a restart.
3. **Recovery:** disconnect. Try an incorrect channel in a disposable test
   configuration, observe the error, restore the settings, restart and reconnect.
   Manual changes to the source file require restarting; guided additions do not.
4. **Short soak:** watch one source for several minutes and note freezes/errors.
   DVR previews deliberately end after 15 minutes; reconnect explicitly. Test
   1/2/4 visible tiles. The service has a four-preview cap; 100 configured choices
   do not establish 100 active-source capacity.

For a plain preview-only launch, manual configuration remains available: stop
the app, edit `local-feeds.json` using `edge/local-feeds.example.json`, run Check
and restart. The guided form requires the Companion or analysis-enabled launch;
a plain preview launch does not enable its backup-session connection. Credentials
stay in this local plaintext file, never in exported plans or public issues.
Guided saves create a private file; for an existing manually configured file on
Linux, use `chmod 600 local-feeds.json`. Check reports
**WARN: dvr_config_permissions**, and Start prints a warning, while group or
other accounts can read it.

Check never contacts camera endpoints. Passing proves software setup, not device
availability, firmware/codec compatibility or latency. Use a <=1080p substream.
ONVIF discovery, vendor cloud accounts, RTSPS, public addresses, hostnames, IPv6
and RTSP/UDP are not supported by this bridge. See the
[camera guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/local-camera-feeds.md).

## Optional local map services

The prebuilt camera kit supports the local facility planner and its existing
explicit public-provider/offline-file choices. Operator-hosted Local Photon and
Local Overpass routes require a **source checkout with Node.js 22**. The existing
DVR_GEO_LOCAL=1 launcher opt-in selects that source Vite preview; --facility /
-Facility can select it explicitly. For the camera/analysis kit, clear that
environment flag. The Python camera service does not proxy map-provider routes.
See [native local map delivery](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/facility-local-delivery.md).

## Optional public internet webcams

The kit includes `edge/public-webcams.example.json` as a disabled configuration
shape. Merge only provider-permitted direct HTTPS JPEG/MJPEG sources into your
local source list, retain attribution and restart. Monitor → Public webcams
loads the approved list without contacting providers; Connect makes the external
request. See the [public-webcam guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/public-webcams.md).
Snapshots show retrieval age, not verified capture time. Local footage is not
uploaded. Public providers, logins, HTML players and HLS formats are not bundled.

## OEM backups without a recognition model

After Install, use **Start-DVR-Companion-Linux.sh** or
**Start-DVR-Companion-Windows.cmd**. Open **Recognition → Use my existing DVR →
Connect to this computer**. Without a prepared analysis catalog, the app reports
**Copy-only mode**: choose an approved source folder and a separate backup folder,
save settings, then explicitly start backup. The source can already contain
completed recordings; neither selected folder may contain the other. No trained
weights are required, and analysis cannot be enabled through the UI or API in
this mode. Use only generated input until a particular completed OEM export is
approved.

Readiness: `bash scripts/run-linux.sh --companion --check` or PowerShell
`.\scripts\Start-IntelligentDvr.ps1 -Companion -Check`. Check examines settings
folder readiness without creating it or starting any work. The existing Python
3.12/CPU dependency installation still applies. A copied file is not a decode,
recognition-quality, CUDA or physical-device pass.

Prepare your approved existing model later with the commands below, then restart
the companion. Existing copy-only library settings and items stay in their
original location. Automatic analysis still requires an explicit choice.

## Optional recording recognition

Connecting a preview starts neither recording nor AI. With analysis configured,
Monitor's separate **Start AI** action enables bounded live detection;
Recognition analyzes a deliberately selected existing recording. Bring your own
verified compatible model; no weights
are downloaded by the installer. Configure paths, labels and rules with
edge/local-analysis.example.json and the
[analysis guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/local-analysis-service.md).

Linux:

~~~bash
DVR_RECORDINGS=/absolute/path/to/approved-recordings \
DVR_ANALYSIS_CONFIG="$PWD/edge/local-analysis.example.json" \
bash scripts/run-linux.sh --check

DVR_RECORDINGS=/absolute/path/to/approved-recordings \
DVR_ANALYSIS_CONFIG="$PWD/edge/local-analysis.example.json" \
bash scripts/run-linux.sh --analysis
~~~

Windows:

~~~powershell
.\scripts\Start-IntelligentDvr.ps1 -Check -Recordings 'D:\ApprovedRecordings' -AnalysisConfig "$PWD\edge\local-analysis.example.json"
.\scripts\Start-IntelligentDvr.ps1 -Analysis -Recordings 'D:\ApprovedRecordings' -AnalysisConfig "$PWD\edge\local-analysis.example.json"
~~~

Check validates the catalog and model hashes without inference. In Recognition,
connect, select recording/model/rules, analyze, cancel one attempt and retry.
Confirm source-matched results open. CPU jobs do not establish detection accuracy,
identity tracking or live-camera analysis.

## Reports and recovery

### Optional Linux analysis recovery

After installing, use **--state-dir** with the same recording folder and analysis
catalog used for Recognition. This is explicitly enabled each launch; no extra
service command or storage setup is required. Choose a dedicated local folder
outside the extracted app so a future kit can use it. Its parent must already
exist, with write/search access. A missing final folder is created only by Start,
owned by your OS account with mode 0700. Existing folders must already be 0700,
owner-owned, not symlinks themselves and without unrelated files (system links above
them, such as Silverblue's `/home`, are fine). The launcher never
changes permissions/ownership or deletes questionable files to make them pass.

~~~bash
bash scripts/run-linux.sh --check --recordings /path/to/approved-recordings --config /path/to/catalog.json --state-dir "$HOME/DVR-analysis-state"
bash scripts/run-linux.sh --analysis --recordings /path/to/approved-recordings --config /path/to/catalog.json --state-dir "$HOME/DVR-analysis-state"
~~~

Substitute your real absolute paths. Add **--port 4175** to both commands if
needed; existing **DVR_PORT**, **DVR_RECORDINGS** and **DVR_ANALYSIS_CONFIG**
settings still work. **DVR_STATE_DIR** is an optional environment equivalent;
an explicit --state-dir takes precedence. Relative paths are relative to the
app folder, so absolute paths are recommended for portable upgrades.

Check reports **analysis_persistence**, recovery status and free bytes. It checks
the existing store without creating or changing retained state, contacting a
camera, or running the model. Stop another service using this store before
checking it. A completed result is verified before availability; an interrupted
job is reported as **SERVICE_INTERRUPTED on start**, then marked failed when
Start opens the store. No analysis resumes automatically. Starting the app also
does not connect a camera or start a new job.

Only the last explicit analysis job is retained, including its frozen recording
and review. A new explicit job replaces the previous one. Reserve room for up to
512 MiB each for recording and model, 32 MiB for the review, plus temporary/update
overhead. The free-space report is not a quota, reservation or power-loss guarantee.
See [storage contracts](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/local-analysis-service.md#optional-linux-restart-recovery).

To disable, omit --state-dir and clear DVR_STATE_DIR, or add **--temporary** to
Start/Check to override that environment setting. Temporary operation leaves
the saved store intact; use the same --state-dir again to recover it. Install
ignores inherited DVR_STATE_DIR and preserves saved data. An explicit
--install --state-dir is refused: enable it with Check/Start after installation.
Export browser review decisions separately; they are not saved in this store.

Windows retains temporary operation. Its installation and launch commands are
unchanged; Linux recovery is refused if requested on Windows. Keep your store
and browser exports before moving/upgrading/uninstalling an app.

### Readiness reports

Create a new report with Linux **--check --report readiness-001.json** or PowerShell
**-Check -Report readiness-001.json**. Reports contain check statuses, runtime
versions and source revision for a kit. They omit camera names, credentials,
endpoints, hostnames and recording paths. Review before sharing; never share
local-feeds.json or private recordings as diagnostics.

| Failure | Recovery |
| --- | --- |
| Python missing/wrong version | Install/select 64-bit Python 3.12 with pip/venv |
| Installation fails | Check network/free space and rerun Install; existing settings remain |
| Kit missing/changed files | Extract a fresh complete kit; copy settings only after review |
| Port occupied | Close the other app or choose --port 4175 / -Port 4175 |
| Runtime probe fails | Rerun Install; use a fresh folder if the environment conflicts |
| Config fails | Validate against examples; use only owner-approved private LAN endpoints |
| Camera permission denied | Adjust permission for this local origin, then explicitly reconnect |
| RTSP fails | Verify power/LAN, port/path, viewer credentials and <=1080p substream; the preview's cause (for example RTSP_UNAUTHORIZED or RTSP_NOT_FOUND) narrows it down |
| WARN: dvr_config_permissions | Other accounts can read local-feeds.json; run chmod 600 local-feeds.json (readiness still passes) |
| Browser cannot play analyzed video | Convert a copy to a supported codec, then analyze that copy |

Use the same browser profile and exact **http://127.0.0.1:4298** origin for
continuity. A changed port/origin has separate browser storage. Export reviews,
rules and facility plans before updates; browser storage is not a backup.

Stop before updating. Extract a new kit into a new folder and install its own
environment. Preserve the old folder until the new Check and saved-data inspection
pass. Do not copy the old `.venv` or merge private folders into an already
configured destination.

Default model preparation creates **`local-analysis/` inside the app folder**.
It can contain the model, catalog, recording inbox, tuned `trained/` rules, private
`people/` templates and companion settings. Back up that entire private folder;
copy it to the new installation only when that destination is absent, preserving
its permissions and relative paths. Review any custom catalog paths separately.
Also preserve root `.backup-library/` when present, `local-feeds.json` and any
recorder configuration outside that folder. The selected OEM backup tree and
externally located recordings/models are separate and must remain available at
their configured paths. [Storage map](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data#where-data-goes).

The optional Linux `--state-dir` is a separate last-job store. Preserve it and
export needed results before changing installations; follow its
[recovery procedure](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service#optional-linux-restart-recovery).
Browser exports are separate from all of these folders. Reopen the new app on
the same origin and inspect the saved facilities, reviews, rules, model/rule
choices and enrollment list before deleting the old installation. Start no
camera or inference merely to inspect the data. Inspect OEM Saved videos and
settings, any retained stopped-recorder segments, and the configured absolute
source/backup paths too. Preserve evidence needed outside the recorder’s
automatic retention window before restarting it.

To uninstall, stop, export browser work and remove the extracted folder only
after preserving everything above. No system service or machine-wide uninstall
step is installed.

## Acceptance boundary

This is packaging for PC testing, not unattended DVR deployment. Record OS, kit
revision, browser, device/firmware, codec/resolution and outcomes locally.
Physical-device compatibility, sustained operation, recording/retention, live AI,
tracking, independent detection quality and 100-camera capacity remain separate work.
## Prepare recording recognition

After installation, select your already downloaded, pinned OpenCV Zoo YOLOX-S
ONNX file. Setup verifies its exact size and SHA-256, copies it into a new private
`local-analysis` folder, installs the 80-class labels and whole-frame person
presence rules, and creates a recording inbox. No download, camera connection or
inference starts. Existing analysis folders are preserved and never overwritten.

Linux:

```bash
bash scripts/run-linux.sh --prepare-analysis /absolute/path/to/yolox-s.onnx
bash scripts/run-linux.sh --analysis --allow-recording-import
```

Windows PowerShell:

```powershell
.\scripts\Start-IntelligentDvr.ps1 -PrepareAnalysis 'C:\Models\yolox-s.onnx'
.\scripts\Start-IntelligentDvr.ps1 -Analysis -AllowRecordingImport
```

After preparation, open **Train** in one step. Run `bash Start-Training-Linux.sh` on Linux or double-click `Start-Training-Windows.cmd` on Windows. Connect the webcam and start the session when ready. [Guided training](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training)

Use `--check --analysis` / `-Check -Analysis` to validate the prepared catalog.
Explicit `--recordings` and `--config` / `-Recordings` and `-AnalysisConfig`
continue to support custom configurations. Recovery remains opt-in on Linux;
add its existing `--state-dir` option when wanted. See
[capture, analysis, reporting and retention](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow). The pinned
model source and license are recorded in
[`edge/candidates/opencv-zoo-yolox-s-2022nov.json`](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/candidates/opencv-zoo-yolox-s-2022nov.json).

## Optional GPU for live Monitor detection

The normal installation is CPU-only; analysis launches prefer CUDA for both
live and recorded inference with a visible CPU fallback. The equivalent explicit
live preference is `--live-backend cuda-preferred` on Linux or
`-LiveBackend cuda-preferred` through the Windows PowerShell launcher. Choose
`opencv-cpu` instead for an explicit CPU override. The direct `edge.analyze` CLI
separately retains its OpenCV CPU default.
Prepare the isolated runtime separately and run the generated-input benchmark
before any camera test. Read [live GPU setup, fallback and resource limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-GPU);
its Windows/Linux GPU acceptance and optional GPU installer remain unqualified.
Install and Check never initialize a GPU or start a camera.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/pc-testing.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
