# Five-camera acceptance results

[Five-camera acceptance plan](README.md)

Duplicate this folder per stage and host. All checks start HOLD. Fill numeric cells with measured values, use blank for missing measurements and add a reason in the evidence or notes field. Record thresholds from the [pilot plan](README.md) before execution. Evidence paths refer to local, access-controlled files.

| Run field | Fill in |
|---|---|
| Run ID, stage, operator, date | |
| Approval reference, camera owners, permitted operations and fault scope | |
| UTC start, stop, measurement/drain bounds, clock error | |
| Host/OS, kit commit and archive SHA-256, kit Check result, stable origin/profile alias | |
| Driver, Python, ONNX Runtime, GPU/VRAM, CPU and RAM | |
| Model, rules, label manifest and harness hashes | |
| Recording path profile, approved local evidence paths, disk reserve | |
| Expected file schedule and negotiated load/limits | |
| Root evidence manifest SHA-256 and local reference | |
| Per-gate disposition and blocking defects | HOLD |
| Reviewer/date, accepted scope and next stage | |

Use the CSVs as follows.

- [Cameras.csv](Cameras.csv) identifies sources and their settings using aliases. Keep actual endpoints and credentials out of this template.
- [Measurements.csv](Measurements.csv) has one row per gate × camera × window, or HOST for shared resources. Record raw counts and denominator when a rate is reported. Repeat rows for day/night, steady/fault, and baseline/AI windows. Use N/A for inapplicable measures and HOLD for missing evidence.
- [Opportunity-ledger.csv](Opportunity-ledger.csv) is either the detailed ledger or a schema for an export derived from the harness traces. Retain one final row per admitted offer, with exactly one terminal accounting category from the [pilot plan](README.md). Times are monotonic on the same host. End-to-end UTC references for faults belong in Faults.csv.
- [Faults.csv](Faults.csv) holds each approved disturbance and recovery. Capture results on affected and unaffected cameras. Keep raw logs and the separate journal-instance ID mapping locally.
- Bind verified recording inventories, independent labels and review/export evidence with SHA-256 and pair references. Preserve a separate acceptance row for installed Windows, installed Ubuntu, and the Ubuntu replay.

A PASS is scoped to the exact supported profile tested. A missing result cannot pass. Retain FAIL and HOLD reasons even if a later rerun succeeds.
