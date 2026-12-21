# Intelligent DVR · Engineering manual

![Intelligent DVR: see the moment, understand the movement. Navy and teal conceptual signal artwork.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/visual-experience-2026-12-21/hero.svg)

*Original signal artwork; not live telemetry, a screenshot or measurement evidence.*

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
