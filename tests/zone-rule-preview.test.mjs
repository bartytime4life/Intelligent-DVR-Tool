import test from 'node:test';
import assert from 'node:assert/strict';
import {FACILITY_CLASSES,compileZoneRules,previewZoneRules} from '../src/facility-zones.mjs';

const cameras=[{id:'door',name:'Loading entrance'}];
const zone=()=>({name:'Walkway',type:'object_watch',enabled:true,expectedClasses:['person','chair'],dwellSeconds:3,
  imageRegion:{cameraId:'door',rect:[.1,.2,.3,.4],threshold:.7,maxGap:2}});

test('preview follows actual export while changing allowed classes without mutating the saved zone',()=>{
  const saved=zone(), before=JSON.stringify(saved);
  const draft={...saved,expectedClasses:[...saved.expectedClasses,'backpack']};
  for(const value of [saved,draft]){
    const result=previewZoneRules(value,cameras);
    assert.equal(result.ready,true);
    assert.deepEqual(result.labels,compileZoneRules(value,cameras).map(rule=>rule.label));
    assert.equal(result.labels.length,FACILITY_CLASSES.length-value.expectedClasses.length);
  }
  assert.ok(previewZoneRules(saved,cameras).labels.includes('backpack'));
  assert.ok(!previewZoneRules(draft,cameras).labels.includes('backpack'));
  assert.equal(JSON.stringify(saved),before);
});

test('restricted zones flag person regardless of the object-watch allow list',()=>{
  const result=previewZoneRules({...zone(),type:'restricted',expectedClasses:['person']},cameras);
  assert.deepEqual(result.labels,['person']);
  assert.equal(result.cameraName,'Loading entrance');
  assert.equal(result.dwell,3);
  assert.equal(result.threshold,.7);
  assert.equal(result.maxGap,2);
});

test('disabled, missing-camera, invalid-region and all-allowed drafts expose no ready preview',()=>{
  const base=zone();
  for(const value of [{...base,enabled:false},{...base,imageRegion:undefined},
    {...base,imageRegion:{...base.imageRegion,cameraId:'missing'}},
    {...base,imageRegion:{...base.imageRegion,rect:[.9,.2,.3,.4]}},
    {...base,expectedClasses:[...FACILITY_CLASSES]},
    {...base,dwellSeconds:NaN},{...base,expectedClasses:['carton']}]){
    const result=previewZoneRules(value,cameras);
    assert.equal(result.ready,false);
    assert.deepEqual(result.labels,[]);
    assert.ok(result.problem);
  }
});
