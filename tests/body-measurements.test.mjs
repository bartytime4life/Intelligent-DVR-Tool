import test from 'node:test';
import assert from 'node:assert/strict';
import {imageAngle,summarizeBody,bodyReport} from '../src/body-measurements.mjs';
function fixture(){
  const straight=[[0,10],[30,10],[0,20],[30,20],[0,30],[30,30],[0,40],[30,40],[0,50],[30,50],[0,60],[30,60]];
  const bent=structuredClone(straight);bent[4]=[10,20];
  const gap=structuredClone(straight);gap[2]=null;
  return {sourceHash:'a'.repeat(64),model:'MediaPipe Holistic 0.5.1675471629',duration:.25,
    samples:[0,1,2].map(i=>({t:i/12})),motion:{width:640,height:480,rows:[straight,bent,gap].map(joints=>({joints}))}};
}
test('known angles and translation/scale invariance',()=>{
 assert.equal(imageAngle([0,0],[10,0],[10,10]),90);
 assert.equal(imageAngle([0,0],[10,0],[20,0]),180);
 assert.equal(imageAngle([0,0],[10,0],[0,0]),0);
 assert.equal(imageAngle([100,100],[120,100],[120,120]),90);
});
test('missing, nonfinite and short segments withhold angles',()=>{
 for(const a of [null,[NaN,0],[Infinity,0],[1,0],[1]])assert.equal(imageAngle(a,[0,0],[10,0]),null);
 assert.equal(imageAngle([5,0],[0,0],[0,5]),90);
});
test('joint statistics and paired samples do not fill occlusion',()=>{
 const s=summarizeBody(fixture());
 assert.deepEqual(s.angles[0],{name:'Left elbow',usable:2,missing:1,coverage:2/3,minimum:90,maximum:180,mean:135,excursion:90});
 assert.equal(s.paired[0].usable,2);assert.equal(s.paired[0].mean,45);
 assert.equal(s.angles[2].mean,180);assert.equal(s.paired[1].mean,0);
});
test('selection excludes outside angles and single samples have unknown span',()=>{
 const s=summarizeBody(fixture(),[1,1]);assert.equal(s.angles[0].mean,90);assert.equal(s.angles[0].excursion,null);
 const missing=summarizeBody(fixture(),[2,2]);assert.equal(missing.angles[0].mean,null);assert.equal(missing.paired[0].mean,null);
 for(const range of [[-1,1],[2,1],[0,3]])assert.throws(()=>summarizeBody(fixture(),range));
});
test('report carries provenance and both ranges without identity or raw coordinates',()=>{
 const d=fixture();d.speech='private words';d.name='private name';
 const r=bodyReport(d,[0,1],[2,2]);assert.equal(r.acceptance,'HOLD');assert.equal(r.source.sha256,d.sourceHash);
 assert.equal(r.baseline.angles[0].usable,0);assert.equal(r.source.origin,'imported-unsigned-metadata');
 assert.doesNotMatch(JSON.stringify(r),/private words|private name|joints|NaN|Infinity/);
});
