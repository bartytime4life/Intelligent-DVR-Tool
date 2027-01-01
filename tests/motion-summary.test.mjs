import test from 'node:test';
import assert from 'node:assert/strict';
import {readKinescope} from '../src/kinescope.mjs';
import {summarizeMotion,compareMotion,motionReport,motionCsv} from '../src/motion-summary.mjs';
import {bodyReport} from '../src/body-measurements.mjs';

function fixture(xs=[0,3,null,9,12,15],times=[0,.1,.18,.25,.35,.45]) {
  const packet={schema:'kinescope.review.v2',source:'local single clip',reviewRequired:true,
    source_sha256:'a'.repeat(64),model:'MediaPipe Holistic 0.5.1675471629',durationSeconds:.5,
    visualSpeechGuess:null,samples:xs.map((_,i)=>({t:i/12,gap:null,wrist:null,tilt:null})),
    pose:{schema:'kinescope.pose.v1',width:640,height:480,fixedCamera:false,
      points:xs.map(x=>Array.from({length:12},(_,j)=>j===0 && x!==null?[x,10]:j===1?[30,40]:null))}};
  const data=readKinescope(JSON.stringify(packet),packet.source_sha256,.5);
  if(times) data.generated={frames:times.map(pts=>({pts}))};
  return data;
}

test('occlusion splits paths and mean speed excludes unseen time',()=>{
  const span=summarizeMotion(fixture());
  const a=span.rows[0];
  assert.equal(span.clock,'browser-presentation');
  assert.equal(a.visible,5); assert.equal(a.missing,1); assert.equal(a.segments,2);
  assert.equal(a.longestRun,3); assert.equal(a.steps,3); assert.equal(a.pathPixels,9);
  assert.ok(Math.abs(a.measuredSeconds-.3)<1e-12);
  assert.ok(Math.abs(a.meanSpeed-30)<1e-10);
  assert.ok(Math.abs(a.peakSpeed-30)<1e-10);
  assert.equal(span.rows[1].pathPixels,0); assert.equal(span.rows[1].meanSpeed,0);
  assert.equal(span.rows[2].pathPixels,null); assert.equal(span.rows[2].meanSpeed,null);
});
test('range boundaries exclude steps from outside the selection',()=>{
  const span=summarizeMotion(fixture(),[4,5]);
  assert.equal(span.sampleCount,2);assert.equal(span.rows[0].pathPixels,3);
  assert.equal(span.rows[0].segments,1);assert.equal(span.startSeconds,.35);
  const single=summarizeMotion(fixture(),[4,4]);
  assert.equal(single.rows[0].visible,1); assert.equal(single.rows[0].pathPixels,null);
  assert.equal(single.rows[0].meanSpeed,null);assert.equal(single.spanSeconds,0);
});
test('invalid ranges reject rather than clamp silently',()=>{
  for(const range of [[-1,2],[2,1],[0,6],[.5,3],[NaN,2]])
    assert.throws(()=>summarizeMotion(fixture(),range),/valid motion/);
});
test('nominal imports have paths but no measured speeds',()=>{
  const s=summarizeMotion(fixture(undefined,null));
  assert.equal(s.clock,'nominal-grid'); assert.equal(s.rows[0].pathPixels,9);
  assert.equal(s.rows[0].meanSpeed,null); assert.equal(s.rows[0].measuredSeconds,null);
});
test('malformed, incomplete and displaced clocks cannot produce a measured speed',()=>{
  for(const times of [[0,.1,.1,.25,.35,.45],[0,.1,NaN,.25,.35,.45],
    [0,.1,null,.25,.35,.45],[0,.1,.18,.25,.35],[-.01,.1,.18,.25,.35,.45],
    [0,.1,.18,.25,.35,1]]) {
    const s=summarizeMotion(fixture(undefined,times));
    assert.equal(s.clock,'nominal-grid'); assert.equal(s.rows[0].meanSpeed,null);
  }
});
test('comparison preserves missing values and reports signed differences',()=>{
  const data=fixture();
  const a=summarizeMotion(data,[0,2]),b=summarizeMotion(data,[3,5]);
  const rows=compareMotion(b,a);
  assert.ok(Math.abs(rows[0].coverageDelta-1/3)<1e-12);
  assert.ok(Math.abs(rows[0].meanSpeedDelta)<1e-10);
  assert.equal(rows[2].meanSpeedDelta,null);
  assert.equal(compareMotion(a,null),null);
});
test('reports bind the matched source and omit speech, coordinates and arbitrary attached fields',()=>{
  const data=fixture();data.speech='private phrase';data.extra='private detail';
  const report=motionReport(data,[0,2],[3,5]);
  assert.equal(report.source.sha256,'a'.repeat(64));
  assert.equal(report.acceptance,'HOLD');assert.equal(report.source.origin,'local-measurement');
  assert.equal(report.baseline.sampleCount,3);
  assert.doesNotMatch(JSON.stringify(report),/private phrase|private detail|joints|vectors/);
  assert.equal(motionReport(fixture(undefined,null),[0,5]).source.origin,'imported-unsigned-metadata');
});
test('CSV carries provenance, both ranges and blanks for unknown quantities',()=>{
  const csv=motionCsv(motionReport(fixture(),[0,2],[3,5]));
  const lines=csv.trimEnd().split('\r\n');
  assert.equal(lines.length,25);assert.match(lines[0],/source_sha256/);
  assert.match(lines[1],/"HOLD","a{64}"/);
  assert.deepEqual(lines[3].split(',').slice(-4),['','"0"','','']);
  assert.match(lines[13],/"baseline"/);
  assert.doesNotMatch(csv,/NaN|undefined|Infinity/);
});
test('all twelve joints retain independent measurements',()=>{
  const data=fixture();
  for(let i=0;i<6;i++) data.motion.rows[i].joints=Array.from({length:12},(_,j)=>[j*i,20]);
  const s=summarizeMotion(data);
  assert.deepEqual(s.rows.map(r=>r.pathPixels),Array.from({length:12},(_,j)=>j*5));
  assert.deepEqual(s.rows.map(r=>r.name),['Left Shoulder','Right Shoulder','Left Elbow','Right Elbow','Left Wrist','Right Wrist','Left Hip','Right Hip','Left Knee','Right Knee','Left Ankle','Right Ankle']);
});

test('movement measured on a viewing copy names the original and the copy',()=>{
  const plain=motionReport(fixture(),[0,2]); assert.ok(!('measuredOnCopySha256' in plain.source));
  const copy='c'.repeat(64), report=motionReport({...fixture(),measuredOnCopy:copy},[0,2],[3,5]);
  assert.equal(report.source.sha256,'a'.repeat(64)); assert.equal(report.source.measuredOnCopySha256,copy);
  const lines=motionCsv(report).trim().split('\r\n');
  assert.ok(lines[0].endsWith('"measured_on_copy_sha256"'));
  assert.equal(lines.length,25); assert.ok(lines.slice(1).every(l=>l.endsWith('"'+copy+'"')));
  assert.equal(bodyReport({...fixture(),measuredOnCopy:copy},[0,2]).source.measuredOnCopySha256,copy);
});
