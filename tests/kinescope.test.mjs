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
