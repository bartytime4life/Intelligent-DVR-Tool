# Five-camera pilot addendum for PR #138

**Physical acceptance: HOLD.** Use this addendum inside Stage C of the existing five-camera pilot. Keep the pilot’s four CSVs and acceptance-scoring prototype separate. This kit contains the bench procedure and generated controls. Use the [recovery evidence worksheet](Intelligent-DVR-PR138-Recovery-Worksheet.xlsx) for physical evidence. Start with one workbook per paired Ubuntu/Windows campaign.

## 1. Bind the bench and obtain explicit approval

Use the normal installed kit on each host, a disposable browser profile with its own local state, and five owned cameras aimed at consented test targets. Use a card with the camera alias and moving clock or sequence marker. Use five channels of the isolated bench OEM recorder continuously. Use a dedicated RTSP/IP camera on a separately accessible physical link as CAM-01. CAM-02 holds the unaffected AI slot. CAM-03 through CAM-05 provide OEM recording controls. Keep to two planned RTSP previews across the service, within its documented limit of four. For a USB variant use a dedicated direct USB port and equivalent independent recording evidence. Report that variant separately. A USB webcam without an independent recorder cannot substitute for proof of a five-channel OEM trial.

Before any live work, record the actual hostname/OS build, kit SHA-256 and integrity result, source revision, local browser origin and version, service PID, CAM-01 link/port, five camera aliases, approved workspace/retention path, OEM recording schedule, model/rule hashes, selected backend, operator, reviewer and approved start/end. Record the actual backend from replies. The base comparison uses CPU on both hosts. Optional CUDA work needs its own approved run and may use at most one GPU worker. Keep all live AI at two sessions total, including starting workers. Stop each planned test session well within 15 minutes. Use a fresh explicit start for each new session and record the old and new aliases. The original Stage C duration and 24-hour endurance requirements remain part of the pilot.

| Approval item | Exact operation to bind and display before approval |
|---|---|
| Benches and recording | On each named host, open the already installed loopback app in a dedicated Chromium profile. Verify the five named OEM channels are already recording. Open Monitor previews for CAM-01 and CAM-02. Use separate side-by-side windows for the isolated capture and lease drills. Verify the physical port by labels and independent map. |
| Inference | Press **Start AI** on CAM-02, then CAM-01 with the reviewed model/rules. Press **Start AI** on CAM-01 only after its return and the no-restart observation window. Press **Stop AI** on the remaining approved sessions at trial close. |
| Physical interruption | At the written time, detach only the named CAM-01 cable at the camera or its dedicated port, wait 30 seconds on an independent stopwatch and reconnect the same cable to the same port. Repeat three times per OS. Restore immediately if any other camera, shared network link or recorder is disturbed. |
| Capture isolation | On each OS once, run the exact one-shot console operation below during an approved live run in CAM-01’s own target tab. CAM-02 runs in the other visible window. |
| Lease isolation | On each OS once, add a request-block condition for the exact old CAM-01 Stop URL in its target tab, switch that window to its blank tab for 18–20 seconds, then return. Remove the block entry and verify it is gone. Keep CAM-02 visible in its own window. The commands below are read-only status probes used only if approved. |
| Evidence | Keep metadata in the worksheet. Approve any playback, decode, checksum, or Events save of the specific consented bench clips or stills under the listed private path. Present each concrete command, input and destination for approval first. Restrict the recording interval and use only finalized OEM files. |

Service stops, service restarts, production cameras, private footage, model downloads, installation, broad network changes and the separate pilot companion-restart drill are outside this addendum. If a prerequisite is missing, record HOLD for the affected lane. No bench operation is approved by this document.

## 2. Prepare on Ubuntu and Windows

| Check | Ubuntu | Windows |
|---|---|---|
| Platform and kit identity | Use the installed kit’s Check action. Open a shell in the kit directory and, if approved, run `cat /etc/os-release`, `sha256sum -- "<reviewed kit archive>"`, and `timedatectl show -p NTPSynchronized --value`. | Use the installed kit’s Check action. From PowerShell, if approved, run `Get-ComputerInfo -Property OsName,OsVersion,OsBuildNumber`, `Get-FileHash -Algorithm SHA256 -LiteralPath '<reviewed kit archive>'`, and `w32tm /query /status`. |
| Worker identity | With the approved numeric service PID, snapshot child processes using `ps -o pid=,ppid=,lstart=,comm= --ppid <service PID>` and correlate the worker created by the single CAM-01 start. Repeat around cleanup. | With the approved numeric service PID, use `Get-CimInstance Win32_Process -Filter 'ParentProcessId = <service PID>' \| Select-Object ProcessId,ParentProcessId,CreationDate,Name` and correlate the worker created by the single CAM-01 start. Repeat around cleanup. |
| Browser and machine | Record Chromium version, tab visibility, viewport, profile alias and same-origin loopback address. Keep the OS awake. Keep DevTools dock/focus stable for the foreground drill. | Use the same setup. Keep the OS awake and foreground Monitor visible. Record Windows camera permission state if running a USB variant. |

Replace placeholders with the real, reviewed values before approval. Use unprivileged terminals. With stable clocks, save both UTC and local monotonic readings. Use a sampled browser clock anchor `{utc:new Date().toISOString(),origin:performance.timeOrigin,ms:performance.now()}` and a separate operator stopwatch for link times. For OEM offsets, use the visible bench clock at the start and end and the recorder time zone. Retain clock source, offsets, drift, and sampling uncertainty. Preserve bracket endpoints for sampled milestones and compare thresholds with that uncertainty. Keep raw timestamps in their own clock domains. A host monotonic timestamp, a browser monotonic timestamp, and a media PTS have different origins. If only a frame request start and response end bracket the last accepted frame, treat the lease due time as a band 15 seconds after that bracket.

Baseline before each trial: observe at least 30 seconds of advancing pictures and five recording channels. Start CAM-02 before CAM-01 so the new worker can be identified independently. Verify two active sessions and capture an earlier CAM-01 observation from the consented scene before the fault. If approved, send one earlier observation to Events before the fault and leave a different one unsent. Record pseudonymous IDs, the original capture timestamp, rule alias and replaced/unsent counters. Keep the same tab and origin. If the field session approaches its cap or loses positive observation evidence, safely close that trial and record the missing check. Retain at least 30 seconds of recording after recovery.

## 3. Run the bench lanes

### F1–F3 · 30-second physical interruption on each OS

1. Keep the CAM-01 tab visible. In the approved window, remove and restore only the named link. Record last advancing pre-fault frame, physical detach, first visible loss, physical restore, reconnect click if required, first advancing Monitor frame, first playable OEM frame and next verified OEM copy. A frozen picture is evidence of a preview interruption. Distinguish it from a moving preview by the marker.
2. Apply the pilot’s visible-loss limit of 15 seconds from last good frame. Measure the first playable preview frame within 75 seconds of link restoration for a documented auto-retry path, or within 15 seconds of the explicit reconnect for a manual path. Record the OEM recovery independently. If you observe a browser capture timeout, capture its message/code and the accepted Stop session. If preview cleanup or a worker/frame error ends AI first, record that terminal path and leave the capture-timeout row unexercised for this repetition.
3. Once the picture advances again, observe CAM-01 for 10 seconds without pressing **Start AI**. There should be zero new CAM-01 start requests, old-session frame posts and new overlays during that interval. Confirm the unsent observation remains available on the same tile or retained review card. Verify the pre-sent event by the same ID and capture timestamp when the approved flow lets you do so without changing the Monitor state under test.
4. Verify capacity recovery using the status protocol below. Press **Start AI** for CAM-01 once. Confirm a new session ID, new frame posts only after the click, first fresh result, and no reset of CAM-02’s active session or OEM counters. Record the old-worker exit, capacity and UI transitions independently. Stop approved test AI sessions and close the window in the run log. Each fault is timestamped separately.

### C1 · AI capture timeout while the physical preview advances, once per OS

Run with stable links and no request blocking. In CAM-01’s isolated tab, establish one positive fresh result and one earlier observation. Open the DevTools Console without navigation. The approved one-shot script below delays the next matching live JPEG callback by 17.5 seconds and restores the native method as soon as it intercepts a capture. The temporary override also restores itself after 5 seconds if it never intercepts. Use this only on the consented bench target, with no recording, still-save or other canvas export through this tab during the shot. Log the two console markers and keep the original pixels in memory only for this bounded operation.

```javascript
(() => {
  if (location.hostname !== '127.0.0.1' || document.visibilityState !== 'visible') {
    throw Error('Use the visible bench loopback tab');
  }
  const canvas = HTMLCanvasElement.prototype;
  const original = Object.getOwnPropertyDescriptor(canvas, 'toBlob');
  if (typeof original?.value !== 'function' || !original.configurable) throw Error('Capture hook unavailable');
  let expiry;
  function restore() {
    clearTimeout(expiry);
    if (canvas.toBlob === intercept) Object.defineProperty(canvas, 'toBlob', original);
  }
  function stamp(event) {
    console.info(event, {utc:new Date().toISOString(), ms:performance.now()});
  }
  function intercept(callback, type, quality) {
    if (type !== 'image/jpeg' || quality !== 0.8) return original.value.apply(this, arguments);
    restore();
    stamp('BENCH_CAPTURE_ACTIVITY');
    const target = this;
    setTimeout(() => {
      stamp('BENCH_CAPTURE_RELEASE');
      original.value.call(target, callback, type, quality);
    }, 17500);
  }
  Object.defineProperty(canvas, 'toBlob', {...original, value:intercept});
  expiry = setTimeout(() => { restore(); stamp('BENCH_CAPTURE_DISARMED'); }, 5000);
})();
```

The measured capture deadline is 15 seconds after readiness or the last **available** browser image, so the next capture-start marker is an approximation of that anchor. Use a recorded completion timestamp if available. A foreground UI sample cadence of 100–250 ms is suitable for bracketing display changes. During the fault the preview marker should keep advancing, boxes/counts should become unavailable once capture age is over 1.5 seconds, and the page should then show the timeout, clear its current result, and request Stop for the accepted session. The release marker must produce zero old-session frame POSTs. Record alternate terminal causes. Keep a 10-second no-restart observation window after release, then explicitly start a fresh CAM-01 session. If the only evidence is “bench disarmed,” record the case as unexercised.

### L1 · Actual service lease and reclaimed capacity, once per OS

1. Put only CAM-01 in the target tab. Keep CAM-02 active in another visible window and leave OEM recording continuous. With two active sessions, record the baseline count and process identities. Keep both windows visible side by side and confirm the CAM-02 page stays visible during the drill.
2. After identifying the accepted CAM-01 session, use Chromium DevTools **Request conditions** (older builds may call it **Network request blocking**) to block this one full URL `http://127.0.0.1:<reviewed-port>/api/live/<old-cam-01-id>/stop`. Verify an exact pattern with no wildcard or global throttling. In the target window, select its blank tab. The app’s visibility behavior stops the page run and preview in that tab, and the Stop should show blocked in DevTools. Leave it hidden for 18–20 seconds, with the other window visible. This observes the normal hide behavior with a lost Stop. The generated S2 control exercises a frozen timer instead.
3. Capture the last old-ID frame admission bracket and first terminal service result before any replacement Start can prune the old ID. If possible retain the existing `LIVE_STOP` record with `LEASE_EXPIRED` and the worker exit time. Status can enforce a deadline at read time. To distinguish watchdog cleanup, first capture process/log evidence while making zero status reads from the fault through at least 16 seconds after the last possible admission. A separate early read before the deadline is optional and must be recorded. If the worker was busy at the lease boundary, identify its terminal cause and timing separately. The 15-second idle lease acts when the session is no longer busy. A `WORKER_TIMEOUT`, an acknowledged Stop, a different service PID, or a disappeared session without terminal evidence does not establish lease expiry.
4. Return to the target tab. Confirm no automatic reconnect or AI restart for the hide path. Remove the exception and verify request blocking is disabled and the exact pattern is gone. Explicitly reconnect the preview where required. Hold 10 seconds after the advancing picture returns, confirm no old-ID frame posts or unrequested starts, then explicitly start CAM-01. Verify active 2 → 1 → 2, old-worker exit, new ID and fresh result with CAM-02’s same session continuing. Record product behavior with no status/artifact as HOLD for that check. A later successful Start by itself is capacity evidence only.

### Proposed status observation from the reviewed loopback tab

These two GET endpoints are read-only from the operator’s perspective. They can trigger normal expiry at the read boundary. Execute once at a time only in the approved windows. Replace `REVIEWED_OLD_CAM_01_ID` with the exact 32-character lowercase ID locally. The terminal status uses the captured alias in notes and returns selected counters. The app supplies its token in memory. Do not save it, response headers or full request/response bodies. Repeat using CAM-02 or the new CAM-01 ID only if listed in the approval.

```javascript
(async () => {
  const id = 'REVIEWED_OLD_CAM_01_ID';
  if (location.hostname !== '127.0.0.1' || !/^[a-f0-9]{32}$/.test(id)) throw Error('Check approved origin and session ID');
  const options = {cache:'no-store', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(3000)};
  const queryAt = new Date().toISOString();
  const setup = await fetch('/api/analysis/session', options);
  if (!setup.ok) throw Error(`Availability HTTP ${setup.status}`);
  const {token, live} = await setup.json();
  const result = await fetch(`/api/live/${id}`, {...options, headers:{'X-DVR-Token':token}});
  const status = result.ok ? await result.json() : {};
  console.info({
    queryAt, observedAt:new Date().toISOString(), statusHttp:result.status, active:live?.active,
    state:status.state, code:status.error?.code, elapsed_s:status.elapsed_seconds,
    accepted:status.frames, analyzed:status.analyzed, skippedStill:status.skipped_still,
    refusedBusy:status.refused_busy, frameErrors:status.frame_errors, observations:status.observations_total,
    backend:status.runtime?.backend_id,
  });
})();
```

## 4. Complete the evidence worksheet

| Worksheet | Record |
|---|---|
| Setup | Campaign identity, two installations, time anchors, five camera mappings, authorization reference and the exact evidence scope. Blank fields indicate missing evidence. Enter a numeric zero only for a measured zero. |
| Runs | Ten rows cover F1–F3, C1 and L1 on each OS. Preserve per-dimension dispositions. Select PASS only with direct evidence, FAIL when a measured requirement is missed, HOLD for missing/unexercised evidence, and N/A only for an out-of-scope dimension. Use the Notes cell for the cause. |
| Timeline | Record UTC and native-monotonic times, clock domain and uncertainty, status/code, session or worker alias, and evidence IDs. Append repeated observations at the bottom using the same run ID. Include capture begin and available time, last network frame submission, last accepted frame bracket, overlay cleared, timeout render, Stop sent, Stop received/blocked/acknowledged, first terminal service state, worker exit, first playable preview and OEM frame, explicit Start request/acceptance, first accepted frame and first fresh result. Use the new session alias for new-session milestones. End any observation window with explicit evidence of zero unexpected events. |
| AI Counters | For CAM-01 old/new and CAM-02 comparator, store start/end snapshots and per-session browser requests, service accepted/analyzed/motion-skip/busy/error/result counters, Stop requests and active sessions. Record auto-starts and posts to expired ID separately. A UI FPS value is descriptive. Independently record accepted-frame observations when available. |
| Recording | For each run and all five channels, store window bounds, scheduled and planned-excluded time, unioned decoded playable duration (full and steady windows), max unexplained gap, finalized/missing/corrupt/matching counts, independent source/decoded frames, and evidence locators. Use the same time bounds and coverage methods across every channel. |
| Review | Tie the same earlier unsent observation and pre-sent Events entry to pre/post timestamps, identities and still access. Record retained/replaced counts, and determine whether the same earlier items remain viewable. |

For CAM-02..05 use the whole common interval from the pre-fault baseline through at least 30 seconds after recovery. Deduplicate overlapping playable intervals. List per-channel OEM segment counts and start/end times, decoded first/last PTS, discontinuities and corrupt/missing counts. Retain the OEM inventory file, source-and-copy checksums and limited approved playback evidence. Use true source counter deltas from the OEM, stream or independent visible sequence for the per-camera loss denominator. Report missing counters as HOLD for frame loss. Nominal FPS or an AI frame count does not supply that denominator. Apply the pilot thresholds of ≥99.9% coverage, no unexplained gap over 2 seconds, zero corrupt/missing files, and ≤0.5% source-to-archive loss where independently measurable. For F1–F3, exclude only the predeclared CAM-01 physical outage from the steady denominator and report its full-wall coverage as well. Exclude no camera outage in C1 or L1. Measure CAM-02’s AI receipt deltas within the same run while using each camera’s OEM archive for continuity.

Bind each file command to one approved, finalized bench file at a time. For an approved source/copy pair, use `sha256sum -- "<OEM original>" "<bench copy>"` on Ubuntu, or `Get-FileHash -Algorithm SHA256 -LiteralPath @('<OEM original>','<bench copy>')` in PowerShell. Compare the two digests. With the reviewed existing FFmpeg tools, propose `ffprobe -v error -select_streams v:0 -show_frames -show_entries frame=best_effort_timestamp_time -of csv=p=0 "<bench copy>"` for decoded frame timestamps and `ffmpeg -nostdin -v error -xerror -i "<bench copy>" -map 0:v:0 -an -f null -` for a strict video decode with discarded pixels. These commands apply on both OSes with the reviewed executable paths. Retain console output privately if approved. Capture decode exit code and join media PTS to the OEM clock before calculating playable intervals.

Record observed rather than inferred evidence. A Stop HTTP 200 may report a session already expired. A service status code, worker process exit, and free worker slot answer different questions. Check session/worker aliases and ordinal, stable service PID and same model/rules. If an earlier unsent observation is missing, check the documented 20-item per-tile review bound, visible replacement counter, and any reload. Retention proof requires the same observation’s ID, capture time and accessible still before review expiry. Persisted Events evidence requires a pre-existing explicitly saved item, which can be reopened after the no-restart window. Preserve the original receipt and add a review outcome.

Keep sanitized evidence IDs and local file digests in the shared worksheet. Keep raw clips, URLs containing credentials, tokens, frame payloads, names, full HARs, private paths and unredacted screenshots on the bench. The reviewer checks each OS and camera lane independently. Finish with **physical acceptance HOLD** pending execution and review.

## 5. Run the generated browser controls

Use a reviewed source checkout containing #138, Node 22 or newer, and the checkout’s already prepared Playwright environment with Chromium. Keep this separate from a running DVR browser profile. The runner starts a fresh headless Chromium, serves two repository modules and a minimal harness by local Playwright request fulfillment, rejects other page requests, and supplies a fake fetcher and generated capture tokens. It launches no DVR service, uses no endpoints beyond its fixture, and handles no pictures or inference. All four controls passed on Ubuntu with Chromium 158 and Node 22 against the merged controller. See the [generated test receipt](synthetic-results.tap). The run took about 17 seconds. Windows execution is pending.

Ubuntu shell:

```bash
node "/path/to/synthetic-recovery.mjs" "/path/to/reviewed/Intelligent-DVR-Tool"
```

Windows PowerShell:

```powershell
node 'C:\path\to\synthetic-recovery.mjs' 'C:\path\to\reviewed\Intelligent-DVR-Tool'
```

If the prepared Playwright browser is absent, use an already installed compatible Chromium executable with `DVR_CHROMIUM_PATH`. In Ubuntu set it just for the command, for example `DVR_CHROMIUM_PATH=/usr/bin/google-chrome node ...`. In PowerShell set `$env:DVR_CHROMIUM_PATH` to the reviewed executable for the test shell. These commands use whatever browser is already installed. No installation is included.

| Control | Injection and required assertions |
|---|---|
| S1 · Delayed Stop acknowledgment | Pause the mocked Stop reply for an additional 1,000 ms after the 15,000 ms capture boundary. The page clears results, preserves the old review and sends exactly one old-ID Stop while the reply is pending. Start a fresh generated session explicitly, release the old reply, and verify the new run remains live. |
| S2 · Suspended Chromium tab | Suspend script execution with Chromium’s DevTools debugger for 16.5 seconds with an already pending capture. Record pause, resume, timeout and Stop timestamps. No timeout event should publish during suspension. After resume the old run times out, logs one Stop, has no current result, retains the earlier observation and never starts itself. |
| S3 · Late capture and stale result | Verify the positive result is fresh at 1,500 ms and stale at 1,501 ms. Pass the 15,000 ms timeout, explicitly start a new session and release the old capture. It must produce no frame request or state change. Release the new capture and verify the new-ID frame and fresh result. |
| S4 · Encoding age | Hold a generated capture callback for 1,700 ms, then return a valid result. The controller must retain the capture-start timestamp and classify the result as stale immediately. |

The controls exercise the controller against generated replies. S2 pauses actual script execution in one disposable Chromium tab using the DevTools debugger. Browser visibility policy, OS sleep, automatic lifecycle freezing and actual lease expiry have separate evidence. Keep the generated TAP output and its module/browser identity alongside the test receipt. Do not copy generated observations into physical results.

## Source references

- [PR #138 and reported focused browser CI](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/138)
- [Merged #138 capture verification record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/bcc12c16383e901f872daff15571e367db96c0d8/docs/verification/live-capture-recovery-2026-12-04/README.md)
- [Five-camera pilot plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/bcc12c16383e901f872daff15571e367db96c0d8/docs/verification/five-camera-pilot/README.md)
- [Live AI operator guide and limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/bcc12c16383e901f872daff15571e367db96c0d8/docs/live-detection.md)
- [PR #134 service lifetime enforcement](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/134)
- [Chrome DevTools request conditions](https://developer.chrome.com/docs/devtools/request-conditions)
