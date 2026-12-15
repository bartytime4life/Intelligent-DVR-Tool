# Reconcile a split recording

Use this offline check for one camera and one requested time window. It reads
a small local manifest and the [byte-check receipts](../../oem-field-acceptance.md)
from previously compared files. It does not open the videos or connect to a DVR.

1. Stage only approved, completed files. Preserve every segment and its original.
   For each pair of original and backup run the existing byte check. Use the same
   app revision, verifier and input kind throughout. Keep all JSON receipts together
   in a private folder. Use simple names such as `part-1.json`.
2. From the original export record, establish the camera and time zone. Convert
   the requested range and each segment to UTC. Resolve daylight-saving ambiguity
   with the operator. Use `null` for an unknown segment endpoint. Never infer a
   time from file modification dates. Keep codec, dimensions, camera alias and
   original time zone in separate private notes.
3. Save a manifest beside the receipts. Replace both sample hashes with the
   matching original file SHA-256 values and use `oem` only for OEM receipts.
   Use each source once. Each segment references a sibling JSON file with a
   simple stem of 1–80 letters, digits, underscores or hyphens.

```json
{
  "schema": "intelligent-dvr.export-window.v1",
  "input_kind": "generated",
  "start": "2026-12-01T12:00:00Z",
  "end": "2026-12-01T12:02:00Z",
  "segments": [
    {
      "start": "2026-12-01T12:00:00Z",
      "end": "2026-12-01T12:01:00Z",
      "receipt": "part-1.json",
      "source_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    },
    {
      "start": "2026-12-01T12:01:02Z",
      "end": "2026-12-01T12:02:00Z",
      "receipt": "part-2.json",
      "source_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    }
  ]
}
```

From the project root, using the project Python environment, substitute private paths.

```sh
python -m edge.export_continuity --manifest private/window.json --output private/result.json
```

| Exit | Meaning | Operator action |
|---|---|---|
| 0 | ALIGNED | Declared times cover the window once. Decode each file and verify scene, boundary frames and timestamps against the VMS. |
| 1 | REVIEW | Inspect uncovered or overlapping ranges, unknown times, repeated source hashes and segments entirely outside the window. Preserve the original evidence. |
| 2 | Invalid inputs or output unavailable | Check receipt status, hashes, revision, input kind, times and output location. Choose a new result filename. |

With matching receipts the example yields REVIEW. The uncovered interval
`[60000000, 62000000]` starts 60 seconds into the window and lasts two seconds.
Offsets are integer microseconds from the requested start. Ranges include their
start and exclude their end. Adjacent segments meet exactly. Rows are numbered
from 1 in manifest order. Known intervals are clipped to the requested range.
Unknown intervals never fill gaps. Repeated bytes require review even when the
declared times are adjacent. Uncovered time may reflect event-based recording,
clock differences or missing files. Resolve the cause before drawing conclusions.

The limit is 256 segments, a 256 KiB manifest and 64 KiB per receipt. Timestamps
require a UTC Z suffix and support up to six fractional digits. The result binds
the exact manifest and receipt bytes by SHA-256. Keep it private. Input files are
unsigned and can become stale. Recheck changed media using the byte verifier.
The checker cannot establish camera identity, clock accuracy, missing frames
within a segment, authenticity or field acceptance.

Run generated controls with
`python -m unittest discover -s tests -p test_export_continuity.py`.
