import test from 'node:test';
import { liveBackendLabel, liveSetupInfo } from '../src/live-ai.mjs';
import assert from 'node:assert/strict';
import { liveCounts, liveBoxLabel, boxesFresh, liveFrameStatus, liveObservationEvent, liveDetector, liveRequest, LIVE_BOX_MAX_AGE_MS } from '../src/live-ai.mjs';
import { restoreSnapshot } from '../src/data.mjs';
import { parseRecognition, validateTracking, trackRows, boxLabel, mergeRecognitionEvents } from '../src/recognition.mjs';
import { filterEvents, queueCSV } from '../src/review-queue.mjs';
import { recognitionFixture } from './fixtures/recognition.mjs';

const session = { id: 'a'.repeat(32), camera: 'Front door', model:'Generated detector', rules:'Generated rules', model_sha256: 'b'.repeat(64), state: 'live' };
const observation = { id: 'c'.repeat(32), camera: 'Front door', label: 'person', score: .91, seconds: 3.2, started_seconds: 3.2,
  rule: 'person present in door for 0s', review_required: true };

const catalogue = () => ({token:'generated-token', live:{enabled:true, limits:{active_sessions:2},
  models:[{id:'model',name:'Generated detector'}], rules:[{id:'rules',name:'Generated rules',models:['model']}]}});

test('live setup uses validated, independent choices without changing the service reply', () => {
  const value = catalogue(), original = structuredClone(value), info = liveSetupInfo(value);
  assert.equal(info.state, 'ready');
  assert.equal(info.token, value.token);
  assert.deepEqual(info.live, {models:value.live.models, rules:value.live.rules, limits:value.live.limits});
  info.live.rules[0].models.push('another-model');
  info.live.models[0].name = 'Changed choice';
  assert.deepEqual(value, original);
  value.live.models[0].name = '📷'.repeat(80); // Match Python's character-count limit.
  assert.equal(liveSetupInfo(value).state, 'ready');
});

test('incomplete live setup is unavailable instead of reaching rendering or activation', () => {
  const damage = [
    value => {delete value.token;}, value => {value.token = ' ';},
    value => {delete value.live.limits;}, value => {value.live.limits.active_sessions = 0;},
    value => {value.live.limits.active_sessions = '2';}, value => {value.live.limits.active_sessions = Infinity;},
    value => {value.live.models = {};}, value => {value.live.models = [null];},
    value => {delete value.live.models[0].name;}, value => {value.live.models[0].id = '';},
    value => {value.live.models.push({...value.live.models[0]});}, value => {value.live.rules = {};},
    value => {value.live.rules[0].models = null;}, value => {value.live.rules[0].models = 'model';},
    value => {value.live.rules[0].models = ['missing-model'];},
    value => {value.live.rules.push({...value.live.rules[0]});}, value => {value.live.enabled = 'true';},
  ];
  for (const change of damage) {
    const value = catalogue(); change(value);
    const info = liveSetupInfo(value);
    assert.equal(info.state, 'unavailable'); assert.match(info.message, /setup needs attention/);
    assert.equal(info.live, undefined); assert.equal(info.token, undefined);
  }
  for (const value of [null, [], 'reply']) assert.match(liveSetupInfo(value).message, /setup needs attention/);
});

test('disabled, older and empty live catalogues stay unavailable without invented choices', () => {
  const empty = catalogue(); empty.live.models = []; empty.live.rules = [];
  const incompatible = catalogue(); incompatible.live.rules[0].models = [];
  for (const value of [{}, {live:{enabled:false}}, empty, incompatible]) {
    const info = liveSetupInfo(value);
    assert.equal(info.state, 'unavailable'); assert.match(info.message, /configured local model and compatible rules/);
    assert.equal(info.live, undefined); assert.equal(info.token, undefined);
  }
});

test('the tile labels actual execution and each CPU fallback reason', () => {
  assert.equal(liveBackendLabel({ runtime: { backend_id: 'onnxruntime-cuda' } }), 'GPU · CUDA');
  assert.equal(liveBackendLabel({ acceleration: { requested: 'cuda-preferred' } }), 'CPU · OpenCV');
  assert.equal(liveBackendLabel({ acceleration: { code: 'CUDA_START_FAILED_CPU_FALLBACK' } }), 'CPU · GPU could not start');
  assert.equal(liveBackendLabel({ acceleration: { code: 'GPU_DISABLED_AFTER_FAILURE' } }), 'CPU · GPU disabled after failure');
  assert.equal(liveBackendLabel({ acceleration: { code: 'GPU_SLOT_BUSY' } }), 'CPU · GPU worker in use');
});

test('live counts, labels and box freshness describe only the analyzed frame', () => {
  const detections = [{ label: 'person', score: .9, track: 3 }, { label: 'person', score: .5 }, { label: 'car', score: .8, track: 1 }, { label: 'dog', score: .2 }];
  assert.deepEqual(liveCounts(detections), [['person', 2], ['car', 1]]);
  assert.equal(liveBoxLabel(detections[0]), 'person #3 0.90');
  assert.equal(liveBoxLabel(detections[1]), 'person 0.50');
  assert.equal(boxesFresh({ result: {}, resultAt: 1000 }, 1000 + LIVE_BOX_MAX_AGE_MS), true);
  assert.equal(boxesFresh({ result: {}, resultAt: 1000 }, 1001 + LIVE_BOX_MAX_AGE_MS), false);
  assert.equal(boxesFresh({ result: null, resultAt: 1000 }, 1000), false);
});

test('a live observation becomes a pending, recording-free queue entry that survives storage validation', () => {
  const event = liveObservationEvent(observation, session, Date.UTC(2026, 10, 1, 18, 4, 5));
  assert.equal(event.id, `live-${'c'.repeat(32)}`);
  assert.equal(event.mode, 'live-model');
  assert.equal(event.status, 'pending');
  assert.equal(event.cameraName, 'Front door');
  assert.deepEqual(event.provenance, { model_sha256: 'b'.repeat(64), state: 'live', session: 'a'.repeat(32), captured_at: '2026-11-01T18:04:05.000Z' });
  assert.equal('source_sha256' in event.provenance, false);
  assert.deepEqual(restoreSnapshot('dvr.events.v1', [event], null), [event]);
  for (const change of [e => { e.provenance.state = 'completed'; }, e => { e.provenance.session = 'x'; }, e => { e.camera = 1; },
    e => { e.provenance.source_sha256 = 'd'.repeat(64); }, e => { e.provenance.captured_at = 'soon'; }, e => { delete e.provenance; }]) {
    const changed = structuredClone(event); change(changed);
    assert.equal(restoreSnapshot('dvr.events.v1', [changed], null), null);
  }
  assert.throws(() => liveObservationEvent({ ...observation, id: 'short' }, session, Date.now()));
  // Live entries join the queue like other observations and keep earlier decisions.
  const merged = mergeRecognitionEvents([{ ...event, status: 'confirmed' }], [event]);
  assert.equal(merged[0].status, 'confirmed');
  assert.equal(filterEvents(merged, { mode: 'live-model' }).length, 1);
  assert.match(queueCSV(merged), /live-model/);
});

function service({ frames = [], startState = 'live' } = {}) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, method: options.method, type: options.headers['Content-Type'], body: options.body });
    const json = value => ({ ok: true, json: async () => value });
    if (url.endsWith('/start')) return json({ ...session, state: startState, error: startState === 'live' ? null : { message: 'Model missing.' } });
    if (url.endsWith('/stop')) return json({ ...session, state: 'stopped' });
    const next = frames.shift();
    if (!next) return new Promise(() => {}); // Hold the loop until stop() aborts.
    if (next.error) return { ok: false, status: next.status || 409, json: async () => ({ error: next.error }) };
    return json({width:640,height:360,detector:'ran',detections:[],observations:[],...next,session});
  };
  return { calls, fetcher };
}

test('the detector starts explicitly, sends one frame at a time and keeps observations with their still', async () => {
  const frame = { width: 640, height: 360, detector: 'ran', detections: [{ label: 'person', score: .9, box: [.1, .1, .2, .5], track: 1 }], observations: [observation], timing: { total_ms: 80 } };
  const { calls, fetcher } = service({ frames: [frame, { error: { code: 'BUSY', message: 'busy' }, status: 429 }, { ...frame, observations: [] }] });
  const snapshots = [];
  let t = 0;
  const still = new Blob(['jpeg'], { type: 'image/jpeg' });
  const detector = liveDetector({ token: 'tok', model: 'yolox-s', rules: 'presence', camera: 'Front door', capture: async () => still,
    onChange: s => snapshots.push(s), fetcher, now: () => (t += 50), wall: () => 1000, wait: async () => {} });
  assert.equal(calls.length, 0); // Nothing runs until start().
  await detector.start();
  for (let i = 0; i < 20 && calls.filter(c => c.url.includes('/frame')).length < 4; i++) await new Promise(r => setTimeout(r, 0));
  const frames = calls.filter(c => c.url.includes('/frame'));
  assert.deepEqual(calls[0], { url: '/api/live/start', method: 'POST', type: 'application/json', body: JSON.stringify({ model: 'yolox-s', rules: 'presence', camera: 'Front door' }) });
  assert.ok(frames.length >= 3);
  assert.ok(frames.every(c => c.type === 'image/jpeg' && c.body === still));
  const last = snapshots.at(-1);
  assert.equal(last.state, 'live');
  assert.equal(last.observations.length, 1);
  assert.equal(last.observations[0].still, still);
  assert.equal(last.observations[0].capturedAt, 1000);
  assert.ok(last.fps > 0);
  assert.equal(detector.snapshot.skippedBusy, 1);
  detector.markSent(observation.id);
  assert.equal(snapshots.at(-1).observations[0].sent, true);
  assert.equal(snapshots.at(-1).observations[0].still, null);
  detector.stop();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(snapshots.at(-1).state, 'stopped');
  assert.equal(snapshots.at(-1).observations.length, 1); // Observations stay sendable after Stop AI.
  assert.ok(calls.some(c => c.url === `/api/live/${session.id}/stop`));
});

test('start and frame failures stop the detector with the service message', async () => {
  let snapshots = [];
  let { fetcher } = service({ startState: 'failed' });
  let detector = liveDetector({ token: 't', model: 'm', rules: 'r', camera: session.camera, capture: async () => new Blob(['x']), onChange: s => snapshots.push(s), fetcher, wait: async () => {} });
  await detector.start();
  assert.equal(snapshots.at(-1).state, 'failed');
  assert.equal(snapshots.at(-1).error, 'Model missing.');
  snapshots = [];
  ({ fetcher } = service({ frames: [{ error: { code: 'WORKER_TIMEOUT', message: 'Local AI took too long.' } }] }));
  detector = liveDetector({ token: 't', model: 'm', rules: 'r', camera: session.camera, capture: async () => new Blob(['x']), onChange: s => snapshots.push(s), fetcher, wait: async () => {} });
  await detector.start();
  for (let i = 0; i < 10 && snapshots.at(-1).state !== 'failed'; i++) await new Promise(r => setTimeout(r, 0));
  assert.equal(snapshots.at(-1).state, 'failed');
  assert.equal(snapshots.at(-1).error, 'Local AI took too long.');
  await assert.rejects(liveRequest('/x', { token: 't', fetcher: async () => { throw TypeError('offline'); } }), /local AI service is unavailable/);
});

for (const stage of ['start', 'frame']) test(`an expired ${stage} session exposes its recovery code and preserves unsent stills`, async () => {
  const kept = {observation, still:new Blob(['generated retained still']), capturedAt:5, session};
  const detector = liveDetector({token:'expired-token', model:'m', rules:'r', camera:session.camera, observations:[kept],
    capture:async () => new Blob(['generated frame']), wait:async () => {}, fetcher:async path => {
      if (stage === 'frame' && path.endsWith('/start')) return {ok:true, json:async () => session};
      return {ok:false, status:403, json:async () => ({error:{code:'SESSION', message:'Reconnect to the local service and retry.'}})};
    }});
  await detector.start();
  for (let i=0; i<20 && detector.snapshot.state !== 'failed'; i++) await new Promise(resolve => setTimeout(resolve,0));
  assert.equal(detector.snapshot.state, 'failed');
  assert.equal(detector.snapshot.errorCode, 'SESSION');
  assert.deepEqual(detector.snapshot.observations, [kept]);
  assert.equal(detector.snapshot.result, null);
  detector.stop();
});

test('retained live observations keep their original session and stable completion ID after prepend',async()=>{
  const older={observation:{...observation,id:'d'.repeat(32)},still:new Blob(['old']),capturedAt:1000,session:{...session,id:'e'.repeat(32)}};
  const {fetcher}=service({frames:[{observations:[observation],detections:[]}]});
  const detector=liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,observations:[older],capture:async()=>new Blob(['new']),fetcher,wait:async()=>{}});
  await detector.start();
  for(let i=0;i<20&&detector.snapshot.observations.length<2;i++)await new Promise(r=>setTimeout(r,0));
  detector.markSent(older.observation.id);
  const observations=detector.snapshot.observations;
  assert.equal(observations[0].sent,undefined);
  assert.equal(observations[1].sent,true);
  assert.equal(liveObservationEvent(observations[1].observation,observations[1].session,1000).provenance.session,older.session.id);
  assert.equal(observations[0].session.id,session.id);
  detector.dismiss(older.observation.id);assert.equal(detector.snapshot.observations.length,1);detector.stop();
});

test('slow inference does not make already-stale capture boxes fresh',async()=>{
  let clock=100;
  const serviceMock=service({frames:[{observations:[],detections:[]}]});
  const detector=liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,capture:async()=>new Blob(['jpeg']),now:()=>clock,
    fetcher:async(url,options)=>{if(url.includes('/frame'))clock+=2000;return serviceMock.fetcher(url,options);},wait:async()=>{}});
  await detector.start();
  for(let i=0;i<20&&!detector.snapshot.result;i++)await new Promise(r=>setTimeout(r,0));
  assert.equal(boxesFresh(detector.snapshot,clock),false);detector.stop();
});

test('recognition results carry validated short-lived tracks', () => {
  const value = recognitionFixture();
  value.trace.frames[0].detections[0].track = 1;
  value.trace.tracking = { schema: 'intelligent-dvr.tracks.v1', method: 'bytetrack-style-iou-kalman-v1', tracks_dropped: 0,
    classes: { person: { tracks: 1, median_duration_seconds: 0, longest_duration_seconds: 0 } },
    tracks: [{ id: 1, label: 'person', first_seconds: 0, last_seconds: 0, duration_seconds: 0, hits: 1, max_score: .9, mean_score: .9,
      path: [[0, .2, .45]], zones: { entry: { entered_seconds: 0, seconds: 0 } } }] };
  const run = parseRecognition(value);
  assert.equal(run.tracking.byId.get(1).label, 'person');
  assert.deepEqual(trackRows(run.tracking, run.trace.frames).map(t => [t.id, t.frame]), [[1, 0]]);
  assert.equal(boxLabel(run.trace.frames[0].detections[0]), 'person #1 0.90');
  assert.equal(parseRecognition(recognitionFixture()).tracking, null); // Older results have no tracks.
  for (const change of [
    v => { v.trace.frames[0].detections[0].track = 2; },
    v => { v.trace.frames[0].detections[1].track = 1; }, // a car box on a person track
    v => { v.trace.frames[0].detections[2].track = 1; }, // the same track twice in one frame
    v => { v.trace.tracking.tracks[0].first_seconds = .1; },
    v => { v.trace.tracking.tracks.push({ ...v.trace.tracking.tracks[0] }); },
    v => { v.trace.tracking.schema = 'other'; },
    v => { v.trace.tracking.tracks[0].duration_seconds = 'bad'; },
    v => { v.trace.tracking.tracks[0].duration_seconds = 12; },
    v => { v.trace.tracking.classes.person.longest_duration_seconds = {}; },
    v => { v.trace.tracking.classes.person.median_duration_seconds = 'bad'; },
    v => { v.trace.tracking.classes.person.tracks = 2; },
    v => { v.trace.tracking.classes = []; },
    v => { delete v.trace.tracking; },
  ]) {
    const changed = structuredClone(value); change(changed);
    assert.throws(() => parseRecognition(changed));
  }
  assert.equal(validateTracking({ frames: [] }), null);
});

test('a restarted detector keeps the previous run’s unsent observations', async () => {
  const kept = { observation, still: new Blob(['x']), capturedAt: 5 };
  const snapshots = [];
  const { fetcher } = service();
  const detector = liveDetector({ token: 't', model: 'm', rules: 'r', camera: session.camera, capture: async () => null, observations: [kept],
    onChange: s => snapshots.push(s), fetcher, wait: async () => {} });
  assert.deepEqual(detector.snapshot.observations, [kept]);
  await detector.start();
  assert.equal(snapshots[0].state, 'starting');
  assert.deepEqual(snapshots.at(-1).observations, [kept]);
  detector.stop();
});

function stalledReply(signal) {
  return new Promise((resolve, reject) => {
    const guard = setTimeout(() => reject(Error('AI request remained stalled')), 500);
    const aborted = () => {clearTimeout(guard); reject(signal.reason);};
    if (signal.aborted) aborted(); else signal.addEventListener('abort', aborted, {once:true});
  });
}

for (const stage of ['headers', 'body']) test(`live AI bounds a stalled response ${stage}`, {timeout:1000}, async () => {
  await assert.rejects(liveRequest('/start', {token:'t', timeout:20, fetcher:async (path, {signal}) => {
    if (stage === 'headers') return stalledReply(signal);
    return {ok:true, json:() => stalledReply(signal)};
  }}), error => error.name === 'TimeoutError' && /in time/.test(error.message));
});

for (const stage of ['start', 'frame']) test(`a stalled live AI ${stage} releases active state and keeps unsent observations`, {timeout:1000}, async () => {
  const kept = {observation, still:new Blob(['kept']), capturedAt:5};
  const detector = liveDetector({token:'t', model:'m', rules:'r', camera:session.camera, observations:[kept],
    capture:async () => new Blob(['generated']), timeouts:{start:20, frame:20},
    fetcher:async (path, {signal}) => {
      if (path.endsWith('/start') && stage !== 'start') return {ok:true, json:async () => session};
      return stalledReply(signal);
    }});
  await detector.start();
  const until = Date.now() + 600;
  while (detector.snapshot.state !== 'failed' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(detector.snapshot.state, 'failed');
  assert.match(detector.snapshot.error, /in time/);
  assert.deepEqual(detector.snapshot.observations, [kept]);
  if (stage === 'start') assert.match(detector.snapshot.error, /Startup could not be confirmed/);
  detector.stop();
});

test('late startup from a cancelled run cannot replace a newer live AI session', async () => {
  let completeFirst, starts = 0; const stopped = [];
  const newer = {...session, id:'d'.repeat(32)};
  const detector = liveDetector({token:'t', model:'m', rules:'r', camera:session.camera, capture:async () => null,
    wait:async () => new Promise(resolve => setTimeout(resolve, 0)), fetcher:async path => {
      if (path.endsWith('/start')) {
        starts++;
        if (starts === 1) return new Promise(resolve => {completeFirst = () => resolve({ok:true, json:async () => session});});
        return {ok:true, json:async () => newer};
      }
      stopped.push(path); return {ok:true, json:async () => ({})};
    }});
  const first = detector.start(); detector.stop();
  await detector.start(); completeFirst(); await first;
  assert.equal(detector.snapshot.state, 'live'); assert.equal(detector.snapshot.session.id, newer.id);
  assert.ok(stopped.includes(`/api/live/${session.id}/stop`));
  detector.stop();
});


test('live results distinguish waiting, stale and fresh frames, including a zero clock', () => {
  assert.equal(liveFrameStatus(null, 100), 'waiting');
  assert.equal(liveFrameStatus({result:null}, 100), 'waiting');
  const ai = {result:{detections:[]}, resultAt:0};
  assert.equal(liveFrameStatus(ai, 0), 'fresh');
  assert.equal(liveFrameStatus(ai, LIVE_BOX_MAX_AGE_MS), 'fresh');
  assert.equal(liveFrameStatus(ai, LIVE_BOX_MAX_AGE_MS + 1), 'stale');
  for (const now of [-1, NaN, Infinity]) assert.equal(boxesFresh(ai, now), false);
  assert.equal(boxesFresh({result:{}, resultAt:NaN}, 100), false);
});

async function waitForLive(check) {
  const until = Date.now() + 1000;
  while (!check() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(check(), 'expected live detector state arrived');
}

test('invalid frame replies stop only the accepted session and preserve earlier review atomically', async () => {
  for (const problem of ['malformed','mismatched','duplicate','invalid JSON']) {
    const kept = {observation,session,still:new Blob(['kept']),capturedAt:5};
    const paths = [], snapshots = [];
    const frame = {width:640,height:360,detector:'ran',session,detections:[],observations:[{...observation,id:'d'.repeat(32)}]};
    if (problem === 'malformed') frame.detections = {};
    if (problem === 'mismatched') frame.session = {...session,id:'e'.repeat(32)};
    if (problem === 'duplicate') frame.observations = [observation];
    const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,observations:[kept],
      capture:async () => new Blob(['generated']),wait:async () => {},onChange:s => snapshots.push(s),
      fetcher:async path => {
        paths.push(path);
        return {ok:true,json:async () => {
          if (path.endsWith('/start')) return session;
          if (problem === 'invalid JSON' && path.endsWith('/frame')) throw new SyntaxError('generated parse failure');
          return path.endsWith('/stop') ? {} : frame;
        }};
      }});
    await detector.start();
    await waitForLive(() => detector.snapshot.state === 'failed');
    assert.match(detector.snapshot.error,/invalid or mismatched reply/);
    assert.deepEqual(detector.snapshot.observations,[kept]);
    assert.equal(detector.snapshot.result,null);
    assert.ok(snapshots.every(s => s.result === null));
    assert.equal(paths.filter(p => p.endsWith('/frame')).length,1);
    assert.deepEqual(paths.filter(p => p.endsWith('/stop')),[`/api/live/${session.id}/stop`]);
    detector.stop();
  }
});

test('malformed startup replies cannot submit frames or interpolate untrusted session paths', async () => {
  for (const bad of [{...session,id:'../another'},{...session,camera:'Other source'},{...session,model:{}},null]) {
    const paths = [];
    const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,
      capture:async () => {throw Error('capture must not run');},
      fetcher:async path => {paths.push(path); return {ok:true,json:async () => bad};}});
    await detector.start();
    assert.equal(detector.snapshot.state,'failed');
    assert.match(detector.snapshot.error,/invalid or mismatched reply/);
    assert.deepEqual(paths,['/api/live/start']);
    detector.stop();
  }
});

test('a cancelled startup reply cannot choose another camera session to stop', async () => {
  let complete; const paths = [];
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,
    fetcher:async path => {
      paths.push(path);
      return new Promise(resolve => {complete = () => resolve({ok:true,json:async () => ({...session,camera:'Other camera'})});});
    }});
  const starting = detector.start(); detector.stop(); complete(); await starting;
  assert.deepEqual(paths,['/api/live/start']);
  assert.equal(detector.snapshot.state,'stopped');
});

test('busy and rejected-frame counters publish even when the next reply stalls', async () => {
  const snapshots = [];
  const {fetcher} = service({frames:[
    {error:{code:'BUSY', message:'busy'}, status:429},
    {error:{code:'FRAME_INVALID', message:'invalid'}, status:400},
    {error:{code:'FRAME_SIZE', message:'large'}, status:400},
  ]});
  const detector = liveDetector({token:'t', model:'m', rules:'r', camera:session.camera, capture:async () => new Blob(['frame']),
    fetcher, onChange:snapshot => snapshots.push(snapshot), wait:async () => {}});
  try {
    await detector.start();
    await waitForLive(() => snapshots.at(-1)?.frameErrors === 2);
    assert.ok(snapshots.some(snapshot => snapshot.skippedBusy === 1 && snapshot.frameErrors === 0));
    assert.equal(snapshots.at(-1).skippedBusy, 1);
  } finally { detector.stop(); }
});

test('bounded live observations count unsent replacements but not already-sent copies', async () => {
  const retained = Array.from({length:20}, (_, index) => ({
    observation:{...observation, id:index.toString(16).padStart(32,'0')},
    still:new Blob(['retained']), capturedAt:5, session, ...(index === 19 ? {sent:true} : {}),
  }));
  const {fetcher} = service({frames:[
    {observations:[{...observation,id:'e'.repeat(32)}], detections:[]},
    {observations:[{...observation,id:'f'.repeat(32)}], detections:[]},
  ]});
  const snapshots = [];
  const detector = liveDetector({token:'t', model:'m', rules:'r', camera:session.camera, capture:async () => new Blob(['frame']),
    observations:retained, observationsDropped:2, fetcher,
    onChange:snapshot => snapshots.push(snapshot), wait:async () => {}});
  try {
    await detector.start();
    await waitForLive(() => detector.snapshot.observationsDropped === 3);
    assert.equal(detector.snapshot.observations.length, 20);
    assert.equal(detector.snapshot.observations[0].observation.id, 'f'.repeat(32));
    assert.equal(snapshots.find(snapshot => snapshot.result)?.observationsDropped, 2);
    detector.markSent('f'.repeat(32));
    detector.dismiss('e'.repeat(32));
    assert.equal(detector.snapshot.observationsDropped, 3);
  } finally { detector.stop(); }
});

test('initial live observation bounds also account for discarded unsent input', () => {
  const observations = Array.from({length:23}, (_, index) => ({observation, sent:index === 22}));
  const detector = liveDetector({observations, observationsDropped:4, fetcher:async () => {}, capture:async () => null});
  assert.equal(detector.snapshot.observations.length, 20);
  assert.equal(detector.snapshot.observationsDropped, 6);
});


for (const missing of ['null','error']) test(
  `live AI ends a ${missing} capture run when frames remain unavailable`, {timeout:2000}, async () => {
  const kept = {observation,session,still:new Blob(['kept capture']),capturedAt:5};
  const {calls,fetcher} = service();
  let clock = 0, waits = 0;
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,
    observations:[kept],fetcher,now:()=>clock,
    capture:async () => {if (missing === 'error') throw Error('generated capture failure'); return null;},
    wait:async () => {
      clock += 1000;
      if (++waits > 20) return new Promise(() => {});
      await new Promise(resolve => setTimeout(resolve,0));
    }});
  try {
    await detector.start();
    await waitForLive(() => detector.snapshot.state === 'failed');
    assert.equal(detector.snapshot.errorCode,'FRAME_CAPTURE_TIMEOUT');
    assert.match(detector.snapshot.error,/camera frame.*in time/);
    assert.deepEqual(detector.snapshot.observations,[kept]);
    assert.equal(detector.snapshot.result,null);
    assert.equal(calls.filter(call => call.url.endsWith('/frame')).length,0);
    assert.equal(calls.filter(call => call.url.endsWith('/stop')).length,1);
  } finally {detector.stop();}
});

test('an unresolved capture ends AI and a late image cannot be submitted', {timeout:2000}, async () => {
  let finishCapture, captures = 0;
  const kept = {observation,session,still:new Blob(['kept']),capturedAt:5};
  const {calls,fetcher} = service();
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,
    observations:[kept],fetcher,timeouts:{capture:20},
    capture:() => {captures++; return new Promise(resolve => {finishCapture=resolve;});}});
  try {
    await detector.start();
    await waitForLive(() => detector.snapshot.state === 'failed');
    assert.equal(detector.snapshot.errorCode,'FRAME_CAPTURE_TIMEOUT');
    assert.equal(captures,1);
    assert.equal(calls.filter(call => call.url.endsWith('/stop')).length,1);
    finishCapture(new Blob(['late generated image']));
    await new Promise(resolve => setTimeout(resolve,0));
    assert.equal(calls.filter(call => call.url.endsWith('/frame')).length,0);
    assert.deepEqual(detector.snapshot.observations,[kept]);
  } finally {detector.stop();finishCapture?.(null);}
});

test('capture encoding time counts toward frame freshness and observation time', async () => {
  let clock = 0, wallClock = 100000, captures = 0, finishLater;
  const {fetcher} = service({frames:[{observations:[observation]}]});
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,fetcher,
    now:()=>clock,wall:()=>wallClock,capture:async () => {
      if (++captures > 1) return new Promise(resolve => {finishLater=resolve;});
      clock += 2000; wallClock += 2000;
      return new Blob(['encoded generated image']);
    }});
  try {
    await detector.start();
    await waitForLive(() => Boolean(detector.snapshot.result));
    assert.equal(detector.snapshot.resultAt,0);
    assert.equal(liveFrameStatus(detector.snapshot,clock),'stale');
    assert.equal(detector.snapshot.observations[0].capturedAt,100000);
  } finally {detector.stop();finishLater?.(null);}
});

test('a fresh frame renews the page capture wait before later source loss', {timeout:2000}, async () => {
  let clock = 0, captures = 0, waits = 0;
  const {calls,fetcher} = service({frames:[{observations:[observation]}]});
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,fetcher,
    now:()=>clock,capture:async () => ++captures === 3 ? new Blob(['generated fresh frame']) : null,
    wait:async () => {
      clock += 5000;
      if (++waits > 6) return new Promise(() => {});
      await new Promise(resolve => setTimeout(resolve,0));
    }});
  try {
    await detector.start();
    await waitForLive(() => detector.snapshot.state === 'failed');
    assert.equal(detector.snapshot.errorCode,'FRAME_CAPTURE_TIMEOUT');
    assert.ok(clock >= 25000 && clock < 30000,`expired at ${clock}`);
    assert.equal(calls.filter(call => call.url.endsWith('/frame')).length,1);
    assert.equal(detector.snapshot.observations.length,1);
    assert.equal(detector.snapshot.result,null);
  } finally {detector.stop();}
});

test('an old capture deadline cannot stop a newer explicit live AI run', {timeout:2000}, async () => {
  const newer = {...session,id:'e'.repeat(32)};
  let starts = 0, captures = 0, finishOld;
  const paths = [];
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,
    maxFps:1000,timeouts:{capture:30},now:()=>0,
    capture:() => ++captures === 1 ? new Promise(resolve => {finishOld=resolve;})
      : Promise.resolve(new Blob(['new run image'])),
    wait:async () => new Promise(resolve => setTimeout(resolve,1)),
    fetcher:async path => {
      paths.push(path);
      if (path.endsWith('/start')) return {ok:true,json:async () => ++starts === 1 ? session : newer};
      if (path.endsWith('/stop')) return {ok:true,json:async () => ({})};
      return {ok:true,json:async () => ({width:64,height:64,detector:'ran',detections:[],observations:[],session:newer})};
    }});
  try {
    await detector.start();
    detector.stop();
    await detector.start();
    await new Promise(resolve => setTimeout(resolve,70));
    finishOld(new Blob(['old late image']));
    await new Promise(resolve => setTimeout(resolve,0));
    assert.equal(detector.snapshot.state,'live');
    assert.equal(detector.snapshot.session.id,newer.id);
    assert.equal(paths.filter(path => path === `/api/live/${newer.id}/stop`).length,0);
    assert.equal(paths.filter(path => path === `/api/live/${session.id}/frame`).length,0);
  } finally {detector.stop();finishOld?.(null);}
});


test('a readiness callback may cancel and restart before the old capture loop begins', async () => {
  const newer = {...session,id:'f'.repeat(32)};
  let starts = 0, captures = 0, finishSecond, secondStart;
  const detector = liveDetector({token:'t',model:'m',rules:'r',camera:session.camera,
    capture:async () => {captures++; return null;},
    wait:async () => new Promise(() => {}),
    onChange:snapshot => {
      if (snapshot.state === 'live' && snapshot.session.id === session.id) {
        detector.stop();
        secondStart=detector.start();
      }
    },
    fetcher:async path => {
      if (path.endsWith('/start')) {
        if (++starts === 1) return {ok:true,json:async () => session};
        return new Promise(resolve => {finishSecond=()=>resolve({ok:true,json:async () => newer});});
      }
      return {ok:true,json:async () => ({})};
    }});
  try {
    await detector.start();
    assert.equal(detector.snapshot.state,'starting');
    assert.equal(captures,0);
    finishSecond();
    await secondStart;
    assert.equal(detector.snapshot.state,'live');
    assert.equal(detector.snapshot.session.id,newer.id);
    assert.equal(captures,1);
  } finally {detector.stop();finishSecond?.();}
});
