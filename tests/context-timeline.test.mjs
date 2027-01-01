import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecognition } from '../src/recognition.mjs';
import { readKinescope } from '../src/kinescope.mjs';
import { buildContext, contextAt, contextExport, clock, CONTEXT_SCHEMA, MAX_ENTRIES } from '../src/context-timeline.mjs';
import { recognitionFixture } from './fixtures/recognition.mjs';
import { withSourceTimes } from './fixtures/timed-recording.mjs';

const hash = 'a'.repeat(64);
const person = (track, x = .1) => ({label:'person', score:.9, box:[x, .2, .2, .5], ...(track ? {track} : {})});

// Ten samples per second for `rows.length` samples; rows list the track IDs seen.
function tracked(rows, {state = 'completed', events = []} = {}) {
  const value = recognitionFixture(), part = {state, frames_read:rows.length, fps_metadata:10, stride:1, events};
  Object.assign(value.receipt, part, {frames_analyzed:rows.length}); Object.assign(value.trace, part);
  value.trace.frames = rows.map((ids, i) => ({frame_index:i, seconds:i / 10, width:320, height:240, detections:ids.map(id => person(id, id / 10))}));
  const tracks = [...new Set(rows.flat())].sort().map(id => {
    const at = rows.flatMap((ids, i) => ids.includes(id) ? [i / 10] : []), first = at[0], last = at.at(-1);
    return {id, label:'person', first_seconds:first, last_seconds:last, duration_seconds:last - first, hits:at.length, path:[], zones:{}};
  });
  const d = tracks.map(t => t.duration_seconds).sort((a, b) => a - b), m = Math.floor(d.length / 2);
  value.trace.tracking = {schema:'intelligent-dvr.tracks.v1', method:'bytetrack-style-iou-kalman-v3', tracks_dropped:0, tracks,
    classes:d.length ? {person:{tracks:d.length, longest_duration_seconds:d.at(-1), median_duration_seconds:d.length % 2 ? d[m] : (d[m - 1] + d[m]) / 2}} : {}};
  return parseRecognition(value);
}
function movement({duration = 2, change = () => {}, sourceHash = hash, pose} = {}) {
  const samples = Array.from({length:Math.ceil((duration - .001) * 12)}, (_, i) => ({t:i / 12, gap:i === 8 ? .2 : 0, wrist:i >= 6 && i <= 9 ? .6 : 0, tilt:null}));
  change(samples);
  const raw = {schema:'kinescope.review.v2', source:'local single clip', model:'MediaPipe Holistic 0.5.1675471629', reviewRequired:true,
    source_sha256:sourceHash, durationSeconds:duration, samples, visualSpeechGuess:'secret words', speechTiming:'continuous-pts-v1', ...(pose ? {pose} : {})};
  return {hash:sourceHash, data:readKinescope(JSON.stringify(raw), sourceHash, duration)};
}
const twoSeconds = ids => tracked(Array.from({length:20}, () => ids));
const texts = record => record.summary.map(s => s.text).join('\n');

test('one recording gives one ordered record that joins objects, rules and movement', () => {
  const run = tracked(Array.from({length:20}, (_, i) => i < 10 ? [1, 2] : [1]), {events:[
    {id:'first', camera:'test-recording', label:'person', score:.9, seconds:.5, started_seconds:0, rule:'person present in Door for 0.5s', review_required:true}]});
  const record = buildContext(run, {movement:movement(), duration:2, sourceMatched:true});
  assert.equal(record.schema, CONTEXT_SCHEMA); assert.equal(record.live, null); assert.equal(record.source.kind, 'recording'); assert.equal(record.qualification, 'HOLD');
  const found = record.entries.filter(e => !/measured/.test(e.kind));
  assert.deepEqual(found.map(e => e.kind), ['track', 'track', 'mouth', 'rule', 'wrist']);
  assert.ok(found.every((e, i) => !i || e.start >= found[i - 1].start));
  assert.equal(found.find(e => e.kind === 'rule').sample, 5);
  assert.match(texts(record), /2 “person” tracks, at most 2 in view at once\. The longest is from 0:00\.0 to 0:01\.9\./);
  assert.match(texts(record), /The rule “person present in Door for 0\.5s” was met once at 0:00\.5\./);
  assert.match(texts(record), /A wrist was raised while the mouth was moving, first at 0:00\.5\./);
});

test('every sentence names existing entries, and every entry has a moment to open', () => {
  for (const options of [{}, {movement:movement(), duration:2}, {movement:movement({change:s => s.forEach(p => { p.gap = null; p.wrist = null; })})}]) {
    for (const run of [twoSeconds([1]), twoSeconds([]), parseRecognition(recognitionFixture())]) {
      const record = buildContext(run, options), ids = new Set(record.entries.map(e => e.id));
      assert.equal(ids.size, record.entries.length);
      for (const s of record.summary) { assert.ok(s.refs.length, s.text); assert.ok(s.refs.every(id => ids.has(id)), s.text); }
      for (const e of record.entries) assert.ok(e.sample === null || run.trace.frames[e.sample], e.id);
    }
  }
});

test('measurements from a different recording are refused', () => {
  assert.throws(() => buildContext(twoSeconds([1]), {movement:movement({sourceHash:'b'.repeat(64)})}), /different recording/);
  assert.throws(() => buildContext(twoSeconds([1]), {movement:{...movement({sourceHash:'b'.repeat(64)}), hash}}), /different recording/);
});

test('unmeasured time is stated as not measured, never as nothing found', () => {
  const none = buildContext(twoSeconds([1]), {duration:2});
  assert.match(texts(none), /Mouth movement: not measured anywhere in this recording\./);
  assert.doesNotMatch(texts(none), /Mouth movement: nothing found/);
  assert.deepEqual(contextAt(none, 1).map(c => c.status), ['found', 'not-measured', 'not-measured', 'not-measured']);

  // Mouth hidden for the second half. The same absence of movement reads differently on each side.
  const half = buildContext(twoSeconds([]), {duration:2, movement:movement({change:s => s.forEach((p, i) => { p.gap = i < 12 ? 0 : null; })})});
  const at = t => Object.fromEntries(contextAt(half, t).map(c => [c.channel, c.status]));
  assert.deepEqual(at(.5), {objects:'nothing-found', mouth:'nothing-found', arms:'found', posture:'not-measured'});
  assert.equal(at(1.5).mouth, 'not-measured'); assert.equal(at(1.5).arms, 'nothing-found');
  assert.match(texts(half), /Mouth movement: nothing found in the 1\.0 seconds that could be measured\./);
  assert.match(texts(half), /Mouth movement: not measured for 1\.0 of 2\.0 seconds\./);
});

test('a stopped analysis leaves the rest of the recording unmeasured', () => {
  const run = tracked(Array.from({length:20}, () => [1]), {state:'partial'});
  const record = buildContext(run, {duration:10});
  const gap = record.entries.find(e => e.kind === 'not-measured' && e.channel === 'objects');
  assert.deepEqual([gap.start, gap.end, gap.sample], [2, 10, 19]);
  assert.match(texts(record), /were not measured from 0:02\.0 to 0:10\.0\./);
  assert.equal(contextAt(record, 5)[0].status, 'not-measured');
  // With no known length the record says so instead of implying full coverage.
  assert.match(texts(buildContext(run)), /full length of the recording is not known/);
  // A wrong, shorter or infinite player length cannot hide analyzed samples.
  for (const duration of [Infinity, NaN, .5]) assert.equal(buildContext(run, {duration}).time.length_known, false);
});

test('a limit close to the end still leaves its tail unmeasured', () => {
  const value = recognitionFixture(); value.receipt.state = value.trace.state = 'partial';
  const record = buildContext(parseRecognition(value), {duration:1}); // Six frames read at 10 FPS, every fifth analyzed.
  assert.deepEqual(record.coverage[0], {channel:'objects', status:'partial', measured_seconds:.6, unmeasured_seconds:.4});
  assert.equal(contextAt(record, .9)[0].status, 'not-measured');
  // The same samples from a finished analysis cover the whole second.
  assert.equal(buildContext(parseRecognition(recognitionFixture()), {duration:1}).coverage[0].status, 'measured');
});

test('a gap far from any analyzed sample opens at its own time', () => {
  const run = parseRecognition(recognitionFixture()); // Samples at 0 and 0.5 seconds only.
  const record = buildContext(run, {duration:10, movement:movement({duration:10, change:s => s.forEach((p, i) => { if (i >= 72) p.gap = null; })})});
  const gap = record.entries.find(e => e.kind === 'not-measured' && e.channel === 'mouth');
  assert.deepEqual([gap.start, gap.end, gap.sample], [6, 10, null]);
});

test('one sample at time zero still gives every sentence an entry', () => {
  const value = recognitionFixture();
  for (const part of [value.receipt, value.trace]) part.frames_read = 1;
  value.receipt.frames_analyzed = 1; value.trace.frames.length = 1;
  const record = buildContext(parseRecognition(value));
  assert.ok(record.time.extent_seconds > 0); assert.ok(record.summary.every(s => s.refs.length));
});

test('a lost track keeps its gap', () => {
  const run = tracked(Array.from({length:20}, (_, i) => i >= 5 && i < 9 ? [] : [1]));
  const record = buildContext(run, {duration:2}), track = record.entries.find(e => e.kind === 'track');
  assert.deepEqual(track.segments, [[0, .4], [.9, 1.9]]); assert.equal(track.samples_missed, 4);
  assert.equal(contextAt(record, .6)[0].status, 'nothing-found'); assert.equal(contextAt(record, 1)[0].status, 'found');
});

test('tracks that follow one another are not counted as in view together', () => {
  const run = tracked(Array.from({length:20}, (_, i) => i < 10 ? [1] : [2]));
  assert.match(texts(buildContext(run)), /2 “person” tracks, at most 1 in view at once/);
});

test('results without tracks are listed as sightings above a fixed score', () => {
  const record = buildContext(parseRecognition(recognitionFixture()));
  assert.deepEqual(record.entries.filter(e => e.kind === 'sighting').map(e => [e.label, e.start, e.end]), [['car', 0, 0], ['person', 0, 0]]);
  assert.match(texts(record), /“car” was detected at 0:00\.0\./);
  assert.ok(record.limits.some(l => /estimated from the frame rate/.test(l)));
});

test('entries use the verified source clock when the recording has one', () => {
  const record = buildContext(parseRecognition(withSourceTimes(recognitionFixture())));
  assert.equal(record.time.basis, 'source-pts'); assert.equal(record.time.extent_seconds, .8); assert.equal(record.coverage[0].status, 'measured');
});

test('review decisions appear beside the rule, and the source results stay unchanged', () => {
  const run = parseRecognition(recognitionFixture()), before = JSON.stringify(run.receipt);
  const record = buildContext(run, {reviews:[{...run.events[0], status:'dismissed'}]});
  assert.equal(record.entries.find(e => e.kind === 'rule').review, 'dismissed');
  assert.match(texts(record), /met once at 0:00\.0 \(1 dismissed in review\)/);
  assert.equal(JSON.stringify(run.receipt), before);
});

test('posture needs body joints, and changes need a declared fixed camera', () => {
  // Shoulders, elbows, wrists, hips, knees, ankles for a standing figure.
  const joints = [[140,100],[180,100],[138,130],[182,130],[138,160],[182,160],[148,180],[172,180],[148,230],[172,230],[148,280],[172,280]];
  const pose = {schema:'kinescope.pose.v1', fixedCamera:false, width:320, height:300, points:Array(24).fill(joints)};
  const record = buildContext(twoSeconds([1]), {duration:2, movement:movement({pose})});
  assert.match(texts(record), /Standing-like posture once from 0:00\.0 to 0:01\.9\./);
  assert.equal(record.movement.fixed_camera_declared, false);
  assert.ok(record.limits.some(l => /not linked to a track/.test(l)));
});

test('the export carries no speech guess and no joint coordinates', () => {
  const text = contextExport(buildContext(twoSeconds([1]), {movement:movement(), duration:2}), '2027-01-01T00:00:00.000Z');
  assert.doesNotMatch(text, /secret words|"points"|"joints"/);
  const value = JSON.parse(text);
  assert.equal(value.schema, CONTEXT_SCHEMA); assert.equal(value.source.sha256, hash); assert.equal(value.generated_at, '2027-01-01T00:00:00.000Z');
});

test('a full list marks the rest as unmeasured instead of empty', () => {
  const value = recognitionFixture(), n = 10000;
  Object.assign(value.receipt, {frames_read:n, stride:1, frames_analyzed:n, events:[]}); Object.assign(value.trace, {frames_read:n, stride:1, events:[]});
  value.trace.frames = Array.from({length:n}, (_, i) => ({frame_index:i, seconds:i / 10, width:320, height:240,
    detections:[{...person(), label:i % 2 ? 'dog' : 'cat'}]}));
  const record = buildContext(parseRecognition(value), {duration:1000});
  assert.equal(record.entries.filter(e => e.kind === 'sighting').length, MAX_ENTRIES);
  assert.equal(record.entries_omitted, 5000);
  assert.equal(contextAt(record, 900)[0].status, 'not-measured');
});

test('clock reads minutes, seconds and tenths without rounding to sixty', () => {
  assert.deepEqual([0, 9.96, 59.97, 61.25, 600].map(clock), ['0:00.0', '0:10.0', '1:00.0', '1:01.3', '10:00.0']);
});

// Person 1 crosses the door twice; person 2 stands beside it. Two samples would be too few, so 10 a second.
const crossing = (options = {}) => {
  const run = tracked([...'1111111111555555555511111111115555555555'].map(() => [1, 2]), options);
  run.trace.frames.forEach((f, i) => { f.detections[0].box = [Math.floor(i / 10) % 2 ? .5 : .1, .2, .1, .5]; f.detections[1].box = [.55, .2, .1, .5]; });
  return run;
};
const patterns = {areas:[{name:'Door', rect:[.45, 0, .12, 1]}], fixedCamera:true, settings:{away_seconds:1}};

test('patterns join the record with their definitions, thresholds and evidence', () => {
  const record = buildContext(crossing(), {patterns, duration:4}), ids = new Set(record.entries.map(e => e.id));
  assert.match(texts(record), /Door: 1 track, 2 visits\. The longest is person #1, 0\.9 seconds from 0:01\.0 to 0:01\.9\./);
  assert.match(texts(record), /Door was entered twice, first at 0:01\.0, by person #1\./);
  assert.match(texts(record), /Person #1 came back to Door once after leaving, next at 0:03\.0\./);
  assert.match(texts(record), /Movement toward screen right twice, first/);
  for (const e of record.entries) for (const id of e.refs || []) assert.ok(ids.has(id), `${e.id} -> ${id}`);
  for (const s of record.summary) assert.ok(s.refs.length && s.refs.every(id => ids.has(id)), s.text);
  assert.equal(record.patterns.settings.away_seconds, 1); assert.ok(record.patterns.definitions.return);
  // The time outside between two visits is not shown as time inside.
  assert.equal(contextAt(record, 2.5).find(c => c.channel === 'areas').status, 'nothing-found');
  assert.ok(record.limits.some(l => /does not show that they know each other/.test(l)));
});

test('patterns left out of a full list are not measured, also when a sampling gap follows', () => {
  const run = twoSeconds([1]), frame = run.trace.frames[0], box = frame.detections[0];
  run.trace.frames = Array.from({length:3000}, (_, i) => ({...frame, frame_index:i, seconds:i * .5 + (i > 2798 ? 50 : 0),
    detections:[{...box, box:[i % 2 ? .1 : .5, .1, .1, .5]}]}));
  const record = buildContext(run, {patterns:{areas:[{name:'Door', rect:[.5, 0, .3, 1]}], settings:{settle_seconds:0}}});
  const first = record.entries.find(e => e.channel === 'areas' && e.kind === 'not-measured');
  assert.ok(first.start < 1000, JSON.stringify(first));
  for (const t of [1000, 1390, 1420, 1480]) assert.equal(contextAt(record, t).find(c => c.channel === 'areas').status, 'not-measured', String(t));
});

test('patterns that could not be worked out say so', () => {
  const state = (run, value) => Object.fromEntries(buildContext(run, {patterns:value, duration:2}).coverage.map(c => [c.channel, c.status]));
  const plain = {areas:[], fixedCamera:false};
  assert.deepEqual((({areas, travel, near}) => [areas, travel, near])(state(twoSeconds([1]), plain)), ['not-measured', 'not-measured', 'measured']);
  const old = buildContext(parseRecognition(recognitionFixture()), {patterns});
  assert.ok(old.entries.some(e => e.channel === 'near' && /these results have no tracks/.test(e.label)));
  // A stopped analysis and a hole in the samples are both unmeasured time.
  const sparse = twoSeconds([1]); sparse.trace.frames.forEach((f, i) => { if (i > 9) f.seconds += 5; });
  const gaps = buildContext(sparse, {patterns}).entries.filter(e => e.kind === 'not-measured' && e.channel === 'areas');
  assert.ok(gaps.some(e => e.start === .9 && e.end === 6 && /no picture was checked often enough/.test(e.label)), JSON.stringify(gaps));
  assert.equal(buildContext(twoSeconds([1])).patterns, null);
});
