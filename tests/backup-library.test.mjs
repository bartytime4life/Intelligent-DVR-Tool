import { readInventory } from '../src/xprotect-inventory.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DEFAULT_LIBRARY_CONFIG, libraryRequest, libraryConfig, cameraConfig, openLibraryItem, libraryCoverage, storageSize } from '../src/backup-library.mjs';
import { MAX_VIDEO_BYTES } from '../src/recognition.mjs';
import { recognitionFixture } from './fixtures/recognition.mjs';

const video = Buffer.from('controlled DVR backup bytes');
const sha = createHash('sha256').update(video).digest('hex');
const row = {id:'a'.repeat(32),name:'driveway.mp4',state:'completed',sha256:sha,bytes:video.length};
const serve = (resultSha = sha, source = video) => async path => new Response(path.endsWith('/result') ? JSON.stringify(recognitionFixture(resultSha)) : source);
const folders = {...DEFAULT_LIBRARY_CONFIG,source_folder:'/media/oem',backup_folder:'/media/backup'};

test('folder settings accept explicit integers and send only known fields', () => {
  assert.deepEqual(libraryConfig({...folders,max_storage_gib:'100',reserve_gib:'2',settle_seconds:'60',unrelated:'ignored'}), folders);
  assert.equal(libraryConfig({...folders,source_folder:' /media/oem '} ).source_folder,'/media/oem');
});
test('folder settings refuse same directories, absent paths and invalid resource bounds', () => {
  assert.throws(() => libraryConfig({...folders,backup_folder:'/media/oem/'}),/separate/);
  assert.throws(() => libraryConfig({...folders,source_folder:''}),/Choose/);
  for (const [key,values] of [['max_storage_gib',[0,1000001,2.5,'']],['reserve_gib',[0,1025]],['settle_seconds',[29,3601]],['recursive',[1,'true']]]) {
    for (const value of values) assert.throws(() => libraryConfig({...folders,[key]:value}));
  }
});
test('camera setup accepts explicit private channel and preserves credentials only in body', async () => {
  const camera=cameraConfig({name:' Front entrance ',host:'192.168.1.20',port:'554',path:'/documented/channel?stream=main',username:'admin',password:'private secret'});
  assert.equal(camera.name,'Front entrance'); assert.equal(camera.port,554);
  await libraryRequest('/cameras',{setup:true,token:'private-token',body:camera,fetcher:async (url,options) => {
    assert.equal(url,'/api/setup/cameras'); assert.equal(options.method,'POST');
    assert.equal(options.headers['X-DVR-Token'],'private-token'); assert.equal(options.credentials,'same-origin');
    assert.equal(options.redirect,'error'); assert.equal(options.cache,'no-store');
    assert.equal(JSON.parse(options.body).password,'private secret');
    assert.ok(options.signal instanceof AbortSignal); return new Response('{}');
  }});
});
test('camera setup refuses public, loopback, ambiguous or URL host inputs and undocumented path forms', () => {
  const values={name:'Driveway',host:'10.0.0.20',port:554,path:'/known'};
  for (const host of ['8.8.8.8','127.0.0.1','172.32.0.1','192.168.01.1','10.0.0.999','rtsp://192.168.1.20','camera.local']) assert.throws(()=>cameraConfig({...values,host}),/private|IPv4/);
  for (const host of ['10.0.0.1','172.16.0.1','172.31.255.254','192.168.2.30']) assert.equal(cameraConfig({...values,host}).host,host);
  for (const path of ['','channel','//elsewhere','/newline\n','/fragment#secret']) assert.throws(()=>cameraConfig({...values,path}),/channel path/);
  for (const port of [0,65536,2.2,'bad']) assert.throws(()=>cameraConfig({...values,port}),/port/);
});
test('status is read only; actions require bodies; local endpoint errors preserve status and explanation', async () => {
  const requests=[];
  const fetcher=async(url,options)=>{requests.push([url,options]); return new Response('{}');};
  await libraryRequest('/status',{token:'t',fetcher}); await libraryRequest('/stop',{token:'t',body:{},fetcher});
  assert.equal(requests[0][0],'/api/library/status'); assert.equal(requests[0][1].method,'GET'); assert.equal(requests[1][1].body,'{}');
  for (const error of ['Check backup disk',{message:'Check backup disk'}]) {
    await assert.rejects(libraryRequest('/status',{fetcher:async()=>new Response(JSON.stringify({error}),{status:503})}),err=>err.status===503&&err.message==='Check backup disk');
  }
  await assert.rejects(libraryRequest('/status',{fetcher:async()=>{throw Error('Failed to fetch');}}),/backup service.*unavailable/);
  await assert.rejects(libraryRequest('/../private',{fetcher}),/Invalid/);
});
test('backup review reuses recognition parser and verifies result and exact copied source', async () => {
  const opened=await openLibraryItem(row,'token',undefined,serve());
  assert.equal(opened.bundle.receipt.source_sha256,sha); assert.equal(opened.file.size,video.length); assert.equal(opened.name,row.name);
  await assert.rejects(openLibraryItem(row,'token',undefined,serve('f'.repeat(64))),/fingerprint changed/);
  await assert.rejects(openLibraryItem(row,'token',undefined,serve(sha,Buffer.from('changed'))),/does not match/);
});
test('incomplete, invalid-id, oversized and cancelled reviews cannot replace a current review', async () => {
  for (const change of [{state:'queued'},{id:'../../private'},{sha256:'bad'}]) await assert.rejects(openLibraryItem({...row,...change},'t'),/completed/);
  await assert.rejects(openLibraryItem({...row,bytes:MAX_VIDEO_BYTES+1},'t'),/too large/);
  const controller=new AbortController(); controller.abort();
  await assert.rejects(openLibraryItem(row,'t',controller.signal,async()=>assert.fail('Cancelled opening must not fetch')),/cancelled/);
  await assert.rejects(openLibraryItem(row,'t',undefined,async()=>new Response('too big',{headers:{'content-length':String(MAX_VIDEO_BYTES+1)}})),/size limit/);
});
test('cancelling a backup review terminates its hashing worker', {timeout:1000}, async () => {
  const originalWorker=globalThis.Worker, controller=new AbortController(); let terminated=false;
  globalThis.Worker=class {
    postMessage() { queueMicrotask(()=>controller.abort()); }
    terminate() { terminated=true; }
  };
  try {
    await assert.rejects(openLibraryItem(row,'t',controller.signal,serve()),error=>error.name==='AbortError');
    assert.equal(terminated,true);
  } finally {globalThis.Worker=originalWorker;}
});
test('coverage is absent until completion and remains qualified for partial or missing metadata', () => {
  assert.equal(libraryCoverage({state:'analyzing',coverage:'completed'}),'');
  assert.equal(libraryCoverage({state:'completed',coverage:'completed'}),'Analysis finished · recording coverage unverified');
  assert.equal(libraryCoverage({state:'completed',coverage:'partial'}),'Partial analysis · recording coverage unverified');
  assert.match(libraryCoverage({state:'completed',coverage:'unverified'}),/unverified/);
  assert.match(libraryCoverage({state:'completed',coverage:{}}),/unverified/);
  assert.match(libraryCoverage({state:'completed',coverage:{termination:'frame-limit',status:'not-checked'}}),/frame limit|frame-limit|frame limit|decoded-frame limit/);
  assert.equal(storageSize(1024**3),'1.0 GiB'); assert.equal(storageSize(undefined),'not available');
});

test('XProtect creates only standard LAN source fields and validates camera and stream', () => {
  const guid = 'ab112233-4455-6677-8899-aabbccddeeff';
  const base = {name:'Lobby',host:'10.1.2.3',port:8554,username:'viewer',password:'fixture'};
  const input = {...base,profile:'xprotect',guid:'{'+guid.toUpperCase()+'}',path:'/stale'};
  assert.deepEqual(cameraConfig(input), {...base,path:'/live/'+guid});
  for (const stream of [0,'0',9,'10','15'])
    assert.equal(cameraConfig({...input,stream}).path, '/live/'+guid+'/'+stream);
  for (const stream of [-1,16,'01','1/2',' 1',null,false,[]])
    assert.throws(()=>cameraConfig({...input,stream}), /stream/);
  for (const bad of ['',guid+'?x',guid+'/1','{'+guid,'0'.repeat(8)+'-0000-0000-0000-000000000000'])
    assert.throws(()=>cameraConfig({...input,guid:bad}), /GUID/);
  for (const override of [{host:'127.0.0.1'},{host:'8.8.8.8'},{port:65536},{username:' '},{password:''}])
    assert.throws(()=>cameraConfig({...input,...override}));
});

test('XProtect stream GUID is separate, normalized, and ignored in numbered mode', () => {
  const guid = 'ab112233-4455-6677-8899-aabbccddeeff';
  const id = '28dc44c3-079e-4c94-8ec9-60363451eb41';
  const base = {name:'Hall',host:'10.1.2.3',port:554,username:'viewer',password:'fixture',profile:'xprotect',guid,stream:'guid'};
  assert.equal(cameraConfig({...base,streamId:'{'+id.toUpperCase()+'}'}).path, '/live/'+guid+'/'+id);
  assert.equal(cameraConfig({...base,stream:'0',streamId:id}).path, '/live/'+guid+'/0');
  for (const streamId of [undefined,null,'',guid,id+'/1',id+'?bad','0','00000000-0000-0000-0000-000000000000'])
    assert.throws(()=>cameraConfig({...base,streamId}), /stream GUID/);
});

const inventoryCamera = {id:'ab112233-4455-6677-8899-aabbccddeeff',displayName:'Hall: east',enabled:true};
const inventory = {site:'Building 1',count:1,array:[inventoryCamera]};
const importList = data => readInventory(new Blob([typeof data === 'string' ? data : JSON.stringify(data)]));

test('inventory preserves disabled rows, distinguishes repeated names and normalizes GUIDs', async () => {
  const other = {...inventoryCamera,id:'{CD112233-4455-6677-8899-AABBCCDDEEFF}',enabled:false};
  const list = await importList({...inventory,count:2,array:[inventoryCamera,other]});
  assert.equal(list.site,inventory.site);
  assert.equal(list.cameras[1].id,'cd112233-4455-6677-8899-aabbccddeeff');
  assert.ok(list.cameras.every(c=>c.duplicate));
  assert.equal(list.cameras[1].enabled,false);
});

test('inventory refuses partial, ambiguous or credential-bearing files as a whole', async () => {
  for (const bad of [{...inventory,count:2},{...inventory,next:'more'},{...inventory,site:' '},
      {...inventory,count:0,array:[]},{...inventory,count:2,array:[inventoryCamera,inventoryCamera]},
      {...inventory,count:1001,array:Array(1001).fill(inventoryCamera)},
      JSON.stringify(inventory).replace('"enabled":true','"enabled":false,"enabled":true')])
    await assert.rejects(importList(bad));
  for (const extra of [{enabled:'false'},{enabled:null},{id:'bad'}, {displayName:'bad\nname'},
      {displayName:'rtsp://example.invalid/'},{password:'private value'},{username:'viewer'},{host:'10.1.2.3'}])
    await assert.rejects(importList({...inventory,array:[{...inventoryCamera,...extra}]}),
      err=>!err.message.includes('private value'));
});

test('inventory bounds the read and refuses invalid encoding or changed length', async () => {
  await assert.rejects(readInventory({size:1048577,arrayBuffer:()=>assert.fail()}),/1 MiB/);
  await assert.rejects(readInventory(new Blob([new Uint8Array([255])])),/UTF-8/);
  await assert.rejects(readInventory({size:3,arrayBuffer:()=>new ArrayBuffer(2)}),/UTF-8/);
});
