import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../src/context-timeline.mjs';
import { joinParts } from '../src/recording-parts.mjs';
import { buildChapters, noMomentsText, reportExport, length, REPORT_SCHEMA, MAX_MOMENTS } from '../src/chapters.mjs';
import { wholeFixture } from './fixtures/recording-parts.mjs';

// Generated metadata only. These check the fixed rules, not accuracy on footage.
const box = x => [x, .2, .2, .5];
// Ten pictures a second, sampled every half second. `scene` says what is in view at each picture.
function timeline(scene, {parts = [{first:0, end:1200}], patterns = null} = {}) {
  const {manifest, reviews} = wholeFixture({scene, parts});
  return buildContext(joinParts(manifest, reviews), {patterns});
}
const between = (f, a, b) => f >= a * 10 && f < b * 10;
// One person for the first 20 s, nobody for 40 s, then two people with a 4 s flicker.
const yard = f => [
  ...(between(f, 0, 20) ? [{key:'a', box:box(.1)}] : []),
  ...(between(f, 60, 90) && !between(f, 70, 74) ? [{key:'b', box:box(.1)}] : []),
  ...(between(f, 80, 90) ? [{key:'c', box:box(.6)}] : []),
];

test('chapters cover the whole recording once, and each names the entries it rests on', () => {
  const record = timeline(yard), report = buildChapters(record), ids = new Set(record.entries.map(e => e.id));
  assert.equal(report.schema, REPORT_SCHEMA);
  assert.equal(report.qualification, 'HOLD');
  assert.deepEqual(report.chapters.map(c => [c.kind, c.start, c.end]), [['activity', 0, 20], ['quiet', 20, 60], ['activity', 60, 90], ['quiet', 90, 120]]);
  assert.equal(report.chapters[0].title, '“person” in view');
  assert.match(report.chapters[0].detail, /“person”: 1 track, at most 1 at once\./);
  assert.equal(report.chapters[1].title, 'Nothing found');
  assert.match(report.chapters[1].detail, /Checked for 40 seconds/);
  // The four seconds without a box stay inside the chapter; the track numbers before and after it are both listed.
  assert.match(report.chapters[2].detail, /at most 2 at once/);
  for (const c of report.chapters) { assert.ok(c.refs.length, c.id); for (const id of c.refs) assert.ok(ids.has(id), id); }
  assert.equal(report.chapters[0].sample, 0);
});

test('time that was not measured is its own chapter and is never joined across', () => {
  const record = timeline(f => [{key:'a', box:box(.1)}], {parts:[{first:0, end:400}, {first:400, end:800, state:'failed', reason:'failed'}, {first:800, end:1200}]});
  const report = buildChapters(record);
  assert.deepEqual(report.chapters.map(c => c.kind), ['activity', 'not-measured', 'activity']);
  assert.match(report.chapters[1].title, /^Not measured \(/);
  assert.match(report.chapters[1].detail, /does not mean nothing happened/);
  assert.equal(record.entries.find(e => e.id === report.chapters[1].refs[0]).kind, 'not-measured');
  const gap = report.key_moments.find(m => m.kind === 'gap');
  assert.equal(gap.seconds, 40);
  assert.match(gap.title, /^Measurement stops here/);
  assert.equal(gap.chapter, report.chapters[1].id);
});

test('key moments are rules, the most in view, arrivals and gaps, each tied to entries and a chapter', () => {
  const {manifest, reviews} = wholeFixture({scene:yard, parts:[{first:0, end:1200, events:[{id:'e1', frame:10}]}]});
  const record = buildContext(joinParts(manifest, reviews)), report = buildChapters(record), ids = new Set(record.entries.map(e => e.id));
  const kinds = report.key_moments.map(m => [m.kind, m.seconds]);
  assert.deepEqual(kinds, [['arrival', 0], ['rule', 1], ['arrival', 60], ['most', 80]]);
  assert.match(report.key_moments[0].title, /^In view at the start: person #1$/);
  assert.match(report.key_moments[1].title, /^Rule “.*” met$/);
  assert.match(report.key_moments[2].title, /^Comes into view: person #2$/);
  assert.match(report.key_moments[3].title, /^Most in view at once: person #\d and person #\d$/);
  for (const m of report.key_moments) {
    assert.ok(m.refs.length && m.refs.every(id => ids.has(id)), m.id);
    assert.ok(report.chapters.some(c => c.id === m.chapter), m.id);
    assert.ok(Number.isInteger(m.sample), m.id);
  }
  assert.equal(report.key_moments_omitted, 0);
});

test('both lists are bounded, and the report says what was left out', () => {
  // Someone appears for 5 s in every 30 s, with a new number each time.
  const record = timeline(f => f % 300 < 50 ? [{key:`k${Math.floor(f / 300)}`, box:box(.1)}] : [], {parts:[0, 1, 2, 3, 4, 5].map(n => ({first:n * 3000, end:(n + 1) * 3000}))});
  const full = buildChapters(record);
  assert.equal(full.chapters.length, 120);
  assert.equal(full.key_moments.length, MAX_MOMENTS);
  assert.equal(full.key_moments_omitted, 20);
  assert.ok(full.limits.some(l => l.startsWith('The key moment list is full. 20 later-ranked moments were left out')));
  const few = buildChapters(record, {maxChapters:10});
  assert.ok(few.chapters.length <= 10);
  assert.ok(few.settings.quiet_seconds > 10);
  assert.ok(few.limits.some(l => l.includes(`continues across up to ${length(few.settings.quiet_seconds)} with nothing found`)));
  assert.equal(few.chapters[0].start, 0);
  assert.equal(few.chapters.at(-1).end, record.time.extent_seconds);
});

test('the report file has no pictures and nothing the timeline does not have', () => {
  const record = timeline(yard), report = buildChapters(record), file = reportExport(report, '2027-01-01T00:00:00.000Z'), value = JSON.parse(file);
  assert.equal(value.generated_at, '2027-01-01T00:00:00.000Z');
  assert.equal(value.timeline_schema, record.schema);
  assert.equal(value.source.sha256, record.source.sha256);
  assert.doesNotMatch(file, /data:image|still|visualSpeech|emotion\b.*:|identity":/);
  assert.deepEqual(value.summary, record.summary.map(s => s.text));
  for (const word of ['stolen', 'abandoned', 'suspicious', 'loiter']) assert.ok(!file.toLowerCase().includes(word), word);
});

test('a recording with nothing in it is one quiet chapter with no key moments', () => {
  const report = buildChapters(timeline(() => []));
  assert.deepEqual(report.chapters.map(c => [c.kind, c.title]), [['quiet', 'Nothing found']]);
  assert.deepEqual(report.key_moments, []);
});

test('an empty key-moment list claims full coverage only when no time was left unmeasured', () => {
  const whole = buildChapters(timeline(() => []));
  assert.match(noMomentsText(whole), /all of the time was measured/);
  // The first 40 s failed and the rest shows nothing: no key moment, but not all of the time was measured.
  const report = buildChapters(timeline(() => [], {parts:[{first:0, end:400, state:'failed', reason:'failed'}, {first:400, end:1200}]}));
  assert.deepEqual(report.chapters.map(c => c.kind), ['not-measured', 'quiet']);
  assert.deepEqual(report.key_moments, []);
  const text = noMomentsText(report);
  assert.doesNotMatch(text, /all of the time was measured/);
  assert.match(text, /40 seconds was not measured/);
});
