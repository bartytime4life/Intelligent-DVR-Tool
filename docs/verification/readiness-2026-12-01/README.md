# Source readiness and evidence — December 1, 2026

[Verification index](../README.md) · [Product status](../../product-status.md) · [CI and source snapshot](snapshot.json)

The entry points still described PR #122 as current after PRs #125–#130 merged.
This update reconciles their current summary with immutable published source
and GitHub workflow readback. Earlier dated receipts retain their original bytes,
revisions, failed experiments and read-time CI states.

## Current published source

The inspected baseline is [PR #130](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/130),
merged at [`f5eea9bbb3a4a887dea3fe049b69afdd94e22a31`](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/f5eea9bbb3a4a887dea3fe049b69afdd94e22a31).
Its last operator-flow changes are recorded in
[PR #126](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/126):
workspace/skip-link continuity, closed transient dialogs and local-video
previews, reachable camera setup, stale-capture refusal and preservation of a
verified recording when its replacement fails matching.
[PR #125's image/map recovery](../photo-cad-lessons-2026-11-17/README.md)
and the earlier integrated planning/rule-time work remain included.

| Hosted workflow at the exact merge | Recorded result |
| --- | --- |
| [Cross-platform checks](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/44450264776) | Success |
| [PC install kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/44450264726) | Success |
| [Mac source install](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/44450264793) | Success |
| [Complete browser/local-service workflow](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/44450264718) | Success |

These are existing hosted runs, read back on December 1; this update did not
rerun them locally. The earlier PR-head push-browser failure and retry remain
part of the dated record. Its [retry](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/44447930530)
is now complete with success at attempt 2; the exact merge's browser run above
passed at attempt 1. A later success does not erase the earlier failed attempt.

## What the owner-PC records establish

- [Native admission and profiling](../native-profile-2026-11-18/README.md) at
  `d9fa29ebebe102d43202a38c1d67347f1f62b85c` records RTX 5080 CUDA execution
  and agreement with current-source OpenCV CPU output on 100 saved frames.
  Output agreement is distinct from accuracy against independent labels.
- The timed workload cycles 30 saved traffic recordings through 100 virtual
  decoder contexts. Those are not 100 distinct physical cameras or a
  full-resolution continuous-recording qualification. Replacement and pending
  opportunities remain in its accounting.
- The [2 ms controller-pause candidate](../controller-cadence-2026-11-18/README.md)
  remains rejected on throughput and replacements. No application optimization
  or default change was accepted.
- [Parent-return latency](../durable-return-2026-11-18/README.md) at
  `c707962acdfa8c73e85d9588526cef3f0f43fd4f` records one descriptive
  120-second baseline: 22,497 offered, 19,768 successful in-window returns,
  four drain successes, 2,684 replacements and 41 pending. The 543.58 ms p95
  applies to those 19,768 successes, not 95% of all offered work. It ends
  after parent return with committed journal IDs, before consumer acknowledgment.

The five protected runtime modules, prior numerical receipts and private
measurement traces are not changed or reinterpreted here. Installed-app parity,
native Wiki/Sites publication, physical-camera quality, recording continuity,
power-loss behavior, 24-hour operation and 100-camera capacity still require
their own evidence. No owner camera, installed service or owner-PC experiment was activated by this
update. Hosted CI may run its existing generated local-service fixtures.

## Recorded dependency advisory

[PR #126](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/126) noted
`GHSA-fc5q-39xc-vjpf` as open at its read time. The
[official GitHub advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)
was withdrawn on November 18 because the provider does not consider it a
security issue. Its original affected range was `<=4.0.7`, with no patched
version listed.

The immutable baseline lockfile contains one shared `picomatch@4.0.5` copy,
pulled by `vite@6.4.5` and `tinyglobby@0.2.17`, and satisfying
`fdir@6.5.0`'s optional peer. The lockfile's Git blob digest and exact paths are
in the snapshot. The historical PR's 4.0.7 observation is not substituted for
this lockfile. These are Node build/preview dependencies; no dependency upgrade,
package-manager command, alert dismissal or risk acceptance was performed.
This is a read-only review of that identifier, not a complete dependency audit.

## Validation of this documentation change

The four changed canonical pages and their generated Wiki companions were
prepared through GitHub. Before changing them, a JavaScript reproduction
of the repository's link/companion transformation matched all four existing
companions exactly. Changed relative links are checked against the
immutable repository tree plus the proposed new files. The snapshot binds
source paths to their published Git blob digests and CI runs to their exact
head SHAs.

The new branch's repository documentation/Wiki checks are reported separately
in its PR checks. No local build, application suite, field test or native
performance measurement is claimed for this documentation-only update.
Repository Wiki companions are prepared for review; the native Wiki and an
installed application were not published or changed.
