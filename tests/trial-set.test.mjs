import test from 'node:test';
import assert from 'node:assert/strict';
import { TRIAL_SCHEMA, TRIAL_METHOD } from '../src/trial.mjs';
import { combineTrials, trialSetExport, whatIf, TRIAL_SET_SCHEMA } from '../src/trial-set.mjs';

// Hand-made worksheets: generated marks, not footage. They check the counting and the wording.
const sha = c => c.repeat(64);
function sheet(c, rows) {
  const items = rows.flatMap(([group, mark, count, seconds = 5]) => Array.from({length:count}, () => ({group, mark, seconds})))
    .map((r, n) => ({id:n + 1, group:r.group, entry:`e${n}`, label:'x', start:n * 20, end:n * 20 + r.seconds, sample:null, question:'?', mark:r.mark, note:''}));
  return {schema:TRIAL_SCHEMA, method:TRIAL_METHOD, qualification:'HOLD', created_at:'2027-01-01T00:00:00.000Z', seed:1, plan:{per_kind:10, quiet:10, unmeasured:5},
    recording:{sha256:sha(c), extent_seconds:1200}, timeline_schema:'x', available:{}, items};
}
const day = sheet('a', [['objects', 'right', 9], ['objects', 'wrong', 1], ['near', 'right', 3, 8], ['near', 'wrong', 2, 2.5], ['quiet', 'right', 10], ['unmeasured', 'wrong', 4]]);
const night = sheet('b', [['objects', 'right', 5], ['objects', 'wrong', 4], ['objects', 'unclear', 1], ['near', 'right', 1, 12], ['near', 'wrong', 1, 3], ['quiet', 'right', 7], ['quiet', 'wrong', 3]]);
const rain = sheet('c', [['objects', 'right', 8], ['objects', 'wrong', 2], ['objects', null, 2], ['vehicle-stop', 'right', 2, 40], ['quiet', 'right', 9], ['quiet', 'unclear', 1]]);
const three = [{worksheet:day, label:'day'}, {worksheet:night, label:'night'}, {worksheet:rain, label:' rain '}];

test('three worksheets give one combined report, by kind and by label, with the most wrong and unclear first', () => {
  const report = combineTrials(three);
  assert.equal(report.schema, TRIAL_SET_SCHEMA); assert.equal(report.qualification, 'HOLD');
  assert.deepEqual(report.recordings.map(r => [r.number, r.label, r.sampled, r.marked]), [[1, 'day', 29, 29], [2, 'night', 22, 22], [3, 'rain', 24, 22]]);
  assert.deepEqual(report.labels, ['day', 'night', 'rain']); assert.equal(report.complete, false);
  assert.deepEqual(report.rows.map(r => r.group), ['objects', 'quiet', 'near', 'vehicle-stop', 'unmeasured']);
  const objects = report.rows[0];
  assert.deepEqual([objects.sampled, objects.marked, objects.right, objects.wrong, objects.unclear, objects.recordings], [32, 30, 22, 7, 1, 3]);
  assert.deepEqual(objects.by_label.map(l => [l.label, l.right, l.wrong, l.unclear]), [['day', 9, 1, 0], ['night', 5, 4, 1], ['rain', 8, 2, 0]]);
  assert.match(objects.text, /^People and objects: 22 right, 7 wrong, 1 unclear \(30 of 32 sampled marked, from 3 recordings\)\./);
  assert.match(report.notes[0], /73 of 75 sampled items are marked, from 3 recordings\./);
  assert.equal(JSON.parse(trialSetExport(report, 'now')).generated_at, 'now');
});

test('a range is given only from 30 clear marks for a kind, and the report never says accuracy', () => {
  const report = combineTrials(three), row = id => report.rows.find(r => r.group === id);
  // 29 clear marks for people and objects: counts only.
  assert.equal(row('objects').range_percent, null);
  assert.match(row('objects').text, /29 clear marks are too few to say more than the counts\./);
  // 29 clear marks for quiet stretches as well; one more right mark reaches 30 and a range appears.
  assert.equal(row('quiet').range_percent, null);
  const more = combineTrials([...three, {worksheet:sheet('d', [['objects', 'right', 1], ['quiet', 'right', 1]]), label:'day'}]);
  const wide = more.rows.find(r => r.group === 'objects');
  assert.deepEqual(wide.range_percent, [59, 88]);
  assert.match(wide.text, /With 30 clear marks, entries like these in these recordings are right somewhere between 59% and 88% of the time\./);
  // A label has its own counts, and no range of its own until it has 30 clear marks too.
  assert.ok(wide.by_label.every(l => l.range_percent === null));
  // Unmeasured stretches never get a range and never lead the list.
  assert.equal(more.rows.at(-1).group, 'unmeasured'); assert.match(more.rows.at(-1).text, /These are not errors/);
  for (const r of [report, more]) assert.doesNotMatch(JSON.stringify(r), /accura|precision|recall|reliab|score of|performs well/i);
  assert.ok(report.notes.some(n => /not a measure of how well the system works in general, and field acceptance stays on HOLD/.test(n)));
});

test('a setting is shown one at a time, from sampled entries only, and as a guide', () => {
  const guide = whatIf(three, 'near_seconds', [2, 2.5, 4, 10]);
  assert.equal(guide.group, 'near'); assert.equal(guide.clear_marks, 7); assert.equal(guide.shortest_sampled_seconds, 2.5);
  // Below the shortest sampled entry nothing can be said.
  assert.equal(guide.rows[0].known, false); assert.match(guide.rows[0].text, /At 2 seconds: not known\./);
  assert.deepEqual(guide.rows[1].listed, {right:4, wrong:3}); assert.deepEqual(guide.rows[1].not_listed, {right:0, wrong:0});
  // At 4 seconds the three short entries, all marked wrong, would not be listed.
  assert.deepEqual(guide.rows[2].listed, {right:4, wrong:0}); assert.deepEqual(guide.rows[2].not_listed, {right:0, wrong:3});
  assert.equal(guide.rows[2].text, 'At 4 seconds: 4 of the 7 sampled entries would still be listed (4 right, 0 wrong). 3 would not be listed (0 right, 3 wrong).');
  // At 10 seconds right ones go too.
  assert.deepEqual(guide.rows[3].listed, {right:1, wrong:0}); assert.deepEqual(guide.rows[3].not_listed, {right:3, wrong:3});
  assert.match(guide.notes[0], /^A guide, not a result\./);
  assert.ok(guide.notes.some(n => /7 clear marks for this kind: too few to choose a setting by\./.test(n)));
  assert.doesNotMatch(JSON.stringify(guide), /accura|best setting|recommend|should use/i);
  assert.equal(whatIf(three, 'stop_seconds', [40]).rows[0].listed.right, 2);
  assert.match(whatIf([three[0], three[1]], 'stop_seconds', [5]).rows[0].text, /No entry of this kind was sampled and marked right or wrong\./);
  assert.throws(() => whatIf(three, 'travel_share', [1]), /one of the listed settings/);
  assert.throws(() => whatIf(three, 'near_seconds', [-1]), /from 0 to 3600/);
});

test('each recording is counted once, and a damaged worksheet is refused', () => {
  assert.throws(() => combineTrials([three[0]]), /Choose 2 to 12 worksheets/);
  assert.throws(() => combineTrials([three[0], {worksheet:day, label:'again'}]), /same recording/);
  assert.throws(() => combineTrials([three[0], {worksheet:{...night, schema:'other'}, label:'night'}]), /not a trial worksheet/);
  assert.throws(() => combineTrials([three[0], {worksheet:night, label:'x'.repeat(41)}]), /up to 40 characters/);
  assert.equal(combineTrials([three[0], {worksheet:night, label:''}]).recordings[1].label, 'no label');
});
