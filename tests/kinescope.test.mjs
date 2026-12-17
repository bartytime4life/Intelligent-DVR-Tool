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
