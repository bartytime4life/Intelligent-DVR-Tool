import test from 'node:test';
import assert from 'node:assert/strict';
import { joinParts, parseManifest, wholeLabel, wholeGaps, JOIN_METHOD } from '../src/recording-parts.mjs';
import { buildContext, contextAt, CONTEXT_SCHEMA } from '../src/context-timeline.mjs';
import { buildContextAsync, joinPartsAsync, heavy } from '../src/timeline-builder.mjs';
import { coverageLabel } from '../src/media-coverage.mjs';
import { wholeFixture, partReview, parentSha } from './fixtures/recording-parts.mjs';

// One box stays on the left. Another walks right, a little each picture, across both boundaries.
const stays = {key:'a', box:[.1, .2, .2, .5]};
const walks = frame => ({key:'b', box:[.3 + frame * .001, .2, .2, .5]});
const scene = frame => [stays, walks(frame)];
// Three parts of 100 pictures at 10 per second, sampled every 5. Later parts replay 20 pictures first.
const three = (change = {}) => wholeFixture({scene, ...change, parts:change.parts ?? [{first:0, end:100}, {first:100, end:200, lead:80}, {first:200, end:300, lead:180}]});
const texts = record => record.summary.map(s => s.text).join('\n');
const options = {patterns:{areas:[], settings:{}, fixedCamera:true}, duration:30, sourceMatched:true};

test('parts join into one record on the recording’s own clock', () => {
  const {manifest, reviews} = three();
  const run = joinParts(manifest, reviews);
  // Each part contributes only the samples it owns: the replayed ones belong to the part before.
  assert.equal(run.trace.frames.length, 60);
  assert.deepEqual(run.trace.frames.map(f => f.frame_index), Array.from({length:60}, (_, i) => i * 5));
  assert.deepEqual(run.trace.frames.map(f => f.part), [...Array(20).fill(0), ...Array(20).fill(1), ...Array(20).fill(2)]);
  assert.ok(run.trace.frames.every((f, i) => Math.abs(f.seconds - i * .5) < 1e-9 && f.source_seconds === f.seconds && f.source_end_seconds > f.seconds));
  assert.ok(run.timeline.every((t, i) => t.seconds === run.trace.frames[i].seconds && t.frameIndex === i * 5 && t.endSeconds > t.seconds));
  assert.equal(run.receipt.source_sha256, parentSha); assert.equal(run.trace.source_sha256, parentSha);
  assert.equal(run.receipt.state, 'completed'); assert.equal(run.receipt.frames_read, 300); assert.equal(run.receipt.frames_analyzed, 60);
  assert.equal(run.whole.method, JOIN_METHOD); assert.deepEqual(run.whole.gaps, []);
  assert.deepEqual(run.whole.parts.map(p => [p.state, p.start, p.end, p.samples]), [['measured', 0, 10, 20], ['measured', 10, 20, 20], ['measured', 20, 30, 20]]);
  assert.equal(run.whole.interval_seconds, .5);
  assert.equal(wholeLabel(run), 'All 3 parts analyzed and joined');
  assert.equal(coverageLabel(run.receipt), 'Every part analyzed · frame times verified part by part');
});

test('a track number carries across a boundary when its box agrees on the pictures both parts saw', () => {
  const {manifest, reviews} = three();
  // Each part numbered its own tracks from 1. The walking box is number 2 in every part.
  assert.deepEqual([...reviews.values()].map(r => r.trace.tracking.tracks.map(t => t.id)), [[1, 2], [1, 2], [1, 2]]);
  const run = joinParts(manifest, reviews);
  assert.deepEqual(run.tracking.tracks.map(t => [t.id, t.first_seconds, t.last_seconds, t.hits, t.duration_seconds]), [[1, 0, 29.5, 60, 29.5], [2, 0, 29.5, 60, 29.5]]);
  assert.equal(run.whole.links, 4); assert.deepEqual(run.whole.breaks, []);
  assert.ok(run.trace.frames.every(f => f.detections.map(d => d.track).join() === '1,2'));
  assert.deepEqual(run.tracking.classes, {person:{tracks:2, median_duration_seconds:29.5, longest_duration_seconds:29.5}});
  assert.equal(run.tracking.byId.get(2).path.length <= 64, true);
  const record = buildContext(run, options);
  assert.equal(record.schema, CONTEXT_SCHEMA); assert.equal(record.source.kind, 'recording-in-parts');
  assert.match(texts(record), /The recording was analyzed in 3 parts, joined here into one timeline\./);
  assert.match(texts(record), /2 “person” tracks, at most 2 in view at once\. The longest is from 0:00\.0 to 0:29\.5\./);
  assert.doesNotMatch(texts(record), /could not be carried|not measured from/);
  assert.equal(record.entries.filter(e => e.kind === 'track').length, 2);
  assert.deepEqual(record.whole.parts.map(p => p.state), ['measured', 'measured', 'measured']);
  assert.ok(record.limits.some(l => /carries from one part to the next only when its box overlaps by at least 50%/.test(l)));
});

test('a box that does not agree gets a new number and a stated break, never a guessed link', () => {
  // In the second part the walking box is somewhere else on the shared pictures, as after a tracker swap.
  const {manifest, reviews} = wholeFixture({scene, parts:[{first:0, end:100}, {first:100, end:200, lead:80}]});
  reviews.set(1, partReview({index:1, lead:80, end:200, scene:frame => [stays, {key:'c', box:[.7, .2, .2, .5]}]}));
  const run = joinParts(manifest, reviews);
  assert.equal(run.whole.links, 1);
  assert.deepEqual(run.whole.breaks, [{seconds:10, part:1, label:'person', reason:'no-match', compared:'same-pictures', track:3}]);
  assert.deepEqual(run.tracking.tracks.map(t => [t.id, t.first_seconds, t.last_seconds]), [[1, 0, 19.5], [2, 0, 9.5], [3, 10, 19.5]]);
  const record = buildContext(run, {...options, duration:20});
  assert.match(texts(record), /Track numbers could not be carried across a part boundary once, first at 0:10\.0\. A number that starts there may be a box that was followed before\./);
  const stop = record.entries.find(e => e.kind === 'break');
  assert.equal(stop.start, 10); assert.equal(stop.sample, 20); assert.match(stop.label, /person #3: the number starts again here/);
  // A break is a note about numbering. It is not something seen at that moment.
  assert.deepEqual(contextAt(record, 10).find(c => c.channel === 'objects').entries.map(e => e.kind), ['track', 'track']);
  for (const sentence of record.summary) for (const id of sentence.refs) assert.ok(record.entries.some(e => e.id === id));
});

test('with nothing replayed before a part, whatever is in its first picture is marked as a break', () => {
  const {manifest, reviews} = wholeFixture({scene, parts:[{first:0, end:100}, {first:100, end:200}]});
  const run = joinParts(manifest, reviews);
  assert.equal(run.whole.links, 0);
  assert.deepEqual(run.whole.breaks.map(b => [b.reason, b.track, b.seconds]), [['no-overlap', 3, 10], ['no-overlap', 4, 10]]);
});

test('parts whose samples fall on different pictures are compared at the nearest ones', () => {
  // The second part starts 18 pictures early, so its samples sit between those of the first.
  const {manifest, reviews} = wholeFixture({scene, parts:[{first:0, end:100}, {first:100, end:200, lead:82}]});
  const run = joinParts(manifest, reviews);
  assert.equal(run.whole.links, 2); assert.deepEqual(run.whole.breaks, []);
  assert.deepEqual(run.trace.frames.slice(19, 22).map(f => f.frame_index), [95, 102, 107]);
  assert.equal(run.tracking.tracks.length, 2);
});

test('a rule met before a part began is not reported again, and one met inside it keeps its own time', () => {
  const {manifest, reviews} = three({parts:[
    {first:0, end:100, events:[{id:'first', frame:10}]},
    // Fresh rule state meets the rule again one second into the replay. That time belongs to the first part.
    {first:100, end:200, lead:80, events:[{id:'replayed', frame:10}, {id:'second', frame:50}]},
    {first:200, end:300, lead:180, events:[{id:'replayed-again', frame:10}]}]});
  const run = joinParts(manifest, reviews);
  assert.deepEqual(run.receipt.events.map(e => [e.id, e.seconds, e.frame_index, e.part]), [['first', 1, 10, 0], ['second', 13, 130, 1]]);
  assert.deepEqual(run.eventFrames, [2, 26]);
  assert.deepEqual(run.events.map(e => [e.id, e.seconds, e.frameIndex, e.time, e.presentationSeconds, e.presentationFrame, e.provenance.source_sha256, e.provenance.state]),
    [['import-first', 1, 10, 'Clip +1.000000s · frame 10', 1, 10, parentSha, 'completed'], ['import-second', 13, 130, 'Clip +13.000000s · frame 130', 13, 130, parentSha, 'completed']]);
  const record = buildContext(run, options);
  assert.match(texts(record), /The rule “person present in yard for 1s” was met twice, first at 0:01\.0\./);
  assert.deepEqual(record.entries.filter(e => e.kind === 'rule').map(e => [e.start, e.sample]), [[1, 2], [13, 26]]);
});

test('a missing part reads as not measured, with its reason, and nothing is followed across it', () => {
  for (const [state, reason, words] of [['planned', 'part-waiting', 'this part has not been analyzed yet'], ['failed', 'part-failed', 'this part could not be analyzed'],
    ['skipped', 'NO_CUT_POINT', 'the file has no clean place to cut within one part']]) {
    const {manifest, reviews} = three({parts:[{first:0, end:100}, {first:100, end:200, lead:80, state, ...(state === 'skipped' ? {reason:'NO_CUT_POINT'} : {})}, {first:200, end:300, lead:200}]});
    const run = joinParts(manifest, reviews);
    assert.deepEqual(run.whole.gaps, [{start:10, end:20, reason, part:1}]);
    assert.equal(run.receipt.state, 'partial'); assert.equal(wholeLabel(run), 'PARTIAL · 2 of 3 parts analyzed');
    assert.equal(coverageLabel(run.receipt), 'PARTIAL · some of the recording has no result');
    assert.equal(run.trace.frames.length, 40);
    // Numbers start again after the gap. That is not called a break: nothing was seen in between.
    assert.deepEqual(run.tracking.tracks.map(t => [t.id, t.first_seconds, t.last_seconds]), [[1, 0, 9.5], [2, 0, 9.5], [3, 20, 29.5], [4, 20, 29.5]]);
    assert.deepEqual(run.whole.breaks, []); assert.equal(run.whole.links, 0);
    const record = buildContext(run, options);
    assert.match(texts(record), new RegExp(`People and objects were not measured from 0:10\\.0 to 0:20\\.0 \\(${words}\\)\\.`));
    assert.match(texts(record), /2 of 3 parts of the recording have a result\. The rest is marked not measured\./);
    const gap = record.entries.find(e => e.kind === 'not-measured' && e.channel === 'objects');
    assert.deepEqual([gap.start, gap.end, gap.label], [10, 20, `People and objects: not measured (${words})`]);
    assert.equal(contextAt(record, 15).find(c => c.channel === 'objects').status, 'not-measured');
    assert.equal(contextAt(record, 5).find(c => c.channel === 'objects').status, 'found');
    // No track is drawn through the gap, and patterns do not claim that time either.
    assert.ok(record.entries.filter(e => e.kind === 'track').every(e => e.end <= 9.5 || e.start >= 20));
    assert.deepEqual(record.coverage.find(c => c.channel === 'near').unmeasured_seconds >= 10, true);
    assert.ok(record.limits.some(l => /After a part that was not measured, track numbers start again/.test(l)));
    assert.equal(record.analysis.state, 'partial');
  }
  assert.equal(Object.values(wholeGaps).every(text => typeof text === 'string' && !/[.!]$/.test(text)), true);
});

test('a saved result that is not the part it claims to be is refused as a gap', () => {
  const broken = change => { const value = three(); change(value); return joinParts(value.manifest, value.reviews).whole.gaps.map(g => [g.part, g.reason]); };
  assert.deepEqual(broken(v => { v.manifest.parts[1].part_sha256 = '9'.repeat(64); }), [[1, 'part-mismatch']]);
  assert.deepEqual(broken(v => { v.manifest.analysis.model.sha256 = '8'.repeat(64); v.reviews.get(0).receipt.model_sha256 = v.reviews.get(0).trace.model_sha256 = '8'.repeat(64); }), [[1, 'part-mismatch'], [2, 'part-mismatch']]);
  assert.deepEqual(broken(v => { v.reviews.get(1).trace.frames[3].detections[0].box = [2, 0, 1, 1]; }), [[1, 'part-unverified']]);
  assert.deepEqual(broken(v => { v.reviews.delete(2); }), [[2, 'part-waiting']]);
  // Frame times that cannot be verified cannot be placed on the recording's clock.
  assert.deepEqual(broken(v => { v.reviews.get(1).trace.frames[4].source_pts += 1; }), [[1, 'part-unverified']]);
  const none = three(); none.reviews.clear();
  assert.throws(() => joinParts(none.manifest, none.reviews), /No part of this recording has a result yet/);
});

test('a recording longer than one run may cover says its length is not known', () => {
  const {manifest, reviews} = three({complete:false});
  const run = joinParts(manifest, reviews);
  assert.equal(run.receipt.state, 'partial'); assert.equal(run.whole.length_known, false); assert.deepEqual(run.whole.gaps, []);
  const record = buildContext(run, {patterns:null});
  assert.equal(record.time.length_known, false);
  assert.match(texts(record), /The full length of the recording is not known\./);
  assert.ok(record.limits.some(l => /longer than one run may cover/.test(l)));
});

test('a manifest that does not describe consecutive parts is refused', () => {
  const good = () => three().manifest;
  assert.doesNotThrow(() => parseManifest(good()));
  for (const change of [m => { m.schema = 'other'; }, m => { m.key = 'x'; }, m => { m.parent.sha256 = 'short'; }, m => { m.parts = []; },
    m => { m.parts[1].first_frame = 90; }, m => { m.parts[1].lead_frame = 120; }, m => { m.parts[2].start_seconds = 25; },
    m => { m.parts[0].part_frames = 90; }, m => { m.parts[1].state = 'done'; }, m => { delete m.parts[2].part_sha256; }, m => { m.parent.bytes = 9 * 1024 ** 3; }]) {
    const value = good(); change(value);
    assert.throws(() => parseManifest(value), /run|parts|part/);
  }
});

test('eighty parts join and summarize within a bound, and the background path gives the same record', async () => {
  // 80 parts of 4,500 pictures, sampled every 5: 72,000 samples, with a box that comes and goes.
  const busy = frame => [stays, ...(frame % 3000 < 2000 ? [{key:`w${Math.floor(frame / 3000)}`, box:[.3 + (frame % 3000) * .0002, .2, .2, .5]}] : [])];
  const parts = Array.from({length:80}, (_, i) => ({first:i * 4500, end:(i + 1) * 4500, lead:Math.max(0, i * 4500 - 50)}));
  const {manifest, reviews} = wholeFixture({scene:busy, parts, fps:30});
  const began = performance.now();
  const run = await joinPartsAsync(manifest, reviews);
  const record = await buildContextAsync(run, {patterns:{areas:[{name:'Gate', rect:[.5, 0, .3, 1]}], settings:{}, fixedCamera:true}});
  const took = performance.now() - began;
  assert.equal(run.trace.frames.length, 72000); assert.equal(heavy(run), true);
  assert.equal(run.whole.links > 79, true); assert.deepEqual(run.whole.breaks, []);
  assert.equal(record.time.extent_seconds, 12000);
  assert.match(texts(record), /The recording was analyzed in 80 parts/);
  assert.ok(took < 20000, `joining and summarizing took ${Math.round(took)} ms`);
  assert.deepEqual(JSON.parse(JSON.stringify(record)), JSON.parse(JSON.stringify(buildContext(run, {patterns:{areas:[{name:'Gate', rect:[.5, 0, .3, 1]}], settings:{}, fixedCamera:true}}))));
});

test('past the overall limit is not measured, even when the player reports a longer video', () => {
  // Planned through 360 seconds; the end of the recording was never read. The opened video says it runs 720 seconds.
  const {manifest, reviews} = three({complete:false});
  const run = joinParts(manifest, reviews), planned = run.whole.extent_seconds;
  const record = buildContext(run, {patterns:null, duration:planned * 2});
  const objects = record.coverage.find(c => c.channel === 'objects');
  assert.equal(record.time.extent_seconds, planned * 2);
  assert.deepEqual([objects.status, objects.measured_seconds, objects.unmeasured_seconds], ['partial', planned, planned]);
  const gap = record.entries.find(e => e.channel === 'objects' && e.kind === 'not-measured');
  assert.deepEqual([gap.start, gap.end], [planned, planned * 2]);
  assert.match(gap.label, /past the overall limit for one run/);
  assert.equal(contextAt(record, planned * 1.5).find(c => c.channel === 'objects').status, 'not-measured');
  assert.equal(contextAt(record, planned / 2).find(c => c.channel === 'objects').status !== 'not-measured', true);
});

test('observations far into a long recording survive the saved Events queue', async () => {
  const {restoreSnapshot} = await import('../src/data.mjs'), {mergeRecognitionEvents} = await import('../src/recognition.mjs');
  // Forty parts of 3,000 pictures; the rule is met at picture 101,000 of the whole recording.
  const parts = Array.from({length:40}, (_, n) => ({first:n * 3000, end:(n + 1) * 3000, ...(n === 33 ? {events:[{id:'far', frame:2000}]} : {})}));
  const {manifest, reviews} = wholeFixture({scene:() => [stays], parts});
  const run = joinParts(manifest, reviews), [event] = run.events;
  assert.equal(event.frameIndex, 101000);
  const queue = mergeRecognitionEvents([], run.events);
  assert.deepEqual(restoreSnapshot('dvr.events.v1', JSON.parse(JSON.stringify(queue)), null), queue);
  // The bound is the manifest's own, not unlimited.
  assert.equal(restoreSnapshot('dvr.events.v1', [{...queue[0], frameIndex:1e7 + 5, presentationFrame:1e7 + 5, time:queue[0].time.replace('101000', String(1e7 + 5))}], null), null);
});

test('a joined run gives a recording report, and more than 1,000 observations still give a timeline', async () => {
  const {validateReportRun, summarizeReport} = await import('../src/recognition-report.mjs');
  const {manifest, reviews} = three();
  const run = joinParts(manifest, reviews), report = summarizeReport(validateReportRun(run));
  assert.equal(report.analysis.sampled_frames, run.trace.frames.length);
  assert.match(report.coverage.label, /part/i);
  // Two parts with 600 observations each. Nothing is admitted to the queue by building a timeline or a report.
  const many = n => Array.from({length:600}, (_, i) => ({id:`p${n}-${i}`, frame:i * 5}));
  const busy = wholeFixture({scene:() => [stays], parts:[{first:0, end:3000, events:many(0)}, {first:3000, end:6000, events:many(1)}]});
  const big = joinParts(busy.manifest, busy.reviews);
  assert.equal(big.events.length, 1200);
  const record = buildContext(big, {patterns:null});
  assert.equal(record.entries.filter(e => e.kind === 'rule').length, 1200);
  assert.equal(summarizeReport(validateReportRun(big)).observations.length, 1200);
  // Sending them to Events is still refused at the queue's limit.
  const {mergeRecognitionEvents} = await import('../src/recognition.mjs');
  assert.throws(() => mergeRecognitionEvents([], big.events), /exceed 1,000 events/);
});
