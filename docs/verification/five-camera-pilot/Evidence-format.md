# Check the pilot worksheets offline

The worksheet checker catches missing records and inconsistent numbers, IDs or
timestamps before a reviewer examines the evidence. It always reports
**field acceptance: HOLD**. A consistent worksheet packet does not establish that
a trial ran, an approval is valid, a threshold passed or the referenced evidence
is authentic.

Use Python 3.12 from a reviewed source checkout or a kit containing
[the checker](../../../edge/pilot_evidence.py). It uses only the standard library;
no model, camera connection or inference is needed. Keep the packet private.

~~~bash
python -m edge.pilot_evidence --directory "/private/pilot-packet" --input-kind field --revision FULL_40_CHARACTER_LOWERCASE_COMMIT --output "/private/new-worksheet-check.json"
~~~

Replace the two private paths and the revision placeholder. On Windows use the
same command with quoted Windows paths. The revision and input kind are
operator-supplied labels; the checker does not authenticate them or prove that
an installed kit matches that revision. Use **generated** only for generated
exercise data and **field** for recorded trial worksheets.

The directory must contain the four unchanged template headers:
[Cameras.csv](Cameras.csv), [Measurements.csv](Measurements.csv),
[Faults.csv](Faults.csv) and [Opportunity-ledger.csv](Opportunity-ledger.csv).
Copy and fill the templates privately. Do not use fabricated values to clear
missing-data issues. Blank published templates correctly report INCOMPLETE.

## Read the result

| Result | Meaning |
| --- | --- |
| CONSISTENT, exit 0 | The supplied rows satisfy this format and consistency contract. Field acceptance remains HOLD. |
| INCOMPLETE, exit 1 | Required files, values, camera records or measurements are missing. |
| INVALID, exit 1 | At least one malformed value, duplicate key, timestamp-order error or input-read failure was found. Missing-data issues may also be present. |
| Exit 2 | Invalid command arguments or the report could not be created. Choose a new writable output path; existing reports are never overwritten. |

Without --output, JSON goes to standard output. Reports contain fixed worksheet
names, row/column locations, issue codes, counts and SHA-256 digests. They omit
worksheet cell values, private directory names, evidence paths, run IDs and
journal-instance names. Review reports before sharing: hashes, counts and the
supplied source revision still describe your packet. A row number is the final
physical CSV line of that record, including quoted multiline cells; row 0 means
a file-level or inventory issue. A CSV parse failure may identify the last
completed record or file level. Counts describe supplied rows; an INVALID report
may contain partial or duplicated counts, which must not be used as trial totals.

A digest is emitted only after a complete parse and stable file checks. Inputs
are checked again after all four files are read; a changed input loses its
digest. This detects ordinary concurrent edits, not malicious tampering or an
atomic snapshot across files. Finish editing before checking, and retain the
exact four files with the report. The checker opens only those four CSV paths;
it never follows an evidence_path, reads video/journals, contacts a service,
starts a camera or changes worksheet data.

## Format and consistency rules

Use UTF-8 CSV, optionally with a UTF-8 BOM, and the exact column order.
Quoted commas, quotes and multiline cells work. Whitespace around cell values
is ignored. Each file is bounded to 256 MiB and 1,000,000 data rows; each cell
is limited to 4,096 characters and cannot contain NUL. Split larger ledgers into
explicitly named trial windows and check separate packets. Reports retain the
first 50 issues plus a suppressed-issue count. Correct the reported issues and
rerun to reveal any remaining issues.

- **Cameras:** exactly the five distinct aliases CAM-01 through CAM-05, with
  every inventory field populated. Dimensions are positive integers; FPS and
  bitrate are positive finite numbers. Use an explicit N/A only for applicable
  text fields. Owner-approval text is recorded, never verified.
- **Measurements:** at least one row for each camera; HOST is also permitted
  for shared measurements. Run, stage, OS, camera, window, gate, metric, unit and
  disposition are required. The run/stage/OS/camera/window/gate/metric tuple must
  be unique; retain reruns under distinct run/window identifiers. Dispositions
  are PASS, FAIL, HOLD or N/A. PASS and FAIL need a finite numeric measurement,
  threshold text and an evidence pointer. HOLD and N/A need an explanation in
  notes. Optional numerator/denominator values must be supplied together, with
  a nonnegative numerator and positive denominator. A measured scalar may be
  negative, for example a signed clock offset. NaN and infinity are invalid.
- **Faults:** a header-only file explicitly records no supplied drills.
  Populated rows require run, drill, camera (or HOST), approved operation, last
  good time, fault time, expected/actual disposition and an evidence pointer.
  Times must be ISO 8601 with a timezone, such as 2026-12-03T12:00:00Z. Last good
  cannot follow the fault or loss indication; restoration cannot precede the
  fault; supplied reconnect, first playable and successful analysis times
  cannot precede restoration. A verified copy may refer to an already completed
  file, so its time is not forced to follow live playback recovery.
- **Opportunities:** a header-only file explicitly records no supplied offers.
  Each row needs run, camera, sequence, generation, state at window close,
  final category and capture time. The run/camera/sequence/generation tuple
  must be unique. Use exactly one final category: committed_in_window,
  drain_completed, replaced, stale, budget_dropped, failed, pending or in_flight.
  Non-success categories need a reason. The in_flight category needs a submit
  time. Success categories need capture, submit, worker-end and parent-return
  times, an evidence pointer and a journal instance with positive journal ID.
  A failed result may have a committed journal entry without a worker-end time.
  Sequence, generation and supplied monotonic times are nonnegative integers,
  at most 2^63−1; journal IDs are positive integers with the same upper bound.
  Supplied boundaries follow capture → submit → worker end → parent return →
  consumer durable write → acknowledgment. Worker end needs submit, consumer
  durable write needs parent return, and acknowledgment needs consumer durable
  write. Journal instance and ID must appear together. An instance/ID pair can
  appear only once; different journal instances may reuse an ID.

The report preserves PASS/FAIL/HOLD/N/A counts and per-camera offer-category
counts. It does not evaluate threshold text, compare differently defined units,
calculate percentiles, independently reconcile offered counters, verify clock
synchronization or check per-stage gate/lighting/OS coverage. In particular,
five populated measurement rows do not complete the
[results checklist](Results-template.md). A reported FAIL remains visible even
when the packet is structurally consistent.

Review [the trial plan](README.md), independent counters, media/label provenance,
installed parity, proposed gates, approvals and missing evidence separately.
Checking worksheets does not authorize or execute any of the plan's field
operations.

The [generated scoring prototype](Scoring-prototype.md) is a separate offline exercise. Use this checker for recorded field worksheets.
