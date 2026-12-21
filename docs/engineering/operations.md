# 05 · Runtime and recovery

[Engineering manual](../engineering-manual.md) · [Guide index](../README.md) · [Evidence](../verification/README.md)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## Start with the workload

| Workload | Current operational boundary | Reference |
| --- | --- | --- |
| Recording analysis | One active job, no pending queue, five-minute wall deadline | [Local service](../local-analysis-service.md#limits-and-recovery) |
| Live AI | At most two explicit camera sessions; temporary candidates | [Live AI](../live-detection.md) |
| LAN recording | Explicit one-source capture with bounded retention | [Recorder](../lan-recording.md) |
| OEM backup | Verified finished-file copies, no automatic deletion | [Backup library](../oem-backup.md) |
| Capacity planning | Minimum target of 100 simultaneous cameras; not qualified support | [100-camera plan](../performance-100-cameras.md) |

Connection count, recording bandwidth, analysis cadence and visible browser tiles
are different workloads. Do not multiply a small test result into a capacity
claim. Qualify the intended combined workload on the target host.

## Recording service boundaries

The service uses an exact IPv4 loopback host, same-origin requests and a
per-service token. Linux adds same-OS-account socket checks; Windows/macOS trust
other local accounts. This is a local single-user application, not a remotely
exposed service. See [security](../../SECURITY.md) for the complete trust boundary.

| Resource | Bound / behavior |
| --- | --- |
| Recording and model input | 512 MiB each |
| Labels / rules | 64 KiB each |
| Catalog | Up to 16 models and 16 rule sets |
| Recording listing | First 1,000 entries considered; at most 200 supported files |
| CPU analysis | 6,000 decoded frames, sample every five |
| Result | 1,000 observations, 100,000 detections, 32 MiB review contract |
| Ordinary JSON controls | 2 KiB; OEM configuration has a separate 8 KiB allowance |
| Optional binary import | Explicitly enabled, up to 64 MiB |
| Connections | At most 16; extra connections closed |

These bounds belong to different layers. A browser preference is not an OS quota.
The [runtime policy](../live-gpu.md#resource-policy-and-limits) distinguishes Linux
address-space/RSS guards, Windows Job Objects, CUDA allocation policy and the Mac
worker's lack of an address-space memory cap. Do not describe them as one uniform
memory guarantee.

## Runtime selection

The local service prefers the eligible pinned YOLOX-S GPU path on Linux/Windows,
with one shared GPU slot. It verifies actual CUDA execution before accepting GPU
results. A startup failure may restart once in a fresh CPU worker; an inference-
time failure stays failed. `--analysis-backend opencv-cpu` forces CPU. The
standalone CLI has explicit backend selection and no automatic fallback.
Provider availability or a selected GPU preset is not proof of execution.

## Recovery decision table

| Symptom | Preserve / inspect | Recovery |
| --- | --- | --- |
| Lost start/cancel response | Unknown service state | Reconnect before another start; do not infer cancellation |
| Invalid new review | Previously loaded review | Correct source/contract, then explicitly reopen |
| Decode corruption | Original recording and fixed failure code | Inspect media; do not label an early decode as complete |
| Frame budget reached | Partial coverage label | Review as partial; do not claim whole-recording coverage |
| Source no longer plays | Original bytes and matching result | Convert a copy, then analyze that new file |
| Storage write failure | Existing saved plan/review | Export what is available; resolve storage before overwriting |
| Interrupted persisted job | Private state and terminal status | Restart validates state; no automatic inference replay |

### Optional Linux last-job persistence

`--state-dir` keeps one last job under strict ownership/path checks. Completed
recording/result files are verified on restart. Starting a new job replaces the
old job. The store does not persist browser review decisions or form a recording
library. A successful process-restart check does not prove power-loss durability.
Corrupt metadata or unsafe paths refuse startup and preserve files for inspection.

With this store enabled, `diagnostics/service.log` rotates at 1 MiB across three
0600 files and records fixed codes, IDs and numbers. Without it there is no such
log. Error codes distinguish coverage failure, invalid model output, resource
limits and worker failure without returning native paths/output. Use the
[error-code reference](../local-analysis-service.md#limits-and-recovery).

<details>
<summary><strong>Before updating an installed machine</strong></summary>

1. Export browser reviews, rules and facility plans from the original origin/profile.
2. Preserve private recordings, models, catalogs, tuned rules and enrollment templates.
3. Preserve any needed service state and OEM backup records separately.
4. Install/check with the platform guide; do not use setup success as device acceptance.
5. Confirm explicit source selection, review recovery and original-byte matching.

</details>

**Platform procedures:** [Mac](../setup-macos.md) · [Linux](../setup-linux.md) · [Windows](../setup-windows.md) · [field acceptance](../field-acceptance.md)

---

[← 04 · Facility geometry](geometry.md) · [06 · Verification and contribution →](verification.md)
