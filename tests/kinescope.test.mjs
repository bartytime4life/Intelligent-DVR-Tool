import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,readKinescope,nearest,maxBytes} from '../src/kinescope.mjs';
const hash='a'.repeat(64);
const fixture=()=>({schema:'kinescope.review.v2',source:'local single clip',model:'MediaPipe Holistic 0.5.1675471629',reviewRequired:true,
  source_sha256:hash,durationSeconds:2,visualSpeechGuess:null,
  samples:Array.from({length:24},(_,i)=>({t:i/12,gap:i===8?.2:0,wrist:i>=6&&i<=9?.6:null,tilt:null}))});
const read=(x,d=2)=>readKinescope(JSON.stringify(x),hash,d);
test('derive intervals and intersections from raw samples',()=>{
 const x=read({...fixture(),windows:{mouth:[]},dvr:{count:500},phraseReview:'invented'});
 assert.deepEqual(x.mouth,[[4,12]]);assert.deepEqual(x.arm,[[6,9]]);
 assert.deepEqual(x.overlap,[[6,9]]);assert.equal(x.dvr,undefined);assert.equal(x.speech,null);
});
test('missing samples break movement windows',()=>{
 const f=fixture();f.samples[8].gap=null;f.samples[8].wrist=null;
 const x=read(f);assert.deepEqual(x.mouth,[]);assert.deepEqual(x.arm,[]);
 assert.match(answer(x,'coverage').text,/mouth 23/);
});
test('reject simulated, mismatched and wrong-format data',()=>{
 for(const bad of [{source:'SIMULATED'},{reviewRequired:false},{source_sha256:'b'.repeat(64)},{schema:'kinescope.lab.v1'},{durationSeconds:12.5}]){
   assert.throws(()=>read({...fixture(),...bad}));
 }
 assert.throws(()=>read(fixture(),1.8));
 assert.throws(()=>readKinescope(' '.repeat(maxBytes+1),hash,2));
 assert.throws(()=>readKinescope('{',hash,2));
});
test('reject invalid ordering, missing samples and nonnumeric geometry',()=>{
 for(const bad of [{t:1},{gap:'0.5'},{wrist:false},{tilt:181},{gap:-1}]){
  const f=fixture();Object.assign(f.samples[4],bad);assert.throws(()=>read(f));
 }
 const f=fixture();f.samples.pop();assert.throws(()=>read(f));
});
test('speech stays separate and never appears as a timed answer',()=>{
 const x=read({...fixture(),visualSpeechGuess:'example text',speechTiming:'continuous-pts-v1'});
 assert.equal(x.speech,'example text');assert.doesNotMatch(answer(x,'what did they say?').text,/example text/);
 for(const s of ['','a'.repeat(601),'x\u202ey',true])assert.throws(()=>read({...fixture(),visualSpeechGuess:s}));
});
test('refuse unsupported mental state claims and mark unknown values',()=>{
 const x=read(fixture());assert.match(answer(x,'Is he angry?').text,/cannot establish/);
 assert.match(answer(x,'this sample',0).text,/wrist unknown/);
 assert.deepEqual(answer(x,'overlap').ranges,[[6,9]]);
});
test('bound seek offsets and withhold links when timestamps conflict',()=>{
 const frames=[{seconds:0},{seconds:.5}];
 assert.equal(nearest(frames,.25).index,0);assert.equal(nearest(frames,.48).index,1);
 assert.equal(nearest(frames,1),null);assert.equal(nearest([],0),null);
 assert.equal(nearest([{seconds:.5,source_seconds:.7}],.5),null);
 assert.equal(nearest([{seconds:.5,source_seconds:null}],.5),null);
});
test('speech is withheld on missing, sparse or still mouths even with claimed windows',()=>{
 for (const missing of [3,24,'still']) {
  const f=fixture();
  f.samples.forEach((p,i)=>{if(missing==='still')p.gap=.1;else if(i<missing)p.gap=null;});
  const x=read({...f,visualSpeechGuess:'blocked phrase',speechTiming:'continuous-pts-v1',windows:{mouth:[[0,12]]}});
  assert.equal(x.speech,null);
  assert.match(answer(x,'what did they say?').text,/withheld/);
  assert.ok(!JSON.stringify(x).includes('blocked phrase'));
  assert.equal(x.arm.length,1);
 }
});
test('legacy and unknown timing retain movement but suppress text',()=>{
 for(const speechTiming of [undefined,'unknown',true]) {
  const x=read({...fixture(),visualSpeechGuess:'example',speechTiming});
  assert.match(x.withheld,/timing/);assert.equal(x.speech,null);assert.equal(x.mouth.length,1);
 }
});
test('22 of 24 usable samples with movement and current timing can reveal a guess',()=>{
 const f=fixture();f.samples[0].gap=f.samples[1].gap=null;
 const x=read({...f,visualSpeechGuess:'example',speechTiming:'continuous-pts-v1'});
 assert.equal(x.speech,'example');assert.equal(x.withheld,null);
});

function joints({x=200,y=220,bend=0,step=0,reach=false}={}) {
  return [[x-22,y-100],[x+22,y-100],[x-22,y-50],[x+22,y-50],
    [x-22,y],[x+22,y],[x-20,y],[x+20,y],
    [x-20+bend,y+75-bend],[x+20+bend,y+75-bend],
    [x-20+bend+step,y+150-bend],[x+20+bend-step,y+150-bend]]
    .map((p,i)=>reach&&i===3?[x+75,y-100]:reach&&i===5?[x+130,y-100]:p);
}
function body(fn,fixedCamera=true) {
  return read({...fixture(),pose:{schema:'kinescope.pose.v1',width:640,height:480,fixedCamera,
    points:Array.from({length:24},(_,i)=>fn(i))}});
}
test('optional poses preserve older exports and never trust supplied labels',()=>{
 assert.equal(read(fixture()).motion,null);
 assert.match(answer(read(fixture()),'posture').text,/No body samples/);
 for (const point of [[640,0],[null,1],[0.5,0],['2',3],[10,10,10],false]) {
   assert.throws(()=>body(()=>{const row=joints();row[0]=point;return row;}));
 }
 assert.throws(()=>body(()=>[]));assert.throws(()=>body(()=>joints(),'yes'));
});
test('standing and seated-like geometry require sustained bilateral evidence',()=>{
 const r=body(i=>i<4?joints():joints({y:295,bend:75}));
 assert.deepEqual(r.motion.poses,[{label:'seated',range:[4,23]}]);
 assert.deepEqual(answer(r,'sitting').ranges,[[4,23]]);
 assert.deepEqual(answer(r,'standing').ranges,[]);
 assert.deepEqual(body(()=>Array(12).fill(null)).motion.poses,[]);
 assert.deepEqual(body(()=>Array(12).fill([50,50])).motion.poses,[]);
});
test('transition windows require continuous legs, vertical displacement and a fixed view',()=>{
 function rise(i) {
   const bend=Math.min(75,Math.max(0,(13-i)*15));
   return joints({y:220+bend,bend});
 }
 const data=body(rise);
 assert.deepEqual(data.motion.changes.map(c=>c.label),['rise']);
 assert.deepEqual(body(i=>rise(23-i)).motion.changes.map(c=>c.label),['lower']);
 assert.equal(body(i=>{const j=rise(i);if(i===10)j[11]=null;return j;}).motion.changes.length,0);
 assert.equal(body(i=>i<10?rise(0):rise(23)).motion.changes.length,0);
 assert.match(answer(body(rise,false),'transitions').text,/withheld/);
});
test('extension differs from lift and does not require a visible leg',()=>{
 const data=body(i=>{const j=joints({reach:i<3 || (i>=7&&i<13)});j[8]=null;return j;});
 assert.deepEqual(answer(data,'Did they reach?').ranges,[[7,12]]);
 assert.equal(data.motion.poses.length,0);
 assert.match(answer(data,'What did they intend to reach?').text,/cannot establish/);
});
test('walking-like travel requires alternating ankles, displacement and a fixed view',()=>{
 const side=i=>Math.floor(i/4)%2?40:0;
 const right=i=>joints({x:180+i*5,step:side(i)});
 assert.match(answer(body(right),'walking direction').text,/screen right/);
 assert.match(answer(body(i=>joints({x:350-i*5,step:side(i)})),'direction').text,/screen left/);
 assert.equal(body(right,false).motion.travel.length,0);
 assert.equal(body(i=>joints({x:180+i*5})).motion.travel.length,0);
 assert.equal(body(i=>joints({step:side(i)})).motion.travel.length,0);
 assert.equal(body(i=>{const j=right(i);if(i===12)j[8]=null;return j;}).motion.travel.length,0);
 assert.equal(body(i=>joints({x:180+i*5,step:i===8?40:0})).motion.travel.length,0);
});
test('direction links exclude a stationary lead-in and tail',()=>{
 const data=body(i=>joints({x:200+Math.max(0,Math.min(16,i-4))*6,step:Math.floor(i/4)%2?40:0}));
 assert.deepEqual(answer(data,'direction').ranges,[[4,20]]);
});

import {followReview, sceneAnswer, restrictedQuestion} from '../src/kinescope.mjs';

test('review follow-ups skip unaligned intervals and never wrap or seek on unrelated input',()=>{
 const frames=[{seconds:0},{seconds:0.5,source_seconds:0.85},{seconds:1}];
 const history=[{ranges:[[0,2],[6,8],[12,15]]}];
 assert.equal(followReview(history,'Show me!',frames).seekIndex,0);
 history.push(followReview(history,'show me',frames));
 history.push(followReview(history,'next',frames));
 assert.equal(history.at(-1).seekIndex,2);
 assert.equal(followReview(history,'next',frames).seekIndex,undefined);
 assert.equal(followReview(history,'previous',frames).seekIndex,0);
 assert.equal(followReview(history,'show me someone',frames),null);
 assert.equal(followReview([],'next',frames).seekIndex,undefined);
 assert.equal(followReview([{ranges:[[12,15]]}],'next',[]).seekIndex,undefined);
});

test('DVR sample answer preserves filter and input without identifying people',()=>{
 const scene={counts:[['car',2],['person',1]],threshold:.75,sharpened:true};
 const r=sceneAnswer(scene,.5);
 assert.match(r.text,/0.50s.*Sharpened.*0.75.*2 × car.*1 × person/);
 assert.deepEqual(r.ranges,[]);
 assert.match(sceneAnswer({...scene,counts:[]},0).text,/No displayed detections/);
 assert.match(sceneAnswer(null,0).text,/No DVR/);
 assert.equal(restrictedQuestion('Who is this person?'),true);
 assert.equal(restrictedQuestion('Were they angry?'),true);
 assert.equal(restrictedQuestion('How many objects?'),false);
});

test('a question about where the hand moved does not match the word here',()=>{
 const r=answer(read(fixture()),'Where was a hand raised?',0);
 assert.deepEqual(r.ranges,[[6,9]]);
});

import {timedAnswer} from '../src/kinescope.mjs';
test('time questions bind to a real measurement and never timestamp speech',()=>{
 const x=body(()=>joints({reach:true}));
 const r=timedAnswer(x,'What happened at 0.5 seconds?');
 assert.match(r.text,/0.50s.*standing-like.*extended/);
 assert.deepEqual(r.ranges,[[6,6]]);
 assert.deepEqual(timedAnswer(x,'At 2s?').ranges,[]);
 assert.deepEqual(timedAnswer(x,'At -1s?').ranges,[]);
 assert.equal(timedAnswer(x,'What did they say at 0.5s?'),null);
 assert.equal(timedAnswer(x,'Were they angry at 1s?'),null);
});

import { sampleCount, measure, finishMeasurements } from '../src/measurements.mjs';

test('local sampling stays within the accepted export cadence and duration',()=>{
  assert.deepEqual([0,NaN,Infinity,-1,12.02].map(sampleCount),[0,0,0,0,0]);
  assert.deepEqual([.5,1,2,12,12.01].map(sampleCount),[6,12,24,144,145]);
});

function bodyFixture() {
  const poseLandmarks = [];
  poseLandmarks[11]={x:.2,y:.5};
  poseLandmarks[12]={x:.4,y:.5};
  poseLandmarks[13]={x:.2,y:.4};
  poseLandmarks[15]={x:.2,y:.3};
  return {poseLandmarks};
}
test('wrist height uses source aspect ratio and excludes occluded elbows',()=>{
  const input = bodyFixture();
  const {sample,points} = measure(input,1000,500,3);
  assert.equal(sample.wrist,.5);
  assert.equal(sample.t,.25);
  assert.deepEqual(points[4],[200,150]);
  assert.equal(points.length,12);
  input.poseLandmarks[13].visibility=.65;
  assert.equal(measure(input,1000,500,3).sample.wrist,null);
  assert.equal(measure(input,1000,500,3).points[2],null);
});
test('mouth measurements require a sufficiently visible face',()=>{
  const faceLandmarks = Array.from({length:318},()=>({x:.5,y:.5}));
  faceLandmarks[61].x=.45;
  faceLandmarks[291].x=.55;
  faceLandmarks[33].x=.4;
  faceLandmarks[263].x=.6;
  faceLandmarks[14].y=.54;
  const frame = measure({faceLandmarks},1000,500,0);
  assert.ok(Math.abs(frame.sample.gap-.2)<1e-9);
  assert.equal(frame.sample.tilt,0);
  assert.equal(measure({faceLandmarks},200,100,0).sample.gap,null);
  faceLandmarks[14].y=1.1;
  assert.equal(measure({faceLandmarks},1000,500,0).sample.gap,null);
});
test('local output passes through the import validator and excludes speech and camera assumptions',()=>{
  const rows=Array.from({length:6},(_,i)=>measure(bodyFixture(),1000,500,i));
  const input={hash,duration:.5,width:1000,height:500,rows};
  const data=finishMeasurements(input);
  assert.deepEqual(data.arm,[[0,5]]);
  assert.equal(data.generated.hash,hash);
  assert.equal(data.generated.usable,6);
  assert.equal(data.motion.fixedCamera,false);
  assert.equal(data.speech,null);
  assert.throws(()=>finishMeasurements({...input,hash:'unverified'}));
  assert.throws(()=>finishMeasurements({...input,rows:rows.slice(1)}));
  assert.throws(()=>finishMeasurements({...input,rows:rows.map((_,i)=>measure({},1000,500,i))}),/No usable/);
});
test('isolated landmarks in an empty scene do not support a movement review',()=>{
  const input={hash,duration:.5,width:1000,height:500};
  const rows=Array.from({length:6},(_,i)=>measure(i===2?{}:bodyFixture(),1000,500,i));
  const result=finishMeasurements({...input,rows});
  assert.equal(result.generated.usable,3);
  assert.equal(result.samples[0].wrist,null);
  assert.ok(result.motion.rows[0].joints.every(x=>x===null));
  assert.deepEqual(result.arm,[[3,5]]);
  rows[4]=measure({},1000,500,4);
  assert.throws(()=>finishMeasurements({...input,rows}),/No usable landmarks/);
  for (const row of rows) row.sample.gap=.2;
  const faceOnly=finishMeasurements({...input,rows});
  assert.equal(faceOnly.generated.usable,6);
  assert.deepEqual(faceOnly.arm,[]);
});

import { checkFrame, flow, quality, presented } from '../src/frame-quality.mjs';
test('switching wrists cannot sustain a lift and simultaneous lifts keep both sides',()=>{
  function run(pattern) {
    const rows=Array.from(pattern,c=>{
      const {poseLandmarks:p}=bodyFixture();
      if(c!=='L') {p[14]=p[13];p[16]=p[15];}
      if(c==='R') delete p[15];
      return {poseLandmarks:p};
    }).map((r,i)=>measure(r,1000,500,i));
    return finishMeasurements({hash,duration:.5,width:1000,height:500,rows});
  }
  assert.deepEqual(run('LRLRLR').arm,[]);
  assert.deepEqual(run('LLLRRR').arm,[[0,2],[3,5]]);
  assert.deepEqual(run('LLBBRR').sides,{left:[[0,3]],right:[[2,5]]});
  assert.deepEqual(run('LLBBRR').arm,[[0,5]]);
});
test('legacy imports stay unsided and mixed or contradictory sides fail',()=>{
  const x=fixture();
  assert.equal(read(x).sides,null);
  x.samples[0].left=null;
  assert.throws(()=>read(x));
  for(const s of x.samples) Object.assign(s,{left:null,right:null});
  assert.throws(()=>read(x));
});
test('frame clock rejects duplicate, reversed, missing and distant presentation times',()=>{
  assert.equal(checkFrame(.125,2/12,.083),.125);
  for(const t of [.083,0,NaN,undefined,.4]) assert.throws(()=>checkFrame(t,2/12,.083));
});
test('abort cancels pending presentation and missing callbacks fail closed',async()=>{
  const ctrl=new AbortController();
  let cancelled;
  const pending=presented({requestVideoFrameCallback:()=>12,cancelVideoFrameCallback:id=>cancelled=id},ctrl.signal,()=>{});
  ctrl.abort();
  await assert.rejects(pending);
  assert.equal(cancelled,12);
  await assert.rejects(presented({},new AbortController().signal,()=>{}),/Frame timing/);
});
test('untextured borders are unknown and cannot establish stability',()=>{
  const flat=new Uint8Array(160*90);
  assert.deepEqual(flow(flat,flat,160,90),{vectors:[],stability:'unknown'});
  assert.deepEqual(quality([{exposure:.8,detail:4},{exposure:0,detail:0,stability:'unknown'}]),
    {score:50,quiet:0,moving:0,unknown:1});
});
test('rounding a visible edge joint stays in the source image',()=>{
  const pose=bodyFixture();
  pose.poseLandmarks[15]={x:.9999,y:.9999};
  assert.deepEqual(measure(pose,1000,500,0).points[4],[999,499]);
});

import { limbTrack, trail } from '../src/limb-track.mjs';
test('image paths never bridge missing joints or borrow the opposite limb',()=>{
  const rows=[0,5,null,20,25].map(x=>({joints:[x===null?null:[x,3],[1,1]]}));
  const times=[0,.1,.2,.3,.3].map(pts=>({pts}));
  const left=limbTrack({rows},0,times);
  assert.equal(left.distance,10);
  assert.equal(left.covered,4);
  assert.deepEqual(left.samples.map(s=>s.speed),[null,50,null,null,null]);
  assert.deepEqual(trail(left.samples,4),[[20,3],[25,3]]);
  assert.deepEqual(trail(left.samples,2),[]);
  assert.equal(limbTrack({rows},1).distance,0);
  assert.equal(limbTrack({rows},0).samples[1].speed,null);
});
test('flow recovers translated texture, with quiet and ambiguous controls',()=>{
  const w=160,h=96,a=new Uint8Array(w*h);
  let seed=42;
  for(let i=0;i<a.length;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    a[i]=seed>>>24;
  }
  assert.equal(flow(a,a,w,h).stability,'quiet');
  for(const [dx,dy] of [[2,-1],[-4,3],[0,4]]) {
    const b=a.map((_,i)=>a[i-dx-dy*w]??0);
    const result=flow(a,b,w,h);
    assert.equal(result.stability,'movement');
    assert.ok(result.vectors.length>=50);
    assert.ok(result.vectors.every(v=>v.dx===dx && v.dy===dy));
  }
});
test('side queries never infer left or right from a combined export',()=>{
  const f=fixture();
  assert.deepEqual(answer(read(f),'left wrist').ranges,[]);
  for(const p of f.samples) Object.assign(p,{left:null,right:p.wrist});
  assert.deepEqual(answer(read(f),'Right hand').ranges,[[6,9]]);
  assert.deepEqual(answer(read(f),'left wrist').ranges,[]);
});
test('a timed request never attributes a lift to an unseen wrist',()=>{
  const f=fixture();
  for(const p of f.samples) Object.assign(p,{left:null,right:p.wrist});
  assert.match(timedAnswer(read(f),'Left wrist at 0.5s').text,/left wrist unknown/);
  assert.match(timedAnswer(read(f),'Right wrist at 0.5s').text,/right wrist above shoulder/);
});
