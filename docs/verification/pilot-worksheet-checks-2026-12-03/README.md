# Offline pilot worksheet checks

December 3, 2026 · Generated regression fixtures · **Physical field acceptance: HOLD**

The five-camera plan introduced in
[PR #132](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/132)
provided blank worksheets without a machine consistency check. The
[offline checker](../../../edge/pilot_evidence.py) now identifies missing data,
malformed numbers, duplicate camera/measurement/offer/journal keys, invalid
timestamp order and unstable inputs before evidence review.

[Usage and input contract](../five-camera-pilot/Evidence-format.md) ·
[Trial plan](../five-camera-pilot/README.md) ·
[Regression cases](../../../tests/test_pilot_evidence.py)

## Scope

The implementation reads only the selected packet's four CSV files, hashes the
same bounded byte streams that it parses, checks file identity/metadata during
and after reading, and creates a new JSON report without overwriting an existing
one. It does not open referenced evidence, connect to cameras, run inference,
exercise faults or change installed services. Worksheet values and private paths
are omitted from reports.

CONSISTENT means the supplied rows satisfy the documented format and consistency
rules. The report always retains field acceptance HOLD, approval NOT_VERIFIED
and independent offer reconciliation NOT_VERIFIED. It preserves declared FAIL,
HOLD and N/A counts and per-camera offer categories. Threshold text, independent
offered counters, clock synchronization, media/label provenance, installed
parity and field coverage still need review. No physical results were generated.

## Implementation validation

The tested implementation commit is
[143b63f8b60dc9eb42b5718bfb5ef763da2a2f86](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/143b63f8b60dc9eb42b5718bfb5ef763da2a2f86),
based on the PR #132 merge,
[7f1216b30b31934a46affcbd49910c008a12f47f](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/7f1216b30b31934a46affcbd49910c008a12f47f).
Checks ran in GitHub-hosted CI. No local test execution is claimed.

| Check | Result and immutable run |
| --- | --- |
| Ubuntu Python suite | [604 tests, OK](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47205281022/job/144607606643) |
| Windows Python suite | [604 tests, OK; 86 platform-specific skips](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47205281022/job/144607607093) |
| Both cross-platform jobs | Build, 696 frontend tests, four Sites worker tests, launcher checks, 1,993 documentation links and 69 Wiki/navigation files passed in the same linked jobs. |
| PC kit | [Build and kit checks passed](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47205281132). Packaging does not establish installed-host parity. |

The [first CI run](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47204274606)
passed on Linux but rejected unchanged files on Windows. The initial candidate
compared path-stat and handle-stat identity/metadata directly. The final checker
compares each API with itself on Windows and retains the stricter cross-API
identity check on POSIX. Both platforms still check the path immediately after
opening, the handle before/after parsing and all saved path signatures at packet
close. That initial Windows failure remains in the linked run; it is not
passing validation evidence.

The 25 new generated regression cases cover published blank templates, stable
SHA-256 binding, permanent HOLD, missing camera measurements, duplicate keys,
finite/signed numbers and ratio bounds, success/failure/pending accounting,
journal-instance ID scope, monotonic and UTC order, BOM/quoted multiline CSV,
malformed input and size/row/cell/report bounds, path replacement while opening,
changes during or after reading, private-value omission, exclusive output
creation and CLI status/revision checks. Generated fixtures remain temporary
test inputs, not trial receipts.

The five frozen runtime modules, four CSV templates, dependency manifests,
hosting files and launcher behavior remain unchanged. The operator guide and
repository Wiki companion describe the same checker contract. This record adds
no capacity, recognition-quality, physical-camera or installed-host qualification.
