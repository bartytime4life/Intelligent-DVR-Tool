import test from 'node:test';
import assert from 'node:assert/strict';
import { joinParts, parseManifest, WHOLE_SCHEMA_MOVEMENT } from '../src/recording-parts.mjs';
import { buildContext, contextAt } from '../src/context-timeline.mjs';
import { joinMovement, checkWholeMovement, wholeLanes, wholeJointsAt, movementSummary, WHOLE_MOVEMENT_SCHEMA, MAX_ROWS } from '../src/whole-movement.mjs';
import { saveTimeline, openSavedTimeline, keepParts } from '../src/saved-timeline.mjs';
import { fullSteps, keepHealth, storedHealth, storeHealth } from '../src/full-analysis.mjs';
import { wholeFixture } from './fixtures/recording-parts.mjs';

// One person stays on the left for the whole recording. Another walks right across both boundaries.
const stays = {key:'a', box:[.1, .2, .2, .5]}, walks = frame => ({key:'b', box:[.3 + frame * .001, .2, .2, .5]});
const scene = frame => [stays, walks(frame)];
const layout = [{first:0, end:100}, {first:100, end:200, lead:80}, {first:200, end:300, lead:180}];
// A body in the 320 by 240 picture, with the left wrist above the shoulder when `up`.
const body = (x, up = false) => [[x + 16, 60], [x - 16, 60], [x + 22, up ? 50 : 90], [x - 22, 90], [x + 24, up ? 25 : 120], [x - 24, 120],
  [x + 8, 120], [x - 8, 120], [x + 8, 160], [x - 8, 160], [x + 8, 200], [x - 8, 200]];
// What the service would have measured in one part: twelve moments a second over the part's own file.
function partMovement(manifest, reviews, index, {up = () => false, stopped = null, until = Infinity} = {}) {
  const part = manifest.parts[index], review = reviews.get(index), length = (part.end_frame - part.lead_frame) / 10;
  const seconds = []; for (let i = 0; i / 12 < Math.min(length, until) - 1e-9; i++) seconds.push(i / 12);
  const tracks = [...new Set(review.trace.frames.flatMap(f => f.detections.map(d => d.track)))].sort().map(track => ({track,
    joints:seconds.map(t => body(track === 1 ? 60 : 200, up(track, part.offset_seconds + t))), gaps:[]}));
  return {schema:'intelligent-dvr.movement.v1', method:'track-crop-pose-v1', source_sha256:part.part_sha256, run_id:review.trace.run_id, width:320, height:240,
    seconds, stopped, tracks, tracks_omitted:0, model:{name:'Test pose'}};
}
function fixture({movement = [{}, {}, {}], budget = {budget_seconds:3600, used_seconds:12}} = {}) {
  const {manifest, reviews} = wholeFixture({scene, parts:layout});
  manifest.schema = WHOLE_SCHEMA_MOVEMENT; manifest.movement = budget;
  const records = new Map();
  movement.forEach((m, index) => {
    if (m === null) return;
    if (m.state) { manifest.parts[index].movement = m; return; }
    manifest.parts[index].movement = {state:'completed', sha256:'a'.repeat(64), moments:1, tracks:2, tracks_omitted:0, stopped:m.stopped ?? null};
    records.set(index, partMovement(manifest, reviews, index, m));
  });
  const run = keepParts(joinParts(manifest, reviews), manifest, reviews, records);
  return {manifest, reviews, records, run, record:joinMovement(run, manifest, reviews, records)};
}
const options = {duration:30, sourceMatched:true};
const labels = (record, channel) => record.entries.filter(e => e.channel === channel && e.kind === 'not-measured').map(e => e.label);

test('movement measured in each part lands on the recording’s clock under the joined track numbers', () => {
  // Person #1 raises the left wrist from 12 to 14 seconds, which is inside part 2 and inside nothing else.
  const {run, record} = fixture({movement:[{}, {up:(track, t) => track === 1 && t >= 12 && t < 14}, {}]});
  assert.equal(record.schema, WHOLE_MOVEMENT_SCHEMA); assert.equal(record.parts.length, 3);
  checkWholeMovement(record, run);
  const {lanes, leftOut} = wholeLanes(record, run);
  assert.deepEqual(lanes.map(l => l.track), [1, 2]); assert.deepEqual(leftOut, []);
  // Measured over the whole recording, and the replay before each later part is not counted twice.
  const total = lanes[0].measured.reduce((n, [a, b]) => n + b - a, 0);
  assert.ok(Math.abs(total - 30) < .2, String(total));
  const raised = lanes[0].found.filter(e => e.kind === 'left-wrist');
  assert.equal(raised.length, 1); assert.ok(Math.abs(raised[0].start - 12) < .2 && Math.abs(raised[0].end - 14) < .2, JSON.stringify(raised));
  assert.equal(lanes[1].found.filter(e => e.kind === 'left-wrist').length, 0);
  const context = buildContext(run, {...options, people:{record, fixedCamera:false}});
  assert.ok(context.channels.some(c => c.id === 'person-1') && context.channels.some(c => c.id === 'person-2'));
  assert.equal(context.people.method, 'parts-movement-v1'); assert.equal(context.people.in_parts.parts_measured, 3);
  assert.match(context.limits.join('\n'), /Movement was measured in 3 of 3 parts, for 2 person tracks\./);
  assert.ok(contextAt(context, 13).find(c => c.channel === 'person-1').entries.some(e => e.kind === 'left-wrist'));
  assert.equal(wholeJointsAt(record, run, 12.5).length, 2);
});

test('a movement across the join between two parts is listed as two, never joined', () => {
  const {run, record} = fixture({movement:[{up:(track, t) => track === 1 && t >= 8}, {up:(track, t) => track === 1 && t < 12}, {}]});
  const raised = wholeLanes(record, run).lanes[0].found.filter(e => e.kind === 'left-wrist');
  assert.equal(raised.length, 2);
  assert.ok(raised[0].end <= 10 + 1e-6 && raised[1].start >= 10 - 1e-6, JSON.stringify(raised));
});

test('when the budget runs out, the parts and tracks left out are named and read as not measured', () => {
  const {run, record, manifest} = fixture({movement:[{}, {state:'skipped', reason:'budget'}, {state:'skipped', reason:'budget'}], budget:{budget_seconds:60, used_seconds:58}});
  parseManifest(manifest);
  const {leftOut, lanes} = wholeLanes(record, run);
  assert.deepEqual(leftOut.map(g => [g.part, g.start, g.end, g.reason, g.tracks]), [[1, 10, 20, 'budget', [1, 2]], [2, 20, 30, 'budget', [1, 2]]]);
  assert.ok(lanes[0].measured.every(([, b]) => b <= 10 + 1e-6));
  const context = buildContext(run, {...options, people:{record, fixedCamera:false}});
  assert.deepEqual(context.people.in_parts.left_out.map(g => g.part), [1, 2]);
  assert.ok(labels(context, 'person-1').some(l => /not measured \(the time allowed for movement ran out\)/.test(l)), labels(context, 'person-1').join());
  assert.match(movementSummary(record, run).join('\n'), /Not measured because the time allowed for movement ran out: parts 2, 3, with person tracks #1, #2\./);
  // The objects row is untouched by what movement could not do.
  assert.equal(context.coverage.find(c => c.channel === 'objects').status, 'measured');
});

test('a part whose movement failed, or whose record is not the one measured from that part, is not used', () => {
  const made = fixture({movement:[{}, {state:'failed', error:{code:'MOVEMENT_FAILED', message:'Movement could not be measured.'}}, {}]});
  assert.deepEqual(made.record.parts.map(p => p.reason ?? p.state), ['measured', 'failed', 'measured']);
  // A record from another part under this part's number.
  made.records.set(2, made.records.get(0));
  const swapped = joinMovement(made.run, made.manifest, made.reviews, made.records);
  assert.deepEqual(swapped.parts.map(p => p.reason ?? p.state), ['measured', 'failed', 'unverified']);
  assert.throws(() => checkWholeMovement({...made.record, run_id:'other'}, made.run), /do not belong/);
  // A run that was never asked for movement has none, which is different from movement that failed.
  const plain = wholeFixture({scene, parts:layout}), run = joinParts(plain.manifest, plain.reviews);
  assert.equal(joinMovement(run, plain.manifest, plain.reviews, new Map()), null);
});

test('a part that stopped early leaves the rest of that part not measured, with the reason', () => {
  const {run, record} = fixture({movement:[{}, {stopped:'limit', until:6}, {}]});
  const context = buildContext(run, {...options, people:{record, fixedCamera:false}});
  assert.ok(labels(context, 'person-1').some(l => /the measurement stopped at its limit/.test(l)), labels(context, 'person-1').join());
  assert.equal(context.people.stopped, 'limit');
});

test('person tracks a part did not take on are named, and rows go to measured tracks first', () => {
  const many = () => Array.from({length:14}, (_, i) => ({key:`p${i}`, box:[.02 + i * .068, .2, .05, .5]}));
  const {manifest, reviews} = wholeFixture({scene:many, parts:[{first:0, end:100}]});
  manifest.schema = WHOLE_SCHEMA_MOVEMENT; manifest.movement = {budget_seconds:3600, used_seconds:1};
  manifest.parts[0].movement = {state:'completed', sha256:'a'.repeat(64)};
  const measured = partMovement(manifest, reviews, 0);
  measured.tracks = measured.tracks.filter(t => t.track > 2); measured.tracks_omitted = 2; // As the service does past twelve people.
  const run = joinParts(manifest, reviews), record = joinMovement(run, manifest, reviews, new Map([[0, measured]]));
  const out = wholeLanes(record, run);
  assert.deepEqual(out.leftOut, [{part:0, start:0, end:10, reason:'not-chosen', tracks:[1, 2]}]);
  assert.equal(out.lanes.length, 14); assert.ok(MAX_ROWS >= 14);
  assert.deepEqual(out.lanes.find(l => l.track === 1).measured, []);
  const context = buildContext(run, {duration:10, sourceMatched:true, people:{record, fixedCamera:false}});
  assert.ok(labels(context, 'person-1').some(l => /not among those measured in this part/.test(l)), labels(context, 'person-1').join());
  assert.match(movementSummary(record, run).join('\n'), /Not measured because this track was not among those measured in this part: part 1, with person tracks #1, #2\./);
  // With more tracks than rows, the measured ones keep their rows and the rest are counted.
  const crowd = () => Array.from({length:MAX_ROWS + 4}, (_, i) => ({key:`p${i}`, box:[.01 + i * .034, .2, .03, .5]}));
  const big = wholeFixture({scene:crowd, parts:[{first:0, end:100}]});
  big.manifest.schema = WHOLE_SCHEMA_MOVEMENT; big.manifest.movement = {budget_seconds:3600, used_seconds:1};
  big.manifest.parts[0].movement = {state:'completed', sha256:'a'.repeat(64)};
  const some = partMovement(big.manifest, big.reviews, 0);
  some.tracks = some.tracks.filter(t => t.track > MAX_ROWS - 8).slice(0, 12); some.tracks_omitted = MAX_ROWS + 4 - 12;
  const bigRun = joinParts(big.manifest, big.reviews), rows = wholeLanes(joinMovement(bigRun, big.manifest, big.reviews, new Map([[0, some]])), bigRun);
  assert.equal(rows.lanes.length, MAX_ROWS); assert.equal(rows.rowsOmitted.length, 4);
  assert.ok(some.tracks.every(t => rows.lanes.some(l => l.track === t.track)));
});

test('a saved timeline keeps movement in parts and checks it again when opened', () => {
  const {run, record} = fixture();
  const saved = saveTimeline(run, {people:{record, fixedCamera:true}, patterns:{fixedCamera:true}, name:'yard.mp4', savedAt:'2027-01-01T00:00:00.000Z'});
  assert.equal(saved.movementLeftOut, false);
  const opened = openSavedTimeline(JSON.parse(saved.text));
  assert.equal(opened.people.record.schema, WHOLE_MOVEMENT_SCHEMA); assert.equal(opened.people.fixedCamera, true);
  assert.deepEqual(wholeLanes(opened.people.record, opened.run).lanes.map(l => l.track), [1, 2]);
  // With a part's record altered to name another file, that part reads as not checked.
  const value = JSON.parse(saved.text); value.whole.movement[1].record.source_sha256 = 'c'.repeat(64);
  assert.deepEqual(openSavedTimeline(value).people.record.parts.map(p => p.reason ?? p.state), ['measured', 'unverified', 'measured']);
});

test('picture health that could not run leaves its row not measured while the other rows stand', () => {
  const {run, record} = fixture();
  const context = buildContext(run, {...options, people:{record, fixedCamera:false}, health:{record:null, failed:true}});
  assert.ok(context.channels.some(c => c.id === 'picture'));
  assert.equal(context.coverage.find(c => c.channel === 'picture').status, 'not-measured');
  assert.ok(labels(context, 'picture').some(l => /the picture could not be checked/.test(l)));
  assert.equal(context.coverage.find(c => c.channel === 'objects').status, 'measured');
  assert.equal(context.coverage.find(c => c.channel === 'person-1').status, 'measured');
  assert.equal(context.picture_health, null);
});

test('the three steps are reported in plain states, and a finished picture check is kept for next time', () => {
  const say = (run, health) => fullSteps(run, health).map(s => s.state);
  assert.deepEqual(say(null), ['waiting', 'waiting', 'waiting']);
  assert.deepEqual(say({state:'running', phase:'analyzing', parts:4, parts_completed:1, movement_measured:0, movement_left_out:0}), ['running', 'waiting', 'waiting']);
  assert.deepEqual(say({state:'running', phase:'measuring', parts:4, parts_completed:2, movement_measured:1, movement_left_out:0}), ['running', 'running', 'waiting']);
  assert.deepEqual(say({state:'completed', parts:4, parts_completed:4, movement_measured:2, movement_left_out:2}, {state:'running', done:3, total:9}), ['done', 'partial', 'running']);
  assert.deepEqual(say({state:'completed', parts:4, parts_completed:3, parts_failed:1, movement_measured:3, movement_left_out:0}, {state:'failed', message:'x'}), ['partial', 'done', 'failed']);
  assert.match(fullSteps({state:'completed', parts:4, parts_completed:4, movement_measured:2, movement_left_out:2})[1].detail, /measured in 2 parts, not measured in 2/);
  const {run} = fixture(), kept = new Map(), storage = {getItem:k => kept.get(k) ?? null, setItem:(k, v) => kept.set(k, v)};
  const health = stopped => ({schema:'intelligent-dvr.picture-health.v1', method:'sampled-picture-v1', source_sha256:run.receipt.source_sha256, width:96, height:54,
    interval_seconds:1, extent_seconds:30, stopped, samples:Array.from({length:30}, (_, t) => ({t, mean:90, detail:12, change:null, blocks:null, shift:null, explained:null}))});
  assert.equal(storedHealth(run, storage), null);
  assert.equal(storeHealth(health('stopped'), storage), false); assert.equal(storedHealth(run, storage), null); // A stopped check is done again.
  assert.equal(storeHealth(health(null), storage), true);
  assert.equal(storedHealth(run, storage)?.samples.length, 30);
  kept.set([...kept.keys()][0], JSON.stringify({...health(null), source_sha256:'9'.repeat(64)}));
  assert.equal(storedHealth(run, storage), null); // Another recording's check is never used.
});

test('a part where every person track was too brief to follow names those tracks as not measured', () => {
  // The service could follow nobody in part 2 (each person seen too briefly), which is not the same as nobody being there.
  for (const reason of ['too-brief', 'no-people']) {
    const {run, record, manifest} = fixture({movement:[{}, {state:'skipped', reason}, {}]});
    assert.doesNotThrow(() => parseManifest(manifest));
    const out = wholeLanes(record, run);
    assert.deepEqual(out.leftOut, [{part:1, start:10, end:20, reason:'not-chosen', tracks:[1, 2]}]);
    assert.ok(out.lanes.find(l => l.track === 1).gaps.some(g => g.reason === 'not-chosen' && g.start === 10));
    assert.match(movementSummary(record, run).join('\n'), /Not measured because this track was not among those measured in this part: part 2, with person tracks #1, #2\./);
  }
  // A part with nobody tracked in it has nothing to name.
  const empty = wholeFixture({scene:frame => frame < 100 ? [stays] : [], parts:layout.slice(0, 2)});
  empty.manifest.schema = WHOLE_SCHEMA_MOVEMENT; empty.manifest.movement = {budget_seconds:3600, used_seconds:1};
  empty.manifest.parts[0].movement = {state:'completed', sha256:'a'.repeat(64)};
  empty.manifest.parts[1].movement = {state:'skipped', reason:'no-people'};
  const run = joinParts(empty.manifest, empty.reviews), record = joinMovement(run, empty.manifest, empty.reviews, new Map([[0, partMovement(empty.manifest, empty.reviews, 0)]]));
  assert.deepEqual(wholeLanes(record, run).leftOut.filter(g => g.part === 1), []);
});

test('the summary of movement is worked out once for a record, not on every draw', () => {
  const {run, record} = fixture();
  const first = movementSummary(record, run);
  assert.equal(movementSummary(record, run), first); // The same lines, not made again.
  // Another record, or the same record against another run, is worked out for itself.
  const other = fixture({movement:[{}, {state:'skipped', reason:'budget'}, {}]});
  assert.notDeepEqual(movementSummary(other.record, other.run), first);
  assert.notEqual(movementSummary(record, {...run}), first);
});

test('a finished picture check covers the length it was asked to check, and no more of a longer recording', () => {
  // A recording planned only up to the limit on parts: 10 s were analyzed, and the matched file turns out to be 30 s long.
  const {manifest, reviews} = wholeFixture({scene:() => [stays], parts:[{first:0, end:100}], complete:false});
  const run = joinParts(manifest, reviews);
  const health = extent => ({record:{schema:'intelligent-dvr.picture-health.v1', method:'sampled-picture-v1', source_sha256:run.receipt.source_sha256, width:96, height:54,
    interval_seconds:1, extent_seconds:extent, stopped:null, samples:Array.from({length:extent}, (_, t) => ({t, mean:90, detail:12, change:null, blocks:null, shift:null, explained:null}))}});
  const covered = (extent, duration) => buildContext(run, {duration, sourceMatched:true, health:health(extent)}).coverage.find(c => c.channel === 'picture');
  // The picture was checked for those 10 s only, so the other 20 s were never looked at.
  assert.deepEqual([covered(10, 30).status, covered(10, 30).measured_seconds, covered(10, 30).unmeasured_seconds], ['partial', 10, 20]);
  // Checked for the whole length, give or take less than one step between the two clocks: all of it is measured.
  assert.deepEqual([covered(30, 30.4).status, covered(30, 30.4).unmeasured_seconds], ['measured', 0]);
  assert.equal(covered(30, 30).status, 'measured');
});

test('a picture check that this browser cannot keep says so, and a run still measuring is not called left out', () => {
  const {run} = fixture();
  const health = stopped => ({schema:'intelligent-dvr.picture-health.v1', source_sha256:run.receipt.source_sha256, stopped, samples:[{t:0}]});
  const full = {getItem:() => null, setItem:() => { throw Error('quota'); }}, kept = new Map(), fine = {getItem:k => kept.get(k) ?? null, setItem:(k, v) => kept.set(k, v)};
  assert.match(keepHealth(health(null), full), /could not keep the picture health result.*Save timeline file/);
  assert.equal(keepHealth(health(null), fine), null);
  assert.equal(keepHealth(health('stopped'), full), null); // A stopped check is never kept, so there is nothing to warn about.
  // While the run is going, the part being measured has no answer yet. That is not "not measured".
  const going = fullSteps({state:'running', phase:'measuring', parts:2, parts_completed:2, movement_measured:1, movement_left_out:1})[1];
  assert.equal(going.state, 'running'); assert.equal(going.detail, 'measured in 1 part so far');
  // Once it is over, a part still owed its movement is reported, so the page offers to measure it.
  const over = fullSteps({state:'cancelled', parts:1, parts_completed:1, movement_measured:0, movement_left_out:1})[1];
  assert.equal(over.state, 'failed'); assert.equal(over.detail, 'measured in 0 parts, not measured in 1');
});
