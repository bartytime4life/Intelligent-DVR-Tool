# Intelligent DVR · Engineering manual

![Conceptual facility and business security premises with office, warehouse, cameras and a local review workstation.](media/business-security-2026-12-21/facility-security.png)

*AI-generated fictional premises, not an installed site or application screenshot.*

**ARCHITECTURE → CONTRACTS → MEASUREMENT → OPERATION → VERIFICATION**

Build, inspect and maintain a local video-review system. This manual connects
implementation paths to data contracts, mathematical assumptions, failure
behavior and reproducible checks. Use the [operator handbook](how-to.md) for
task instructions and the [repository overview](../README.md) for project setup.

> [!IMPORTANT]
> **Engineering capability is not field qualification.** Source-linked behavior
> below includes the motion-range and visual-experience work. Check the source
> revision before comparing an installed build. Camera accuracy, sustained
> operation and the 100-camera target require separate acceptance evidence.

## Trace one observation

Follow the [recording clock](engineering/contracts.md#recording-timing) from a decoded frame to the [operator review](recording-recognition.md#review-what-the-detector-observed). Then check the [failure and recovery rules](engineering/operations.md) and the [revision ledger](verification/README.md#december-31-software-checks).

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

![Concept panels for observations, body motion, experimental visual speech and item/zone review.](media/business-security-2026-12-21/observation-features.png)

*Concept artwork, not live detections or measured analysis.* The product combines
[facility planning](facility-builder.md), [source-matched observations](review-and-events.md),
[motion review](multi-angle-review.md) and [image-zone rules](zones.md).
[Lip movement and optional visual speech](kinescope.md) remain experimental;
candidate words are unverified and do not establish what a person said.
Objects in unexpected places need human interpretation: configured class-presence
rules are not a general misplaced-item or abandoned-object detector.
See the [actual dated interface gallery](visual-atlas.md) for product controls.

## Research with real data

[Research and real-data plan](research-and-real-data.md) connects each project track to primary sources, dataset access and licensing checks, independent labels, reproducible metrics and the next implementation steps.

[Run the autonomous work-plan demonstration](autonomous-demo.md) to turn a bounded
evaluation plan into executed tracking tests, checked metrics and an interactive
evidence report with one command.

## Explore the system

| Chapter | Engineering questions | Key references |
| --- | --- | --- |
| **[01 · Architecture](engineering/architecture.md)** | What executes where? Who owns state and storage? | Component map · sequence diagram · storage matrix |
| **[02 · Contracts](engineering/contracts.md)** | Which files are accepted? How is a result bound to its source? | Schema catalog · validation flow · format limits |
| **[03 · Motion](engineering/motion.md)** | How are coverage, paths and speeds calculated? | Equations · joint index map · occlusion example |
| **[04 · Geometry](engineering/geometry.md)** | What does planned visibility mean? | Projection model · worker snapshots · error boundaries |
| **[05 · Operations](engineering/operations.md)** | What is bounded? What survives interruption? | Runtime limits · recovery table · preservation checklist |
| **[06 · Verification](engineering/verification.md)** | What evidence is needed for a change? | Test matrix · reproduction commands · publication workflow |

## Choose a route

| Your task | Read first | Then inspect |
| --- | --- | --- |
| Add a feature | [Architecture](engineering/architecture.md) | [Contracts](engineering/contracts.md), [contributing](../CONTRIBUTING.md) |
| Investigate a wrong measurement | [Motion](engineering/motion.md) or [Geometry](engineering/geometry.md) | [Science and algorithms](science-and-algorithms.md) |
| Diagnose a failed job | [Runtime and recovery](engineering/operations.md) | [Service details](local-analysis-service.md), [troubleshooting](troubleshooting.md) |
| Prepare a machine | [Platform setup](pc-testing.md) | [Hardware](hardware-guide.md), [field acceptance](field-acceptance.md) |
| Review a pull request | [Verification](engineering/verification.md) | [Evidence index](verification/README.md), [security](../SECURITY.md) |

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

**Build & inspect** · [Development](development.md) · [Edge CLI](../edge/README.md) · [Architecture and data](architecture.md) · [Algorithms](science-and-algorithms.md)

**Operate & recover** · [Mac](setup-macos.md) · [Linux](setup-linux.md) · [Windows](setup-windows.md) · [Backup](oem-backup.md) · [Troubleshooting](troubleshooting.md)

**Review & qualify** · [Recording coverage](recording-coverage.md) · [Tracking evaluation](tracking-evaluation.md) · [Offline evaluation](offline-evaluation.md) · [100-camera plan](performance-100-cameras.md)

**Browse visually** · [Visual handbook](how-to.md) · [Screenshot atlas](visual-atlas.md) · [Visual experience](visual-experience.md) · [Full guide index](README.md)

---

[Product status](product-status.md) · [Roadmap](roadmap.md) · [Wiki publication](wiki/README.md) · [Security boundary](../SECURITY.md)
