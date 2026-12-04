# Catalog JSON snapshot consistency

December 3, 2026 · Generated configuration files and injected replacements

Catalog labels and rules were parsed from one read, then reopened for hashing.
A replacement between those reads paired old classes or summaries with a new
file's fingerprint. Saved training rules reopened the file once more to obtain
their display name. These choices could disagree with each other or permit
startup preparation using a file the displayed choice had not described.

[Operator guide](../../local-analysis-service.md) ·
[Catalog source](../../../edge/local_service.py) ·
[Regression cases](../../../tests/test_catalog_snapshot.py) ·
[Existing JSON snapshot reader](../../../edge/evaluation.py)

## Reproduced baseline

The runtime baseline is
[2e302839cf5228a83bd7f651aff50fd632e84d6b](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/2e302839cf5228a83bd7f651aff50fd632e84d6b).
The regression-only commit
[fda469ec9aae8c852a538f6366693dd29b2836d4](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/fda469ec9aae8c852a538f6366693dd29b2836d4)
changes tests only.
[Ubuntu](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47228726120/job/144689807418)
and
[Windows](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/47228726120/job/144689808002)
each ran 622 tests and reproduced ten failing cases/subcases; Windows retained
86 platform-specific skips. Labels/rules were opened twice, and trained rules
three times. Replacement hooks produced mismatched hashes or names. Live startup
reached the fake worker factory, and recorded-job preparation reported
ANALYSIS_FAILED instead of identifying CONFIG_CHANGED.

No real worker or inference was started by these hooks. Their factories raise
an assertion if reached, and all inputs are temporary generated files.

## Corrected contract

- Capture and strictly parse each labels/rules file once, within the existing
  64 KiB bound, and use the SHA-256 of those exact captured UTF-8 bytes.
- Derive classes, summaries, training references and fallback training names
  from that parsed value. Retain an explicit catalog/group name when supplied.
- Preserve byte fingerprints, including formatting and non-ASCII text;
  canonicalized JSON is not substituted for the captured file.
- If the on-disk file differs at startup, the existing recorded-analysis and
  live-AI fingerprint guards refuse it with CONFIG_CHANGED before worker start.
  Review the updated choices after an explicit service restart.
- Reuse the existing snapshot reader without changing its strict JSON rules or
  the evaluator. This does not make the multi-file catalog an atomic snapshot
  or authenticate who wrote its files.

Nine regression methods cover labels/rules binding, both training-name races,
single-read counts, recorded/live refusal before worker start, and stable
UTF-8 metadata with explicit display names. The fix includes merged PR #135's
model-loading guards without changing them.

## Repeat the checks

~~~bash
python -m unittest discover -s tests -p 'test_catalog_snapshot.py'
python -m unittest discover -s tests -p 'test_*.py'
python scripts/check-docs.py
python scripts/build-wiki.py --check
~~~

Use the prepared Python 3.12 test environment. Final source and complete
Windows/Ubuntu validation are linked from the associated pull request; the
failing baseline above remains separate evidence.

The frozen inference, journal, supervision, scheduler and profiling files,
model/rule algorithms, configured limits, dependency pins and hosting files
remain unchanged. Original configurations and recordings are not modified by
catalog loading. Generated checks do not qualify camera quality, physical
capacity, CUDA execution or installed-host behavior.
