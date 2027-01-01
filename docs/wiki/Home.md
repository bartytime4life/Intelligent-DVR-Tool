# Intelligent DVR · Engineering manual

![Conceptual facility and business security premises with office, warehouse, cameras and a local review workstation.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/business-security-2026-12-21/facility-security.png)

*AI-generated fictional premises, not an installed site or application screenshot.*

**ARCHITECTURE → CONTRACTS → MEASUREMENT → OPERATION → VERIFICATION**

Build, inspect and maintain a local video-review system. This manual connects
implementation paths to data contracts, mathematical assumptions, failure
behavior and reproducible checks. Use the [operator handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) for
task instructions and the [repository overview](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Repository-overview) for project setup.

> [!IMPORTANT]
> **Engineering capability is not field qualification.** Source-linked behavior
> below includes the motion-range and visual-experience work. Check the source
> revision before comparing an installed build. Camera accuracy, sustained
> operation and the 100-camera target require separate acceptance evidence.

## Trace one observation

Follow the [recording clock](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-contracts#recording-timing) from a decoded frame to the [operator review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details#review-what-the-detector-observed). Then check the [failure and recovery rules](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-operations) and the [revision ledger](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation#december-31-software-checks).

```mermaid
flowchart TD
  A[Original recording and saved review] --> B{Source hash matches?}
  B -->|No| C[Keep pending and locate the original]
  B -->|Yes| D{Paused sample confirmed?}
  D -->|No| E[Withhold overlay and retry]
  D -->|Yes| F[Inspect the sample and decision clock]
  F --> G[Operator sends selected observations to Events]
  G --> H[Reopen against the original and verify exports]
```

A matching file proves which bytes were opened. The browser still has to present the intended picture. Historical rule decisions retain their original timing even when the player can seek precisely. Keep source and derived files separate during a repair.

## Facility security and observation intelligence

![Concept panels for observations, body motion, experimental visual speech and item/zone review.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/business-security-2026-12-21/observation-features.png)

*Concept artwork, not live detections or measured analysis.* The product combines
[facility planning](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning), [source-matched observations](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events),
[motion review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Multi-angle-review) and [image-zone rules](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones).
[Lip movement and optional visual speech](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) remain experimental;
candidate words are unverified and do not establish what a person said.
Objects in unexpected places need human interpretation: configured class-presence
rules are not a general misplaced-item or abandoned-object detector.
See the [actual dated interface gallery](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) for product controls.

## Research with real data

[Research and real-data plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Research-and-real-data) connects each project track to primary sources, dataset access and licensing checks, independent labels, reproducible metrics and the next implementation steps.

[Run the autonomous work-plan demonstration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Autonomous-work-demo) to turn a bounded
evaluation plan into executed tracking tests, checked metrics and an interactive
evidence report with one command.

## Explore the system

| Chapter | Engineering questions | Key references |
| --- | --- | --- |
| **[01 · Architecture](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-architecture)** | What executes where? Who owns state and storage? | Component map · sequence diagram · storage matrix |
| **[02 · Contracts](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-contracts)** | Which files are accepted? How is a result bound to its source? | Schema catalog · validation flow · format limits |
| **[03 · Motion](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-motion)** | How are coverage, paths and speeds calculated? | Equations · joint index map · occlusion example |
| **[04 · Geometry](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-geometry)** | What does planned visibility mean? | Projection model · worker snapshots · error boundaries |
| **[05 · Operations](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-operations)** | What is bounded? What survives interruption? | Runtime limits · recovery table · preservation checklist |
| **[06 · Verification](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-verification)** | What evidence is needed for a change? | Test matrix · reproduction commands · publication workflow |

## Choose a route

| Your task | Read first | Then inspect |
| --- | --- | --- |
| Add a feature | [Architecture](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-architecture) | [Contracts](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-contracts), [contributing](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Contributing) |
| Investigate a wrong measurement | [Motion](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-motion) or [Geometry](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-geometry) | [Science and algorithms](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Science-and-algorithms) |
| Diagnose a failed job | [Runtime and recovery](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-operations) | [Service details](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service), [troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting) |
| Prepare a machine | [Platform setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) | [Hardware](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Hardware-guide), [field acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) |
| Review a pull request | [Verification](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-verification) | [Evidence index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation), [security](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary) |

## System at a glance

```mermaid
flowchart TD
  SOURCE["Explicit source selection"] --> RECORDING["Recording analysis"]
  SOURCE --> LIVE["Live preview and optional AI"]
  SOURCE --> MOTION["Local motion measurement"]
  RECORDING --> REVIEW["Source-matched human review"]
  LIVE --> REVIEW
  MOTION --> REVIEW
  REVIEW --> EXPORT["Deliberate export or Events handoff"]
  PLAN["Facility plan"] --> GEOMETRY["Estimated coverage and rehearsal"]
```

Planning and video review are connected workflows with different evidence.
A plan does not prove optical visibility. A detection is not identity or intent.
An image-space speed is not physical speed. A hash matches bytes, not truth.

## Reference shelves

**Build & inspect** · [Development](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Development-and-checks) · [Edge CLI](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Edge-CLI) · [Architecture and data](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data) · [Algorithms](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Science-and-algorithms)

**Operate & recover** · [Mac](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) · [Linux](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Linux-setup) · [Windows](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Windows-setup) · [Backup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) · [Troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting)

**Review & qualify** · [Recording coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage) · [Tracking evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation) · [Offline evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation) · [100-camera plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/100-camera-plan)

**Browse visually** · [Visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) · [Screenshot atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) · [Visual experience](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-experience) · [Full guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index)

---

[Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) · [Roadmap](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Roadmap) · [Wiki publication](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Wiki-publication) · [Security boundary](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary)

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/engineering-manual.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
