# Current visual guide · December 21, 2026

[Engineering manual](engineering-manual.md) · [Operator handbook](how-to.md) · [Dated screenshots](visual-atlas.md)

## Facility and business security · product context

![Fictional office and warehouse premises with entry cameras and a local workstation.](media/business-security-2026-12-21/facility-security.png)

![Conceptual observations, body-motion trails, experimental visual speech and item/zone review.](media/business-security-2026-12-21/observation-features.png)

These new covers put facility operations and observation review together. Both are
AI-generated illustrations, not screenshots. The speech panel is explicitly
experimental; the carton is a question for human review, not a verified anomaly.
The README now pairs them with unchanged actual Facility, Monitor, Events and
review-dialog captures, with dates and source provenance beside the gallery.

[Asset manifest](media/business-security-2026-12-21/manifest.json) records original
image dimensions, bytes and hashes. The older artwork and screenshot collections
remain intact. This update changes presentation, not model capabilities or field
qualification. The generated engineering-manual source uses the same images;
publication to the separate live Wiki still requires its own verified update.

## Earlier overview artwork

![Conceptual local camera, saved clip, review computer and editable building model.](media/engineering-visuals-2026-12-21/overview.png)

*AI-generated concept artwork. The blank viewport and generic timeline do not
represent the real application. The building model makes no coverage claim.*

## Motion in context · cinematic cover

![Architectural cutaway with synthetic motion, layered illustrative frames and exploded camera optics.](media/engineering-visuals-2026-12-21/key-art.png)

This cover expresses source video, movement review and planning as one layered
scene. Its mannequin, motion trails, film frames, optics and building are
AI-generated artistic elements. They are not actual recordings, measured joint
trajectories, a real camera design or evidence of 3D reconstruction. No person
is identified. The [cover manifest](media/engineering-visuals-2026-12-21/key-art-manifest.json)
records the asset independently from the quieter overview above.

## What changed

Fourteen authored SVG illustrations now share a navy/teal/amber visual system,
larger readable headings, spacious cards, restrained lighting and consistent
symbols. Updated training depicts calibration, fresh validation and explicit
application. New illustrations cover Motion Lab, opt-in body angles, finished-file
OEM backup and human review. Current operator guides use the new illustrations;
the README gallery links the workflows instead of presenting November captures
as current UI. The existing signal cover remains a separately labeled artwork.

The concept image removes the former glowing camera cone through the building
and invented monitor controls. This improves its explanatory honesty; it does
not turn concept art into a technical validation image.

## Full-size workflow illustrations

### Start

![Start workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/start.svg)

### Sources

![Sources workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/sources.svg)

### Recording

![Recording workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/recording.svg)

### Review

![Review workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/review.svg)

### Training

![Training workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/training.svg)

### Enrollment

![Enrollment workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/enrollment.svg)

### Facility

![Facility workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/facility.svg)

### Science

![Science workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/science.svg)

### Zones

![Zones workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/zones.svg)

### System

![System workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/system.svg)

### Preserve

![Preserve workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/preserve.svg)

### Backup

![Backup workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/backup.svg)

### Motion

![Motion workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/motion.svg)

### Body

![Body workflow illustration; not an application screenshot.](media/engineering-visuals-2026-12-21/body.svg)

## Provenance and verification

All **58 existing documentation image files** remain byte-for-byte intact,
including historical screenshots, animations and diagrams. Their inventory and
hashes are in [preserved-assets.json](media/engineering-visuals-2026-12-21/preserved-assets.json).
This avoids rewriting capture evidence or silently changing what an old receipt
claims to show. Active references were inspected and either refreshed or labeled
as dated captures. Runtime icons are code-rendered components, not screenshot files.

The [diagram manifest](media/engineering-visuals-2026-12-21/manifest.json) binds
the new SVG bytes. The [concept manifest](media/engineering-visuals-2026-12-21/concept-manifest.json)
labels generated artwork separately. Diagrams contain titles/descriptions, no
scripts or external assets, and a brief entrance with reduced-motion support.
Exact geometry, equations and evidence remain in the engineering chapters.

```bash
python3 scripts/build-current-graphics.py --check
python3 scripts/check-docs.py
python3 scripts/build-wiki.py --check
```

These checks verify source consistency, XML structure, budgets, local references
and provenance. Actual GitHub rendering and new application screenshots require
separate browser verification. The execution environment could not launch a local
browser/server, so no December 21 UI recapture is claimed. The separate live Wiki
must still be synchronized using the [publication procedure](wiki/README.md).
