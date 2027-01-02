import test from 'node:test';
import assert from 'node:assert/strict';
import { measurePicture, healthIntervals, checkHealth, healthMoments, defaultHealthSettings, checkHealthSettings, healthDefinitions,
  HEALTH_SCHEMA, HEALTH_METHOD, WIDTH, HEIGHT, MAX_MOMENTS } from '../src/picture-health.mjs';
import { buildContext } from '../src/context-timeline.mjs';
import { joinParts } from '../src/recording-parts.mjs';
import { buildChapters } from '../src/chapters.mjs';
import { answerQuestion } from '../src/timeline-search.mjs';
import { wholeFixture, parentSha } from './fixtures/recording-parts.mjs';

// Hand-made grey pictures, one a second. No footage: this checks the arithmetic and the wording only.
const noise = (x, y, k) => ((Math.imul(x * 73856093 ^ y * 19349663 ^ k * 83492791, 2654435761) >>> 24) % 3) - 1; // −1, 0 or 1
// A scene with detail everywhere: posts, a horizon and shading. `dx`, `dy` slide it; `zoom` scales it about the center.
function picture({dx = 0, dy = 0, zoom = 1, light = 0, grain = 0, block = null} = {}) {
  const out = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const u = (x - WIDTH / 2) / zoom + WIDTH / 2 - dx, v = (y - HEIGHT / 2) / zoom + HEIGHT / 2 - dy;
    let value = 110 + 50 * Math.sin(u * .37) * Math.cos(v * .29) + (Math.floor(u / 9) % 2 ? 25 : -25) + (v > 30 ? -30 : 0) + light;
    if (block && x >= block && x < block + 8 && y >= 20 && y < 40) value = 230; // Something moving through the scene.
    out[y * WIDTH + x] = Math.max(0, Math.min(255, Math.round(value) + (grain ? noise(x, y, grain) : 0)));
  }
  return out;
}
const flat = value => new Uint8Array(WIDTH * HEIGHT).fill(value);
function record(pictures, {stopped = null, extent = pictures.length} = {}) {
  let before = null;
  const samples = pictures.map((p, t) => { const row = {t, ...measurePicture(p, before)}; before = p; return row; });
  return {schema:HEALTH_SCHEMA, method:HEALTH_METHOD, source_sha256:parentSha, width:WIDTH, height:HEIGHT, interval_seconds:1, extent_seconds:extent, stopped, samples};
}
const spans = (rec, settings) => healthIntervals(rec, settings).map(e => [e.kind, e.start, e.end]);

test('a steady scene with sensor grain and something moving through it has nothing to report', () => {
  const rec = record(Array.from({length:40}, (_, t) => picture({grain:t + 1, block:2 * t})));
  assert.deepEqual(spans(rec), []);
  assert.ok(rec.samples[5].change > 0 && rec.samples[5].change < 8);
});

test('a camera that is bumped sideways is a shift, between the two pictures it happened between', () => {
  // The scene slides 5 points right between second 19 and second 20, and stays there.
  const rec = record(Array.from({length:40}, (_, t) => picture({grain:t + 1, dx:t >= 20 ? 5 : 0})));
  const found = healthIntervals(rec);
  assert.deepEqual(found.map(e => [e.kind, e.start, e.end]), [['moved', 19, 20]]);
  assert.deepEqual(rec.samples[20].shift, [5, 0]);
  assert.ok(rec.samples[20].explained > .8);
  assert.deepEqual(found[0].detail, {shift_share:[.052, 0]});
  // A slow pan over four seconds is one stretch.
  const pan = record(Array.from({length:40}, (_, t) => picture({grain:t + 1, dx:Math.max(0, Math.min(4, t - 19)) * 3, dy:Math.max(0, Math.min(4, t - 19))})));
  assert.deepEqual(spans(pan), [['moved', 19, 23]]);
});

test('a zoom or a change of light everywhere is a change that no slide explains', () => {
  assert.deepEqual(spans(record(Array.from({length:30}, (_, t) => picture({grain:t + 1, zoom:t >= 12 ? 1.6 : 1})))), [['changed', 11, 12]]);
  assert.deepEqual(spans(record(Array.from({length:30}, (_, t) => picture({grain:t + 1, light:t >= 12 ? 60 : 0})))), [['changed', 11, 12]]);
});

test('dark, covered and unchanging pictures are told apart, each by its own threshold', () => {
  const list = [...Array.from({length:10}, (_, t) => picture({grain:t + 1})),   // 0-9 normal
    ...Array.from({length:6}, () => flat(8)),                                   // 10-15 dark
    ...Array.from({length:4}, (_, t) => picture({grain:t + 50})),               // 16-19 normal
    ...Array.from({length:5}, () => flat(140)),                                 // 20-24 bright but blank
    ...Array.from({length:3}, (_, t) => picture({grain:t + 70})),               // 25-27 normal
    ...Array.from({length:14}, () => picture())];                               // 28-41 exactly the same picture
  const rec = record(list);
  // Going dark, blank and back are not also reported as shifts: a picture is compared only with one that could be seen.
  assert.deepEqual(spans(rec), [['dark', 10, 16], ['covered', 20, 25], ['frozen', 28, 41]]);
  // Thresholds are adjustable, within bounds.
  assert.deepEqual(spans(rec, {...defaultHealthSettings, frozen_seconds:20}), [['dark', 10, 16], ['covered', 20, 25]]);
  assert.deepEqual(spans(rec, {...defaultHealthSettings, dark_level:5}).map(e => e[0]), ['covered', 'covered', 'frozen']);
  assert.throws(() => checkHealthSettings({...defaultHealthSettings, dark_level:0}), /Dark must be from 1 to 120/);
  for (const kind of ['dark', 'covered', 'frozen', 'moved', 'changed']) assert.ok(healthDefinitions[kind].length > 60);
  // Nine seconds without change is under the ten asked for.
  assert.deepEqual(spans(record([...Array.from({length:5}, (_, t) => picture({grain:t + 1})), ...Array.from({length:10}, () => picture()), picture({grain:9})])), []);
});

test('moments are bounded and a stored record is checked before use', () => {
  assert.deepEqual([healthMoments(90).interval, healthMoments(90).times.length], [1, 90]);
  assert.ok(healthMoments(7200).times.length <= MAX_MOMENTS);
  assert.equal(healthMoments(7200).interval, 8);
  const run = {receipt:{source_sha256:parentSha}}, good = record(Array.from({length:5}, (_, t) => picture({grain:t + 1})));
  assert.equal(checkHealth(good, run), good);
  for (const change of [r => { r.source_sha256 = 'a'.repeat(64); }, r => { r.samples[2].t = 0; }, r => { r.samples[1].blocks = [1]; }, r => { r.samples = []; }, r => { r.schema = 'x'; }, r => { r.samples[1].shift = [99, 0]; }, r => { r.stopped = 'maybe'; }]) {
    const bad = structuredClone(good); change(bad);
    assert.throws(() => checkHealth(bad, run), /do not belong to this recording/);
  }
});

// One person walks steadily to the right for two minutes. The camera is bumped between 0:59 and 1:00.
const walk = f => [{key:'a', box:[.05 + .8 * f / 1200, .3, .1, .4]}];
function timeline({fixedCamera = true, bump = true, stopped = null, count = 120} = {}) {
  const {manifest, reviews} = wholeFixture({scene:walk, parts:[{first:0, end:1200}]});
  const health = {record:record(Array.from({length:count}, (_, t) => picture({grain:t + 1, dx:bump && t >= 60 ? 6 : 0})), {stopped, extent:120})};
  return buildContext(joinParts(manifest, reviews), {patterns:{areas:[], fixedCamera}, health});
}

test('a camera move withholds direction of travel for that stretch, and says why', () => {
  const record = timeline(), texts = record.summary.map(s => s.text).join('\n');
  const moved = record.entries.filter(e => e.kind === 'picture-moved');
  assert.deepEqual(moved.map(e => [e.start, e.end, e.label]), [[59, 60, 'Picture shifted (camera moved)']]);
  // Direction is measured before and after, and marked not measured across the shift with its reason.
  const gap = record.entries.filter(e => e.channel === 'travel' && e.kind === 'not-measured');
  assert.deepEqual(gap.map(e => [e.start, e.end, e.label]), [[59, 60, 'Direction of travel: not measured (the picture shifted or changed)']]);
  const legs = record.entries.filter(e => e.kind === 'travel-right');
  assert.equal(legs.length, 2);
  assert.ok(legs[0].end <= 59 && legs[1].start >= 60, JSON.stringify(legs.map(e => [e.start, e.end])));
  // The same holds for the other position-based rows, but not for what does not depend on position.
  for (const channel of ['together', 'vehicles']) assert.deepEqual(record.entries.filter(e => e.channel === channel && e.kind === 'not-measured').map(e => [e.start, e.end]), [[59, 60]]);
  assert.equal(record.entries.filter(e => e.channel === 'near' && e.kind === 'not-measured').length, 0);
  assert.match(texts, /The picture shifted as a whole \(the camera moved\) once at 0:59\.0|once from 0:59\.0 to 1:00\.0/);
  assert.match(texts, /“This camera does not move” is ticked, but the picture shifted or changed\. Direction of travel, objects with people and vehicles stopping are not measured there, and areas may no longer fit\./);
  assert.equal(record.picture_health.shifted_while_declared_fixed, true);
  assert.ok(record.limits.some(l => l.startsWith('“This camera does not move” was ticked, but the picture shifted')));
  assert.equal(record.schema, 'intelligent-dvr.context-timeline.v10');
  // The warning and the shift each link to the entry they rest on, and a question about it is answered from it.
  const ids = new Set(record.entries.map(e => e.id));
  for (const s of record.summary) for (const id of s.refs) assert.ok(ids.has(id), id);
  assert.deepEqual(answerQuestion(record, 'camera moved').refs, ['picture-moved-1']);
  assert.ok(buildChapters(record).key_moments.some(m => m.kind === 'picture' && m.seconds === 59));
});

test('without a shift, or without the fixed-camera statement, there is no warning', () => {
  const steady = timeline({bump:false});
  assert.equal(steady.entries.filter(e => e.kind === 'travel-right').length, 1);
  assert.match(steady.summary.map(s => s.text).join('\n'), /Picture health: nothing dark, blank, unchanging or shifted at the 120 moments checked, one every 1 seconds\./);
  assert.equal(steady.picture_health.shifted_while_declared_fixed, false);
  const free = timeline({fixedCamera:false}), texts = free.summary.map(s => s.text).join('\n');
  assert.match(texts, /The picture shifted as a whole/);
  assert.doesNotMatch(texts, /is ticked/);
  assert.match(free.entries.find(e => e.channel === 'travel' && e.kind === 'not-measured').label, /the camera was not declared fixed/);
});

test('a check that stopped early leaves the rest of the picture row not measured', () => {
  const record = timeline({stopped:'stopped', count:30, bump:false});
  assert.deepEqual(record.entries.filter(e => e.channel === 'picture' && e.kind === 'not-measured').map(e => [e.start, e.end]), [[30, 120]]);
  assert.match(record.summary.map(s => s.text).join('\n'), /The picture health check stopped early\. The rest is not measured\./);
  assert.throws(() => buildContext(joinParts(...Object.values(wholeFixture({scene:walk, parts:[{first:0, end:1200}]}))), {health:{record:{schema:'nope'}}}), /do not belong to this recording/);
});

test('a saved timeline keeps the measured numbers, and drops them with a note if they do not fit', async () => {
  const {saveTimeline, openSavedTimeline, keepParts} = await import('../src/saved-timeline.mjs');
  const {manifest, reviews} = wholeFixture({scene:walk, parts:[{first:0, end:1200}]});
  const run = keepParts(joinParts(manifest, reviews), manifest, reviews);
  const health = {record:record(Array.from({length:120}, (_, t) => picture({grain:t + 1, dx:t >= 60 ? 6 : 0})), {extent:120}), settings:{...defaultHealthSettings, dark_level:30}};
  const text = saveTimeline(run, {patterns:{areas:[], fixedCamera:true}, health}).text, opened = openSavedTimeline(JSON.parse(text));
  assert.deepEqual(opened.health, health);
  assert.doesNotMatch(text, /data:image/);
  const value = JSON.parse(text); value.picture_health.record.source_sha256 = 'a'.repeat(64);
  const other = openSavedTimeline(value);
  assert.equal(other.health, null);
  assert.deepEqual(other.notes, ['The saved picture health did not belong to this recording and was left out.']);
});

test('a stopped check keeps what it measured; a check whose review was replaced gives nothing', async () => {
  const { healthJobs } = await import('../src/picture-health.mjs');
  // As measureHealth does: when told to stop it still resolves, with what it had.
  const measure = signal => new Promise(done => signal.addEventListener('abort', () => done({stopped:'stopped', samples:[1]})));
  let jobs = healthJobs(), result = jobs.run(measure);
  assert.equal(jobs.busy, true);
  jobs.stop();
  assert.deepEqual(await result, {stopped:'stopped', samples:[1]});
  assert.equal(jobs.busy, false);
  jobs = healthJobs(); result = jobs.run(measure);
  jobs.discard();
  assert.equal(await result, null);
  // A second check replaces the first, whose late result is dropped too.
  jobs = healthJobs(); const first = jobs.run(measure), second = jobs.run(measure);
  assert.equal(await first, null);
  jobs.stop();
  assert.deepEqual(await second, {stopped:'stopped', samples:[1]});
  // A failure after discard is not reported either.
  jobs = healthJobs(); result = jobs.run(signal => new Promise((_, fail) => signal.addEventListener('abort', () => fail(Error('late')))));
  jobs.discard();
  assert.equal(await result, null);
});
