# Five-source durable replay

**Physical acceptance: HOLD.** This optional Linux trial measures five saved sources through the durable journal path. The [100-source receipt](../durable-return-2026-11-18/README.md) remains the historical baseline. The five-source runner exercises the existing scheduler, the four-slot Linux process supervisor and the journal. Each clip has its own playback position and timestamp sequence. The runner interleaves sampled frames on a shared monotonic clock; the historical baseline used separate decoder threads.

## Generated check

Run inside a reviewed source checkout on Linux. Use a fresh output directory.

```bash
python -m scripts.five_source_replay --generated --output /private/qa-local/new-generated-run
```

Each generated source offers four token payloads. A fake worker exercises the actual process and journal boundaries. CUDA, AV decoding, cameras and inference are absent. The generated unit tests also check invalid manifests and incomplete CUDA startup metadata.

## Proposed native run for explicit approval

Before running, review the exact executable, inherited socket-denial guard, source revision, model and manifest digests, five finalized test clips, private output path, runtime lock, RTX 5080 and time window. Keep clips and results on the named machine. Use the previously reviewed Linux guard and pinned CUDA/PyAV environment. The runner checks that IPv4 and IPv6 socket creation is denied before opening the model or clips. It checks the five protected core hashes and the approved native factory against the historical manifest, then validates startup metadata from all four CUDA processors.

Place five distinct finalized MP4 files beside a private JSON manifest. Include exactly `CAM-01` through `CAM-05`. Each value is an object with keys `file` and `sha256`. Use a filename such as `CAM-01.mp4` and the actual lowercase SHA-256 digest. Each MP4 must be at most 16 MiB. Each decoded BGR frame, including stride and headers, must fit within 2 MiB. Use material with monotonic frame PTS. The replay loops verified clips and samples at source-clock intervals of at least 0.5 seconds, quantized to frames. Report the actual cadence and drained counts in review.

Substitute real, reviewed paths and UTC schedule before obtaining approval. Run the 120-second step first and review the outputs before requesting a separate 600-second step. These commands start native inference when approved.

```bash
OPENCV_FFMPEG_THREADS=1 OPENBLAS_NUM_THREADS=1 MALLOC_ARENA_MAX=2 \
timeout 185s /private/env/bin/python /private/offline_guard.py /private/env/bin/python \
  -m scripts.five_source_replay --execute-native --seconds 120 \
  --manifest /private/clips/manifest.json --model /private/models/yolox-s.onnx \
  --output /private/qa-local/new-five-source-120
```

For the separate 600-second run use `timeout 665s`, `--seconds 600` and a new output path. Keep the actual live-AI session and camera settings governed by the existing pilot. The four replay slots belong to the offline worker path.

## Review the output

- `intake.json` records per-camera sequences, scheduled capture times and the scheduler admission response, before any outcome is observed.
- `outcomes.json` records committed journal IDs, process generation, worker age and parent return time. Drain is reported separately.
- `summary.json` binds inputs, records per-camera counters and p95 successful in-window parent return, checks independent intake counts against scheduler and journal results, and retains physical HOLD. Exit 0 means the runner reconciled and reaped its workload. Exit 1 means a replay or reconciliation check was held. Exit 2 indicates refusal before a valid run.

Inspect source cadence, pre-window and drain boundaries, the per-camera all-offer denominator and the reasons for any drop. This version reports aggregate replacement and stale totals per camera. A complete per-offer terminal ledger for scoring needs independent identification of those dropped or still-pending samples and a separate review of consumer-write evidence. The native CUDA path awaits the first approved run.
