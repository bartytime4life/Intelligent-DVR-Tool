# Workstation diagnostics

[Five-camera acceptance plan](README.md)

Run from the selected kit or source root in an unprivileged shell. Replace named paths with existing private bench paths, then review the substituted commands before approval. These commands use existing tools only. Record unsupported counters as missing evidence. Keep logs local. No configuration files, endpoint URLs or unfiltered process command lines are collected.

## Ubuntu 24.04

```bash
# Inventory without starting the app, inference or networking
uname -srmo
python3.12 --version
test ! -f pc-kit.json || sha256sum pc-kit.json
test ! -d .git || git rev-parse HEAD
test ! -d .git || git status --short
nvidia-smi --query-gpu=index,name,driver_version,memory.total --format=csv
df -B1 -- /absolute/private/pilot-recordings
free -b

# Existing kit Check, after confirming its exact revision and report path
bash scripts/run-linux.sh --check --report /absolute/private/evidence/readiness.json

# Use a new evidence path per trial. This example runs 2 h at 5 s intervals.
timeout 2h nvidia-smi --query-gpu=timestamp,index,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,power.draw --format=csv -l 5 > /absolute/private/evidence/gpu.csv
# Independently in a second terminal for the same window
vmstat -w -t 5 1441 > /absolute/private/evidence/host.txt
# If sysstat tools are already present, run in separate terminals
iostat -dx -t -y 5 1440 > /absolute/private/evidence/disk.txt
sar -n DEV,EDEV 5 1440 > /absolute/private/evidence/nic.txt
# Pass the explicit comma-separated list of bench PIDs observed on that host.
pidstat -h -r -u -d -p 1234,5678 5 1440 > /absolute/private/evidence/processes.txt
```

Set timeout and sample counts for the selected trial. Use seconds/5 and add one to the vmstat count. Discard vmstat's first since-boot row. Record process replacements instead of silently losing the process series. If the GPU exposes encoder/decoder counters, list field names with `nvidia-smi --help-query-gpu` then append `utilization.encoder,utilization.decoder` to the query. Record read-only time sync evidence using `timedatectl status` and UTC via `date -u +%FT%TZ`.

## Windows 11 PowerShell

```powershell
Get-CimInstance Win32_OperatingSystem |
  Select-Object Caption, Version, BuildNumber, TotalVisibleMemorySize, FreePhysicalMemory
py -3.12 --version
if (Test-Path .\pc-kit.json) { Get-FileHash .\pc-kit.json -Algorithm SHA256 }
if (Test-Path .\.git) { git rev-parse HEAD; git status --short }
nvidia-smi --query-gpu=index,name,driver_version,memory.total --format=csv
Get-Volume -DriveLetter D | Select-Object DriveLetter, Size, SizeRemaining
[DateTime]::UtcNow.ToString('o')
w32tm /query /status

# Existing kit Check, with D: replaced by the private evidence volume/path
.\scripts\Start-IntelligentDvr.ps1 -Check -Report 'D:\PrivateEvidence\readiness.json'

# Use a new evidence path for each trial. Set 180, 360, 1440 or 17280 for
# 15 min, 30 min, 2 h or 24 h respectively. Set the bench process IDs first.
$sampleCount = 1440
$pilotProcessIds = @(1234, 5678)
$evidence = 'D:\PrivateEvidence'
$gpuFields = 'timestamp,index,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,power.draw'
$counters = @(
  '\Processor(_Total)\% Processor Time',
  '\Memory\Available MBytes',
  '\PhysicalDisk(*)\Disk Bytes/sec',
  '\PhysicalDisk(*)\Avg. Disk Queue Length',
  '\Network Interface(*)\Bytes Total/sec'
)
# Run the counter stream in a separate console for the same window.
# Repeat the sampleCount, evidence and counters assignments in that console.
Get-Counter -Counter $counters -SampleInterval 5 -MaxSamples $sampleCount |
  Export-Counter -Path (Join-Path $evidence 'host.blg') -FileFormat BLG
# Run the GPU and process stream in the first console.
$pilotClock = [Diagnostics.Stopwatch]::StartNew()
for ($i = 0; $i -lt $sampleCount; $i++) {
  $stamp = [DateTime]::UtcNow.ToString('o')
  nvidia-smi "--query-gpu=$gpuFields" --format=csv,noheader,nounits |
    Add-Content (Join-Path $evidence 'gpu.csv')
  Get-Process -Id $pilotProcessIds -ErrorAction SilentlyContinue |
    Select-Object @{Name='UTC';Expression={$stamp}}, Id, ProcessName, CPU, WorkingSet64 |
    Export-Csv -Path (Join-Path $evidence 'processes.csv') -Append -NoTypeInformation
  $remainingMs = 5000 * ($i + 1) - $pilotClock.ElapsedMilliseconds
  if ($remainingMs -gt 0) { Start-Sleep -Milliseconds $remainingMs }
}
```

Use localized names surfaced by `Get-Counter -ListSet *` if the English counter paths are unavailable. GPU CSV field order is GPU timestamp, index, compute %, memory-controller %, memory used MiB, memory total MiB, temperature °C and power W. Compute VRAM occupancy from used/total. Capture `Get-NetAdapterStatistics` at start/end locally and retain only selected bench adapter counters. Log process exits and replace PIDs as needed. Record real sample timestamps and omissions; sampling overhead is part of the observed system.

## Offline evidence and explicitly approved runs

From the exact source checkout, the original receipt check reads local repository files without running inference.

```bash
python3 docs/verification/durable-return-2026-11-18/verify-results.py
```

Use `py -3.12` instead of `python3` on Windows. For approved finalized OEM files, compare full-file hashes and inventory each video stream. Only use local filenames and already-installed ffprobe.

```bash
sha256sum -- /absolute/private/source/CAM-01.mp4 /absolute/private/copy/CAM-01.mp4
ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=codec_name,width,height,avg_frame_rate,nb_read_frames -of json /absolute/private/copy/CAM-01.mp4
ffmpeg -nostdin -v error -xerror -i /absolute/private/copy/CAM-01.mp4 -map 0:v:0 -f null -
```

```powershell
Get-FileHash -Algorithm SHA256 -Path 'D:\Source\CAM-01.mp4','D:\Copy\CAM-01.mp4'
ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=codec_name,width,height,avg_frame_rate,nb_read_frames -of json 'D:\Copy\CAM-01.mp4'
ffmpeg -nostdin -v error -xerror -i 'D:\Copy\CAM-01.mp4' -map 0:v:0 -f null NUL
```

A frame count alone cannot establish full wall-clock coverage. When checking frame gaps, collect the clip's video PTS with ffprobe `-show_frames -show_entries frame=best_effort_timestamp_time` and map against verified segment start times. Preserve process exit status with the records. Compare the full decoded count against an independent original source counter when available.

**Approval required** for GPU smoke inference, start of the companion/service and any camera operations listed in the [pilot plan](README.md). For the smoke command, use a prepared app environment and an exact-hash local YOLOX-S path. It performs synthetic inference. Review its execution receipt and explicit fallback status before scoring CUDA.

```bash
.venv/bin/python -m edge.live_benchmark --model /absolute/private/yolox-s.onnx --frames 12 --output /absolute/private/evidence/live-backend-smoke.json
bash Start-DVR-Companion-Linux.sh
# If explicitly testing analysis and import in the installed kit instead
bash scripts/run-linux.sh --analysis --allow-recording-import
# Optional separate Linux restart drill, with disposable private state
bash scripts/run-linux.sh --analysis --allow-recording-import --state-dir /absolute/private/pilot-state
```

```powershell
.\.venv\Scripts\python.exe -m edge.live_benchmark --model 'D:\Models\yolox-s.onnx' --frames 12 --output 'D:\PrivateEvidence\live-backend-smoke.json'
.\Start-DVR-Companion-Windows.cmd
# If explicitly testing analysis and import in the installed kit instead
.\scripts\Start-IntelligentDvr.ps1 -Analysis -AllowRecordingImport
```

Use one launcher at a time and one agreed local origin. Use the companion for verified copying. Use the configured analysis session for approved Recognition/Live AI operations and leave auto-analysis off until that specific workload is approved. Stop work in the application and the approved bench launcher with Ctrl+C. Temporary outputs should be exported before stopping. For optional one-channel testing, append `--recorder-config /absolute/private/local-recorder.json` or `-RecorderConfig D:\Private\local-recorder.json` to the analysis launcher only after approval for that config and explicit Start.

## Evaluate independent labels

With the source tree and approved local manifest pairing reports/traces to the exact private recordings, evaluate without starting inference. Use the same Python environment as applicable.

```bash
python3 -m edge.evaluate_tracking --manifest /absolute/private/tracking-manifest.json --score-threshold 0.1 --iou-threshold 0.5 --output /absolute/private/evidence/tracking-report.json
```

```powershell
py -3.12 -m edge.evaluate_tracking --manifest 'D:\Private\tracking-manifest.json' --score-threshold 0.1 --iou-threshold 0.5 --output 'D:\PrivateEvidence\tracking-report.json'
```

The 0.1 filter above reproduces the repository example. Bind and document the actual score cutoff against the frozen pilot operating point before scoring. Keep separate prespecified windows and report precision/recall and full-offer coverage as defined in the [pilot plan](README.md).
