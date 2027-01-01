import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecognition } from '../src/recognition.mjs';
import { buildContext, contextExport } from '../src/context-timeline.mjs';
import { joinParts } from '../src/recording-parts.mjs';
import { saveTimeline, openSavedTimeline, keepParts, SAVED_SCHEMA } from '../src/saved-timeline.mjs';
import { defaultSettings } from '../src/patterns.mjs';
import { partReview, wholeFixture } from './fixtures/recording-parts.mjs';

// Generated metadata only; a software check.
const scene = f => f < 300 ? [{key:'a', box:[.1 + f / 1000, .3, .1, .4]}] : [];
const single = () => parseRecognition(partReview({index:0, lead:0, end:600, scene, events:[{id:'e1', frame:10}]}));
const patterns = {areas:[{name:'Door', rect:[.3, 0, .3, 1]}], settings:{...defaultSettings, near_seconds:4}, fixedCamera:true};
const same = (a, b) => assert.equal(contextExport(a, 'x'), contextExport(b, 'x'));

test('a saved timeline reopens as the same timeline, with its areas and thresholds', () => {
  const run = single(), made = saveTimeline(run, {patterns, name:'yard.mp4', savedAt:'2027-01-01T00:00:00.000Z'});
  const value = JSON.parse(made.text);
  assert.equal(value.schema, SAVED_SCHEMA);
  assert.equal(value.recording.sha256, run.receipt.source_sha256);
  assert.equal(made.file, `dvr-${run.receipt.source_sha256.slice(0, 12)}-timeline.json`);
  assert.doesNotMatch(made.text, /data:image|blob:/);
  const opened = openSavedTimeline(value);
  assert.equal(opened.name, 'yard.mp4');
  assert.deepEqual(opened.patterns, patterns);
  assert.deepEqual(opened.notes, []);
  same(buildContext(opened.run, {patterns:opened.patterns}), buildContext(run, {patterns}));
  // The reopened results still name the recording they must be matched with.
  assert.equal(opened.run.receipt.source_sha256, run.receipt.source_sha256);
});

test('a recording analyzed in parts saves and reopens with every part and gap', () => {
  const {manifest, reviews} = wholeFixture({scene, parts:[{first:0, end:200}, {first:200, end:400, state:'failed', reason:'failed'}, {first:400, end:600}]});
  const run = keepParts(joinParts(manifest, reviews), manifest, reviews);
  assert.ok(!Object.keys(run).includes('joinedFrom')); // Not copied to the background builder.
  const opened = openSavedTimeline(JSON.parse(saveTimeline(run, {patterns}).text));
  assert.equal(opened.run.whole.parts.length, 3);
  same(buildContext(opened.run, {patterns:opened.patterns}), buildContext(run, {patterns}));
  assert.equal(JSON.parse(saveTimeline(opened.run).text).whole.parts.length, 2); // Saving again keeps working.
  assert.throws(() => saveTimeline(joinParts(manifest, reviews)), /cannot be saved from here/);
});

test('a saved file is checked again, and a file that names another recording is refused', () => {
  const value = () => JSON.parse(saveTimeline(single(), {patterns}).text);
  let v = value(); v.recording.sha256 = 'b'.repeat(64);
  assert.throws(() => openSavedTimeline(v), /names a different recording than its results/);
  v = value(); v.review.trace.source_sha256 = 'b'.repeat(64);
  assert.throws(() => openSavedTimeline(v), /provenance do not match/);
  v = value(); v.review.trace.frames[0].detections[0].box = [.9, .9, .5, .5];
  assert.throws(() => openSavedTimeline(v), /outside its frame/);
  v = value(); v.schema = 'intelligent-dvr.saved-timeline.v2';
  assert.throws(() => openSavedTimeline(v), /not a saved timeline/);
  v = value(); v.kind = 'live';
  assert.throws(() => openSavedTimeline(v), /cannot open/);
  assert.throws(() => openSavedTimeline(null), /not a saved timeline/);
  // Bad extras are dropped with a note; they never stop the results from opening or change them.
  v = value(); v.patterns.areas.push({name:'Off', rect:[.9, .9, .5, .5]}, {name:'Door', rect:[0, 0, .1, .1]}); v.patterns.settings.near_seconds = -1; v.movement = {schema:'nope'};
  const opened = openSavedTimeline(v);
  assert.deepEqual(opened.patterns.areas, patterns.areas);
  assert.deepEqual(opened.patterns.settings, defaultSettings);
  assert.equal(opened.people, null);
  assert.equal(opened.notes.length, 3);
  assert.throws(() => saveTimeline({...single(), live:{}}), /live timeline has no recording/);
});

test('a file saved before a threshold existed keeps its own thresholds and takes the usual value for the new ones', () => {
  const saved = JSON.parse(saveTimeline(single(), {patterns:{...patterns, settings:{...defaultSettings, max_gap_seconds:8, travel_share:.4, near_seconds:15}}}).text);
  for (const added of ['beside_heights', 'alone_seconds', 'still_share', 'stop_seconds']) delete saved.patterns.settings[added];
  const opened = openSavedTimeline(saved);
  assert.deepEqual(opened.patterns.settings, {...defaultSettings, max_gap_seconds:8, travel_share:.4, near_seconds:15});
  assert.deepEqual(opened.notes, []);
});
