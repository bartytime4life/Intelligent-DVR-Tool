import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../src/context-timeline.mjs';
import { joinParts } from '../src/recording-parts.mjs';
import { drawWorksheet, checkWorksheet, markItem, trialReport, worksheetExport, trialGroups, TRIAL_SCHEMA } from '../src/trial.mjs';
import { wholeFixture } from './fixtures/recording-parts.mjs';

// Generated metadata only. This checks that the kit samples, counts and words things as written.
const between = (f, a, b) => f >= a * 10 && f < b * 10;
// Forty short visits a minute apart, each walking into "Door"; 40 minutes in all. Minutes 20-24 were not analyzed.
const scene = f => { const k = Math.floor(f / 600), at = f % 600; return at < 200 ? [{key:`p${k}`, box:[.05 + .6 * Math.min(1, at / 150), .3, .1, .4]}] : []; };
const parts = Array.from({length:8}, (_, n) => n === 4 ? {first:n * 3000, end:(n + 1) * 3000, state:'failed', reason:'failed'} : {first:n * 3000, end:(n + 1) * 3000, events:[{id:`e${n}`, frame:10}]});
function timeline() {
  const {manifest, reviews} = wholeFixture({scene, parts});
  return buildContext(joinParts(manifest, reviews), {patterns:{areas:[{name:'Door', rect:[.5, 0, .3, 1]}], fixedCamera:true}});
}
const record = timeline();

test('the sample covers each kind, quiet stretches and unmeasured stretches, and is the same for the same seed', () => {
  const sheet = drawWorksheet(record, {seed:7, createdAt:'2027-01-01T00:00:00.000Z'});
  assert.equal(sheet.schema, TRIAL_SCHEMA);
  const per = id => sheet.items.filter(i => i.group === id);
  assert.equal(per('objects').length, 10);
  assert.equal(per('enter').length, 10);
  assert.equal(per('rule').length, 7); // Only seven exist, so all are taken.
  assert.equal(per('quiet').length, 10);
  assert.equal(per('unmeasured').length, 5);
  assert.equal(sheet.available.objects, 35);
  // Every entry item names a real entry and carries its own time and wording; nothing is sampled twice.
  const ids = new Map(record.entries.map(e => [e.id, e]));
  for (const item of sheet.items.filter(i => i.entry)) { const e = ids.get(item.entry); assert.ok(e, item.entry); assert.equal(item.start, e.start); assert.equal(item.label, e.label); }
  assert.equal(new Set(sheet.items.filter(i => i.entry).map(i => i.entry)).size, sheet.items.filter(i => i.entry).length);
  // Quiet windows lie inside time where nothing was found; unmeasured windows inside the part that failed.
  const busy = record.entries.filter(e => e.kind === 'track');
  for (const q of per('quiet')) { assert.ok(q.end - q.start <= 10 && q.end > q.start); assert.ok(!busy.some(e => e.start < q.end && e.end > q.start), `${q.start}`); }
  for (const u of per('unmeasured')) assert.ok(u.start >= 1200 && u.end <= 1500);
  assert.deepEqual(sheet.items.map(i => i.id), sheet.items.map((_, n) => n + 1));
  assert.deepEqual(drawWorksheet(record, {seed:7, createdAt:'2027-01-01T00:00:00.000Z'}), sheet);
  assert.notDeepEqual(drawWorksheet(record, {seed:8, createdAt:'2027-01-01T00:00:00.000Z'}).items, sheet.items);
  assert.equal(drawWorksheet(record, {plan:{per_kind:2, quiet:0, unmeasured:0}}).items.filter(i => i.group === 'quiet').length, 0);
  assert.throws(() => drawWorksheet(record, {plan:{per_kind:500}}), /from 0 to 50/);
  assert.throws(() => drawWorksheet({...record, live:{}}), /no recording to check against/);
  for (const g of trialGroups) assert.equal(typeof g.ask({class:'person', label:'x'}), 'string');
});

test('the report counts marks per kind with sample sizes, and never calls a small sample accuracy', () => {
  let sheet = drawWorksheet(record, {seed:7});
  const mark = (group, marks) => sheet.items.filter(i => i.group === group).forEach((item, n) => { if (marks[n]) sheet = markItem(sheet, item.id, {mark:marks[n]}); });
  mark('objects', ['right', 'right', 'right', 'right', 'right', 'right', 'right', 'wrong', 'unclear']); // One left unmarked.
  mark('quiet', ['right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'wrong', 'right']);
  mark('unmeasured', ['wrong', 'right', 'right']);
  const report = trialReport(sheet), row = id => report.rows.find(r => r.group === id);
  assert.deepEqual([row('objects').sampled, row('objects').marked, row('objects').right, row('objects').wrong, row('objects').unclear], [10, 9, 7, 1, 1]);
  assert.equal(row('objects').text, 'People and objects: 7 right, 1 wrong, 1 unclear (9 of 10 sampled items marked). 8 clear marks are too few to say more than the counts.');
  assert.equal(row('quiet').text, 'Quiet stretches (nothing found): 9 of 10 watched were free of people and objects, 1 had something the timeline did not list, 0 unclear (10 of 10 sampled items marked). 10 clear marks are too few to say more than the counts.');
  assert.equal(row('unmeasured').text, 'Stretches that were not measured: 1 of 3 watched had a person or object in them, 2 did not, 0 unclear (3 of 5 sampled items marked). These are not errors; they show what the unmeasured time may hold.');
  assert.equal(row('enter').text, 'Entries into an area: none of the 10 sampled marked yet.');
  assert.equal(row('objects').range_percent, null);
  assert.equal(report.complete, false);
  assert.equal(report.qualification, 'HOLD');
  assert.match(report.notes[0], /^22 of \d+ sampled items are marked, from one recording of 40:00\.0\.$/);
  const everything = worksheetExport(sheet, 'x');
  assert.doesNotMatch(everything, /accura|precision|recall|reliab|%/i);
  assert.doesNotMatch(everything, /data:image|blob:/);
});

test('a range is given only from 30 clear marks, and still as a range for this recording', () => {
  let sheet = drawWorksheet(record, {seed:3, plan:{per_kind:35, quiet:0, unmeasured:0}});
  sheet.items.filter(i => i.group === 'objects').forEach((item, n) => { sheet = markItem(sheet, item.id, {mark:n < 28 ? 'right' : n < 33 ? 'wrong' : 'unclear'}); });
  const row = trialReport(sheet).rows.find(r => r.group === 'objects');
  assert.deepEqual([row.right, row.wrong, row.unclear], [28, 5, 2]);
  assert.deepEqual(row.range_percent, [69, 93]); // Wilson interval for 28 of 33.
  assert.match(row.text, /With 33 clear marks, entries like these in this recording are right somewhere between 69% and 93% of the time\.$/);
  assert.doesNotMatch(JSON.stringify(trialReport(sheet)), /accura/i);
});

test('marks and notes are bounded, and a stored worksheet is checked before use', () => {
  let sheet = drawWorksheet(record, {seed:7});
  sheet = markItem(sheet, 1, {mark:'wrong', note:'x'.repeat(1000)});
  assert.equal(sheet.items[0].mark, 'wrong');
  assert.equal(sheet.items[0].note.length, 300);
  assert.equal(markItem(sheet, 1, {mark:null}).items[0].mark, null);
  assert.throws(() => markItem(sheet, 1, {mark:'guilty'}), /right, wrong or unclear/);
  assert.equal(checkWorksheet(JSON.parse(JSON.stringify(sheet)), record.source.sha256).items.length, sheet.items.length);
  assert.throws(() => checkWorksheet(sheet, 'a'.repeat(64)), /different recording/);
  for (const change of [s => { s.schema = 'x'; }, s => { s.items[2].mark = 'maybe'; }, s => { s.items[1].id = 9; }, s => { s.items = []; }, s => { s.items[0].group = 'made-up'; }, s => { s.recording.sha256 = 'zz'; }]) {
    const bad = JSON.parse(JSON.stringify(sheet)); change(bad);
    assert.throws(() => checkWorksheet(bad), /worksheet/);
  }
});
