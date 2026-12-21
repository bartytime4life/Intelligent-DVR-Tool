# 04 · Facility geometry

[Engineering manual](../engineering-manual.md) · [Guide index](../README.md) · [Evidence](../verification/README.md)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## One accepted geometry snapshot

```mermaid
flowchart TD
  PLAN["Plan revision"] --> WORK["Visibility worker"]
  WORK --> CHECK["Validated snapshot"]
  CHECK --> MAP["Map and 3D view"]
  CHECK --> AREA["Zone area and DORI"]
  CHECK --> ROUTE["Route and rehearsal"]
  CHECK --> EXPORT["Saved-plan installer"]
```

The snapshot is bound to the exact plan object and calculation attempt. A
structurally equal clone is a different revision. Consumers withhold conclusions
while geometry is pending, invalid or stale; they must not replace unavailable
geometry with an empty footprint or a legacy radial fan. The saved-plan installer
requires the accepted snapshot for the saved plan.

| Concern | Implementation | Contract |
| --- | --- | --- |
| Plan model | [facility.mjs](../../src/facility.mjs) | Validation, local coordinates, bounds |
| Ground visibility | [facility-visibility.mjs](../../src/facility-visibility.mjs) | Pinhole footprint and finite-elevation shadows |
| Worker transport | [facility-visibility-protocol.mjs](../../src/facility-visibility-protocol.mjs) | Bounded snapshot with camera IDs and topology |
| UI ownership | [use-facility-visibility.mjs](../../src/use-facility-visibility.mjs) | Suppress stale results at render time |
| Coverage | [facility-coverage.mjs](../../src/facility-coverage.mjs) | Consume accepted geometry consistently |
| Calibration | [facility-calibration.mjs](../../src/facility-calibration.mjs), [planar-predicates.mjs](../../src/planar-predicates.mjs) | Measured-plane queries and represented-coordinate membership |

## Camera-to-ground model

In camera-bearing coordinates, let $X$ be horizontal right, $Y$ forward, $h$
mount height and $\theta$ downward tilt. The forward depth and vertical numerator
are:

$$
D=Y\cos\theta+h\sin\theta,\qquad
V=h\cos\theta-Y\sin\theta.
$$

The visible ground satisfies positive depth, horizontal and vertical image
bounds, and an entered horizontal range. The implementation clips a range-
normalized 256-sided inscribed polygon with the camera half-planes, then
subtracts opaque-wall shadows. The largest inward radial approximation error is
$R(1-\cos(\pi/256))$, about 0.0226 m at the allowed 300 m range.
This is polygon approximation error, not physical measurement accuracy.

Keep full MultiPolygon topology: holes and disconnected components carry
meaning. Low walls may create holes; elevated walls can split the region.
Doorway gaps and lintels affect shadows; exterior glazing stays opaque in this
model. See the [complete derivation](../science-and-algorithms.md#project-the-visible-ground-footprint)
for clipping, wall elevations and boundary policy.

## Units and evidence boundaries

| Quantity | Meaning | Does not establish |
| --- | --- | --- |
| Local metres / feet | Entered plan dimensions with explicit display conversion | Survey accuracy |
| Visible ground area | Modelled horizontal region after shadows | Visibility throughout a 3D volume |
| Pixel density / DORI | Camera-planning calculation | Detector or identification accuracy |
| Route arclength | Geometric coverage along a planned route | A person actually followed the route |
| Rehearsal transitions | Proposed camera handoffs | Cross-camera identity tracking |
| Calibrated plane query | Mapping constrained by supplied references | Full-scene 3D reconstruction |

The model omits floor/roof slabs, furniture, terrain, lighting, lens distortion
and recognition quality. More decimal places cannot compensate for uncertain
inputs. [Readout formatting](../science-and-algorithms.md#preserve-the-meaning-of-planning-readouts)
preserves small nonzero values without changing exported data.

## Edits, cancellation and failure

Save-site correction with **Keep buildings at their map positions** applies an
affine change of local grid before ordinary validation and saving. Refusal keeps
the old plan. Test Undo, reload, room containment and consumer synchronization,
not just coordinate equality. Preserve plan v2 holes/parts instead of silently
downgrading to v1. Worker failure should offer recovery without restricting
ordinary editing or JSON backup.

**Focused checks:**

```bash
node --test tests/facility-visibility.test.mjs tests/facility-visibility-integration.test.mjs tests/facility-visibility-task.test.mjs tests/facility-coverage-task.test.mjs
node --test tests/planar-predicates.test.mjs tests/facility-calibration.test.mjs tests/facility-reorigin.test.mjs
```

The [geometry evidence](../verification/ground-frustum-math-2026-11-12/README.md)
retains known ideal-circle boundary disagreements. Do not relabel these as passes
or silently remove inconvenient oracle cases.

---

[← 03 · Motion measurement](motion.md) · [05 · Runtime and recovery →](operations.md)
