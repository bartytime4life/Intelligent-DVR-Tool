# Bounded model loading

December 3, 2026 · Generated files and fake parsers

The CPU adapter and live-CUDA snapshot adapter read the entire catalog model
before checking its fingerprint. A changed model could exceed the catalog's
existing 512 MiB limit at the later loading boundary. Empty inputs reached the
parser, and direct file errors could expose a private path.

[Operator resource guide](../../live-gpu.md) ·
[Shared loader](../../../edge/model_io.py) ·
[Regression cases](../../../tests/test_model_loading.py)

## Reproduced baseline

Production baseline:
[2e302839cf5228a83bd7f651aff50fd632e84d6b](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/2e302839cf5228a83bd7f651aff50fd632e84d6b).
The regression-only commit
[1f8fa33217854fe4d8240198c1965c43bf4f152f](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/1f8fa33217854fe4d8240198c1965c43bf4f152f)
adds tests without changing runtime behavior.
[Ubuntu CI](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47221720911/job/144665410741)
ran 623 tests and reported 12 failing subcases and four errors.
Both adapters requested an unbounded read (-1). Generated descriptor metadata
above 512 MiB and empty inputs reached the fake parsers; missing/directory inputs
raised filesystem exceptions. New stability cases also require files changed
during loading to be refused. Existing fingerprint mismatch checks remain.

The oversized-descriptor cases inject metadata into a small generated file;
they do not allocate a real oversized model. Changing-file cases use temporary
local files. The parsers and CUDA runtime in these cases are fakes.

## Corrected contract

- The catalog and loading adapters share the same 512 MiB model-byte constant.
- Open only an ordinary file, inspect its descriptor size before reading, and
  request at most 1 MiB per read. Read at most one byte beyond the initial size
  to detect growth, then reject before parsing.
- Count bytes and compare descriptor metadata before/after reading. Truncation,
  growth and same-size edits during loading are rejected. Path-stat and
  descriptor-stat timestamps are not compared with each other.
- Hash the same byte chunks returned to OpenCV or copied into the existing
  private live-CUDA snapshot. No source-model reopen selects different bytes.
- Missing/nonregular inputs report a neutral ValueError without private paths.
  Catalogs still require pinned fingerprints; the CPU adapter's optional direct-
  call fingerprint behavior is retained, and live CUDA still requires a hash.
- Preserve non-ASCII model paths, CPU-only operation without importing ONNX
  Runtime, live-CUDA profile validation, execution proof and snapshot cleanup.

The 11 regression methods cover bounded reads, oversized metadata, empty inputs,
growth, truncation, same-size edits, non-ASCII paths, incorrect/missing hashes,
unavailable/nonregular inputs and the optional direct CPU fingerprint contract.
The extra CUDA missing-hash case guards compatibility while introducing the
shared helper.

## Repeat the checks

~~~bash
python -m unittest discover -s tests -p 'test_model_loading.py'
python -m unittest discover -s tests -p 'test_*.py'
python scripts/check-docs.py
python scripts/build-wiki.py --check
~~~

Use the prepared Python 3.12 test environment. Final source and complete
Windows/Ubuntu results are linked from the associated pull request; the failing
baseline above remains separate counterexample evidence.

This input-byte limit is not a process-memory quota. CPU parsing may require
additional memory, and the existing private CUDA snapshot still uses its prior
file/resource policy. The frozen qualification backend, inference, journal,
supervision, scheduler and profiling sources are unchanged. No model bytes,
worker algorithms, dependency pins, configured worker limits or hosting files
were changed. Generated checks do not establish CUDA execution, physical-camera
quality, installed-host compatibility or capacity.
