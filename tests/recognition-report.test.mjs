import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognitionFixture, adjacentFrameFixture } from './fixtures/recognition.mjs';
import { parseRecognition } from '../src/recognition.mjs';
import { recognitionReport, reportCSV, reportHTML } from '../src/recognition-report.mjs';
import * as review from '../src/recognition.mjs';
import { parseReceipt, reviewEvent, saveReviewNote } from '../src/data.mjs';
import { parseReviewExport, reviewExport } from '../src/workspace-state.mjs';
import { queueCSV, dismissPending, restorePending } from '../src/review-queue.mjs';

// Sample 5 is at 0.2 s on the source clock and 0.5 s on the nominal clock.
// The PTS origin is deliberately nonzero. Duration is one frame past sample 5.
function variableReview(legacy = false) {
  const v = recognitionFixture(), t = v.trace;
  t.source_timing = 'pyav-relative-pts-v1';
  for (const part of [v.receipt, t]) {
    part.media_coverage = {schema:'intelligent-dvr.media-coverage.v1',source_sha256:part.source_sha256,
      status:'inventory-matched',termination:'source-end',analysis_frames:6,validated_frames:6,
      declared_frames:6,declared_duration_seconds:null,decoded_duration_seconds:.3,
      duration_tolerance_seconds:null,anchor:'frames',validator_version:'synthetic-fixture'};
    part.events[0].seconds = legacy ? .5 : .2;
    if (!legacy) {
      part.decision_clock = 'source-pts-v1';
      part.events[0].frame_index = 5;
    }
  }
  t.frames[1].detections = t.frames[0].detections;
  t.frames[0].source_seconds = 0;
  t.frames[1].source_seconds = .2;
  if (!legacy) {
    t.source_time_base = [1, 1000];
    t.source_start_pts = 100;
    Object.assign(t.frames[0], {source_pts:100, source_end_seconds:.04});
    Object.assign(t.frames[1], {source_pts:300, source_end_seconds:.3, seconds:.2});
  }
  return v;
}

test('source clock binds the same integer frame to review, queue, saved decision and reports', () => {
  const v = variableReview(), run = parseRecognition(v);
  assert.deepEqual(run.eventFrames, [1]);
  assert.deepEqual(review.reviewTimeline(v.trace)[1], {frameIndex:5,seconds:.2,endSeconds:.3,width:320,height:240});
  const [event] = run.events;
  assert.equal(event.frameIndex, 5);
  assert.equal(event.decisionClock, 'source-pts-v1');
  const saved = reviewEvent(run.events, event.id, 'confirmed', 'Seen on frame 5');
  const reopened = parseReviewExport(JSON.parse(JSON.stringify(reviewExport(saved))));
  assert.deepEqual(reopened, saved);
  assert.match(queueCSV(reopened), /"source-pts-v1","5","0.2"/);
  const report = recognitionReport(run, {reviews:reopened});
  assert.equal(report.analysis.decision_clock, 'source-pts-v1');
  assert.equal(report.samples[1].source_pts, 300);
  assert.equal(report.observations[0].frame_index, 5);
  assert.equal(report.observations[0].source_seconds, .2);
  assert.equal(report.observations[0].note, 'Seen on frame 5');
  assert.match(reportCSV(report), /"source-pts-v1","5","0.2"/);
  assert.match(reportHTML(report), /0\.200000/);
  assert.doesNotMatch(reportHTML(report), /assume constant frame rate/);
});

test('legacy nominal event time remains intact alongside the source time, including reimports', () => {
  const v = variableReview(true), original = JSON.stringify(v);
  const old = reviewEvent(parseReceipt(v.receipt), 'import-fixture-observation', 'dismissed', 'Previously reviewed');
  const run = parseRecognition(v);
  assert.equal(JSON.stringify(v), original);
  assert.equal(review.reviewTimeline(v.trace)[1].endSeconds, null);
  const [merged] = review.mergeRecognitionEvents(old, run.events);
  assert.equal(merged.seconds, .5);
  assert.equal(merged.presentationSeconds, .2);
  assert.equal(merged.presentationFrame, 5);
  assert.equal(merged.note, old[0].note);
  assert.equal(merged.reviewRevision, old[0].reviewRevision);
  assert.match(queueCSV([merged]), /"legacy-nominal","5","0.2"/);
  const report = recognitionReport(run, {reviews:old});
  assert.equal(report.observations[0].seconds, .5);
  assert.equal(report.observations[0].source_seconds, .2);
  assert.equal(report.samples[1].seconds, .2);
  assert.match(reportHTML(report), /0\.500000/);
  assert.match(reportHTML(report), /0\.200000/);
  assert.match(reportCSV(report), /"legacy-nominal","5","0.2"/);
});

test('absent or unusable historical PTS never enable evidence even with a matching recording', () => {
  for (const change of [
    t => { delete t.source_timing; }, t => { delete t.frames[0].source_seconds; },
    t => { t.frames[1].source_seconds = 0; }, t => { t.frames[1].source_seconds = .3; },
    t => { t.frames[1].source_seconds = NaN; }, t => { t.frames[0].source_seconds = .1; },
  ]) {
    const v = variableReview(true); change(v.trace);
    const run = parseRecognition(v);
    assert.equal(review.reviewTimeline(run.trace), null);
    assert.equal(run.events[0].presentationSeconds, undefined);
    assert.equal(recognitionReport(run, {sourceMatched:true}).observations[0].source_seconds, null);
  }
  const v = variableReview(true);
  delete v.trace.source_timing;
  v.trace.frames.forEach(f => { delete f.source_seconds; });
  v.receipt.decision_clock = v.trace.decision_clock = 'nominal-unverified-v1';
  v.receipt.events[0].frame_index = 5;
  assert.equal(review.reviewTimeline(parseRecognition(v).trace), null);
  v.trace.frames[0].source_seconds = 0;
  assert.throws(() => parseRecognition(v));
});

test('a partial event-limit prefix retains its decision clock while disabling frame evidence', () => {
  const v = variableReview();
  for (const part of [v.receipt, v.trace]) {
    part.state = 'partial';
    Object.assign(part.media_coverage, {status:'not-checked', termination:'event-limit',
      validated_frames:0, declared_frames:null, decoded_duration_seconds:null, anchor:'none', validator_version:null});
  }
  const run = parseRecognition(v);
  assert.equal(run.timeline, null);
  assert.equal(review.reviewTimeline(run.trace), null);
  assert.equal(run.events[0].presentationSeconds, undefined);
  assert.equal(run.events[0].frameIndex, 5);
  assert.equal(recognitionReport(run).observations[0].source_seconds, .2);
  v.trace.frames[1].source_pts++;
  assert.throws(() => parseRecognition(v));
});

test('replaying saved detections preserves provenance and keeps fresh decisions separate', () => {
  const v = variableReview(), original = parseRecognition(v).events;
  v.receipt.decision_replay = {review_sha256:'1'.repeat(64), detector_rerun:false};
  assert.throws(() => parseRecognition(v));
  v.trace.decision_replay = structuredClone(v.receipt.decision_replay);
  const replayed = parseRecognition(v), report = recognitionReport(replayed);
  assert.equal(report.analysis.decision_replay.detector_rerun, false);
  assert.match(reportHTML(report), /Replay of saved detections/);
  assert.match(reportCSV(report), /1{64}/);
  assert.match(queueCSV(replayed.events), /1{64}/);
  assert.throws(() => review.mergeRecognitionEvents(replayed.events, original), /conflicts/);
  v.trace.decision_replay.detector_rerun = true;
  assert.throws(() => parseRecognition(v));
});

test('source decisions require consistent raw timing, interval, frame, coverage and clock declarations', () => {
  for (const change of [
    t => { delete t.decision_clock; }, t => { t.source_time_base = [1,0]; },
    t => { t.frames[1].source_pts = 301; }, t => { t.source_start_pts++; },
    t => { t.frames[1].source_seconds = .2005; }, t => { t.frames[1].seconds = .5; },
    t => { t.frames[0].source_end_seconds = .25; }, t => { t.frames[1].source_end_seconds = .15; },
    t => { t.frames[1].source_end_seconds = .29; }, t => { t.frames[1].source_end_seconds = null; },
    t => { delete t.events[0].frame_index; }, t => { t.events[0].frame_index = 0; },
    t => { t.events[0].frame_index = 2; }, t => { t.events[0].seconds = .5; },
    t => { delete t.media_coverage; },
  ]) {
    const v = variableReview(); change(v.trace); assert.throws(() => parseRecognition(v));
  }
});

test('same event ID cannot move a saved decision, note, still or undo to different frame evidence', () => {
  const [event] = parseRecognition(variableReview()).events;
  const dismissed = dismissPending([event], [event.id]);
  for (const change of [{frameIndex:0}, {decisionClock:'nominal-unverified-v1'}, {presentationFrame:0}, {presentationSeconds:.21}]) {
    const replacement = {...event, ...change};
    assert.throws(() => review.mergeRecognitionEvents([event], [replacement]), /conflicts/);
    assert.throws(() => saveReviewNote([replacement], event.id, 'test', event), /same evidence/);
    const altered = [{...dismissed.events[0], ...change}];
    assert.deepEqual(restorePending(altered, dismissed), altered);
    assert.throws(() => parseReviewExport(reviewExport([replacement])), /valid review/);
  }
});

test('reports count repeated sampled detections and bind saved human decisions',()=>{
  const run=parseRecognition(recognitionFixture());
  const review={...run.events[0],status:'confirmed',note:'Reviewed the original frame.'};
  const r=recognitionReport(run,{reviews:[review],sourceMatched:true,threshold:.5});
  assert.equal(r.summary.detections,2); assert.equal(r.summary.samples_with_detections,1);
  assert.equal(r.summary.confirmed,1); assert.equal(r.summary.pending,0);
  assert.equal(r.observations[0].note,review.note);
  assert.equal(r.source.fingerprint_matched,true);
  assert.equal(r.classes.find(c=>c.label==='person').peak_in_sample,1);
  assert.equal(r.analysis.last_sample_seconds,.5);
});
test('partial coverage and unmatched sources remain explicit; filter does not alter rules',()=>{
  const fixture=recognitionFixture(); fixture.receipt.state=fixture.trace.state='partial';
  const run=parseRecognition(fixture), r=recognitionReport(run,{threshold:1});
  assert.equal(r.summary.detections,0); assert.equal(r.summary.observations,1);
  assert.equal(r.source.fingerprint_matched,false); assert.match(reportHTML(r),/PARTIAL/);
  assert.match(reportHTML(r),/Recording NOT matched/);
  assert.equal(fixture.trace.frames[0].detections.length,3);
});
test('reports refuse conflicting review identities and malformed threshold/provenance',()=>{
  const run=parseRecognition(recognitionFixture());
  assert.throws(()=>recognitionReport(run,{reviews:[{...run.events[0],rule:'different evidence'}]}),/conflicts/);
  assert.throws(()=>recognitionReport(run,{threshold:NaN}));
  run.trace.source_sha256='f'.repeat(64); assert.throws(()=>recognitionReport(run),/provenance/);
});
test('reports refuse a decision from another exact sample even when its displayed time matches',()=>{
  const first = parseRecognition(adjacentFrameFixture(0));
  const next = parseRecognition(adjacentFrameFixture(.04));
  const review = {...first.events[0], status:'confirmed', note:'Reviewed the first sample only'};
  assert.equal(review.time, next.events[0].time);
  assert.throws(()=>recognitionReport(next,{reviews:[review]}), /conflicts with different evidence/);
  assert.equal(recognitionReport(first,{reviews:[review]}).observations[0].note, review.note);
});
test('offline HTML escapes text and CSV neutralizes spreadsheet formulas',()=>{
  const run=parseRecognition(recognitionFixture());
  const r=recognitionReport(run,{sourceName:'<script>alert(1)</script>', reviews:[{...run.events[0],note:'  =HYPERLINK("https://evil.test")\n<img src=x onerror=alert(1)>',status:'dismissed'}]});
  const html=reportHTML(r),csv=reportCSV(r);
  assert.ok(!html.includes('<script>')); assert.ok(!html.includes('<img'));
  assert.match(html,/&lt;script&gt;/); assert.match(html,/default-src 'none'/);
  assert.match(csv,/"'  =HYPERLINK\(""https:\/\/evil.test""\)/);
  assert.equal(r.summary.dismissed,1);
});
