# 06 · Verification and contribution

[Engineering manual](../engineering-manual.md) · [Guide index](../README.md) · [Evidence](../verification/README.md)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## Choose evidence for the claim

| Evidence level | Proves | Does not prove |
| --- | --- | --- |
| Pure unit tests | Validator/math/state behavior on declared inputs | UI wiring or device operation |
| Component/browser fixtures | Rendering, navigation, cancellation and exports | Real-model or physical-camera quality |
| Native generated integration | Process, decode and result plumbing in its environment | Representative recognition accuracy |
| Hosted build/CI | Exact tested commit under the workflow environment | Installed-user host behavior |
| Target-host check | That hardware/software configuration and workload | Other hosts or larger workloads |
| Field acceptance | Declared recordings, annotations, duration and operating scope | Untested sources or general capacity |

Record passes, failures and skips separately. A queued workflow is not a pass;
a skipped optional native test did not execute. Keep fixture evidence separate
from real footage and independent annotations.

## Development baseline

Use Node 22 with the committed lockfile. CI uses Python 3.12; dependency files
and installers differ by platform. Consult [development setup](../development.md)
for exact environments and the optional pinned Playwright installation.

```bash
npm ci
npm run build
npm test
npm run test:sites
python -m unittest discover -s tests -p 'test_*.py'
```

These are reproduction commands, not a claim that this manual executed all of
them. Build first for suites that inspect generated output or launch the native
service. Opt-in socket fixtures use `DVR_TEST_SOCKETS=1`; unavailable native
libraries, browsers or ports must be reported as limits.

## Match change to checks

| Change | Focused starting point | Additional review |
| --- | --- | --- |
| Motion summaries | `tests/motion-summary.test.mjs`, `tests/browser/motion-review.spec.mjs` | Nulls, clock failures, range edges, CSV/JSON parity |
| Kinescope import | `tests/kinescope.test.mjs` | Wrong source, bounds, missing joints, withheld speech |
| Visual experience | `tests/visual-motion.test.mjs`, `tests/browser/visual-experience.spec.mjs` | Pause, reduced motion, hidden page, narrow viewport |
| Recognition opening | `tests/recognition.test.mjs`, `tests/review-transfer.test.mjs` | Older request cannot replace newer intent |
| Facility changes | Visibility/calibration/reorigin suites in [development](../development.md) | Holes, stale workers, Undo, export and reload |
| Service changes | Python suite and native browser configurations in [development](../development.md) | Cancel, interruption, failed publication, resource limits |
| Documentation | Commands below | Canonical content, links, image provenance, Wiki drift |

The visual shell uses [visual-motion.mjs](../../src/visual-motion.mjs) and
[use-visual-motion.mjs](../../src/use-visual-motion.mjs). User pause, OS reduced
motion or a hidden page each requests quiet decoration. Animation must never
suggest camera activity or modify footage, detections or measured values.
See [visual experience](../visual-experience.md).

## Documentation build and publication

Canonical manual chapters live in `docs/engineering/`; the landing page is
`docs/engineering-manual.md`. The generator maps them to Wiki pages and preserves
the repository README separately as **Repository overview**. Update `PAGES` and
`GROUPS` together when adding a chapter. Each mapped page appears once in sidebar
navigation.

```bash
python3 scripts/build-guide-graphics.py --check
python3 scripts/build-wiki.py
python3 scripts/build-wiki.py --check
python3 scripts/check-docs.py
python3 -m unittest discover -s tests -p test_wiki_docs.py
```

The [Wiki publication procedure](../wiki/README.md) stages only reviewed public
assets into the separate Wiki clone, verifies its remote, and preserves unknown
pages. Use a published full source SHA for pre-merge source links. Generation
and source-repository merge do not publish the separate Wiki automatically.
Check actual page/diagram/image rendering after publication.

## A reviewable engineering change

State the concrete failure, resulting behavior and relevant invariant. Link the
source and exact tests. Include observed output, environment and untested scope.
For numerical work, retain independent oracle disagreements and historical
receipts; new behavior receives a new dated record. For UX work, cover keyboard,
focus, narrow layout, errors and reduced motion as well as the happy path.

**Continue:** [contributing](../../CONTRIBUTING.md) · [evidence index](../verification/README.md) · [agent harness](../agent-harness-playbook.md) · [roadmap](../roadmap.md)

---

[← 05 · Runtime and recovery](operations.md) · [Manual home](../engineering-manual.md)
