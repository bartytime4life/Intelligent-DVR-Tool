# JSON input opening and replacement faults

December 4, 2026 · Generated filesystem fixtures

The JSON snapshot reader validated the input path, then used a separate ordinary
path open. A POSIX named pipe substituted between those steps waited for a writer
before the size bound could apply. A substituted final symlink was followed, and
missing/directory replacements escaped as filesystem exceptions.

[Input and evaluation guide](../../offline-evaluation.md) ·
[Snapshot reader](../../../edge/evaluation.py) ·
[Existing regular-file guard](../../../edge/fileops.py) ·
[Replacement regressions](../../../tests/test_json_opening.py)

## Reproduced baseline

Production baseline:
[29712334ed768da953093f568a98bb27f33cf0c5](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/29712334ed768da953093f568a98bb27f33cf0c5).
The regression-only commit
[2695aac86a2280607b8350229e63855d602d132d](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/2695aac86a2280607b8350229e63855d602d132d)
adds tests without changing the reader.
[Ubuntu CI](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47276882013/job/144852678403)
ran 638 tests and reproduced two failures and two errors: the FIFO read waited,
the final symlink was accepted, and directory/disappearance cases raised
IsADirectoryError/FileNotFoundError.

The FIFO test starts a generated reader thread without a writer and checks
completion within one second. Its cleanup supplies a writer only after that
check to release the old blocking implementation. The baseline failed without
hanging the suite. All paths and JSON values are temporary generated fixtures;
no device, camera or model inference is involved.

## Corrected contract

- Keep the existing local-path validation, JSON byte limits and strict parsing.
- Open through the existing regular-file guard, which validates the descriptor
  before returning a binary stream. POSIX nonblocking opens refuse a FIFO without
  waiting for a writer; O_NOFOLLOW refuses a substituted final symlink where
  available.
- Normalize opening/read failures to a neutral ValueError without a private
  path. Keep syntax, duplicate-key, nonfinite-number, encoding and size-bound
  errors under their existing validation rules.
- Continue hashing exactly the bounded UTF-8 bytes parsed. Later path changes
  retain the existing snapshot semantics.
- Move bounded-capture and catalog read-count observation hooks to the guarded
  opener. The exact limit + 1 request, one-read counts, expected values and
  fingerprints remain asserted.

The five new methods cover ordinary UTF-8 bytes, disappearance, directory
replacement, the final-symlink race and the real FIFO replacement. FIFO and
O_NOFOLLOW cases are POSIX-specific and are skipped where those OS capabilities
are absent. Windows retains its existing path validation and descriptor
regularity checks; these tests do not establish an atomic Windows reparse-point
policy.

## Repeat the checks

~~~bash
python -m unittest discover -s tests -p 'test_json_opening.py'
python -m unittest discover -s tests -p 'test_*.py'
python scripts/check-docs.py
python scripts/build-wiki.py --check
~~~

Use the prepared Python 3.12 test environment. Final source and full
Windows/Ubuntu results are linked from the associated pull request. The failing
baseline above remains separate evidence.

New evaluation reports carry the changed evaluator source fingerprint. Existing
receipts retain their original fingerprints. Evaluation arithmetic, input/output
schemas and the frozen inference, journal, supervision, scheduler and profiling
sources are unchanged. Model/rule algorithms, configured worker limits,
dependencies and hosting files are unchanged. Generated filesystem checks do not
qualify physical-camera quality, capacity, CUDA execution or installed hardware.
