import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {test, before, after} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';

if (process.argv.length !== 3) throw Error('Usage: node synthetic-recovery.mjs <reviewed source checkout>');
const source = resolve(process.argv[2]);
const requireFromSource = createRequire(resolve(source, 'package.json'));
const {chromium} = requireFromSource('playwright');
const origin = 'http://dvr-recovery.invalid';
const modules = new Map(['live-ai.mjs', 'live-reply.mjs'].map(name => {
  const body = readFileSync(resolve(source, 'src', name), 'utf8');
  const hash = createHash('sha256').update(body).digest('hex');
  console.log(`Source ${name} sha256=${hash}`);
  return [`/${name}`, body];
}));

let browser;
before(async () => {
  const executablePath = process.env.DVR_CHROMIUM_PATH;
  browser = await chromium.launch({
    headless: true, timeout: 10000, ...(executablePath ? {executablePath} : {}),
    args: ['--disable-background-networking'],
  });
  console.log(`Chromium ${browser.version()}, ${process.platform}, Node ${process.version}`);
});
after(async () => { await browser?.close(); });

function installHarness({liveDetector, liveFrameStatus}) {
  const pending = [];
  const calls = [];
  let starts = 0;
  let first = true;
  let acknowledge;
  const id = n => String(n).repeat(32);
  const session = n => ({
    id:id(n), state:'live', camera:'Generated camera', model:'Generated model',
    rules:'Generated rules', model_id:'generated', rules_id:'generated',
    model_sha256:'9'.repeat(64),
  });
  const observation = {id:'a'.repeat(32), label:'person', score:0.9, seconds:0.1, rule:'Generated rule'};
  const jpeg = () => new Blob(['generated capture token'], {type:'image/jpeg'});
  const detector = liveDetector({
    token:'generated', camera:'Generated camera', model:'generated', rules:'generated',
    capture() {
      if (first) { first = false; return jpeg(); }
      return new Promise(resolve => pending.push(resolve));
    },
    fetcher:async (path, {signal}) => {
      calls.push({path, at:performance.now()});
      if (path === '/api/live/start') return Response.json(session(++starts));
      if (path === `/api/live/${id(1)}/stop`) {
        return new Promise((resolve, reject) => {
          acknowledge = () => resolve(Response.json({...session(1),state:'stopped'}));
          signal.addEventListener('abort', () => reject(signal.reason), {once:true});
        });
      }
      if (path.endsWith('/stop')) return Response.json({state:'stopped'});
      const n = Number(path.split('/')[3][0]);
      return Response.json({
        width:64, height:64, detector:'ran', session:session(n),
        detections:[{label:'person',score:0.9,box:[0,0,0.25,0.25]}],
        observations:calls.filter(call => call.path.endsWith('/frame')).length === 1 ? [observation] : [],
      });
    },
    onChange(state) {
      if (state.errorCode === 'FRAME_CAPTURE_TIMEOUT') console.log('fixture-capture-timeout');
    },
  });
  return {
    start:() => detector.start(),
    stop:() => detector.stop(),
    finish:(index) => pending[index](jpeg()),
    acknowledge:() => acknowledge(),
    snapshot() {
      const s = detector.snapshot;
      return {
        at:performance.now(), state:s.state, code:s.errorCode, session:s.session?.id,
        resultAt:s.resultAt, display:liveFrameStatus(s,performance.now()), result:Boolean(s.result),
        observations:s.observations.map(o => ({id:o.observation.id,stillSize:o.still?.size,at:o.capturedAt})),
        calls:[...calls], pending:pending.length,
      };
    },
  };
}

const callCount = (snapshot, suffix) => snapshot.calls.filter(c => c.path.endsWith(suffix)).length;
const read = page => page.evaluate(() => window.fixture.snapshot());
const invoke = (page, method, index) => page.evaluate(([name, i]) => window.fixture[name](i), [method,index]);

async function runBrowser(check, {virtual = true} = {}) {
  const context = await browser.newContext({offline:true, serviceWorkers:'block'});
  try {
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') {
        return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><title>Generated recovery control</title>'});
      }
      const body = modules.get(url.pathname);
      if (body) return route.fulfill({contentType:'text/javascript',body});
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    if (virtual) {
      await page.clock.install({time:new Date('2026-12-04T12:00:00Z')});
      await page.clock.pauseAt(new Date('2026-12-04T12:00:01Z'));
    }
    await page.goto(origin, {timeout:4000});
    await page.evaluate(async harness => {
      const production = await import('/live-ai.mjs');
      const install = Function(`return (${harness})`)();
      window.fixture = install(production);
    }, installHarness.toString());
    await invoke(page, 'start');
    if (virtual) await page.clock.runFor(200);
    else await page.waitForFunction(() => window.fixture.snapshot().pending === 1, null, {timeout:3000});
    const beforeFault = await read(page);
    assert.equal(beforeFault.state, 'live');
    assert.equal(beforeFault.pending, 1);
    assert.equal(callCount(beforeFault, '/frame'), 1);
    assert.equal(beforeFault.observations.length, 1);
    await check(page, beforeFault);
  } finally {
    await context.close();
  }
}

function checkTimeout(snapshot, beforeFault) {
  assert.equal(snapshot.state, 'failed');
  assert.equal(snapshot.code, 'FRAME_CAPTURE_TIMEOUT');
  assert.equal(snapshot.result, false);
  assert.equal(snapshot.display, 'waiting');
  assert.equal(callCount(snapshot, '/11111111111111111111111111111111/stop'), 1);
  assert.equal(callCount(snapshot, '/frame'), 1);
  assert.equal(callCount(snapshot, '/start'), 1);
  assert.deepEqual(snapshot.observations, beforeFault.observations);
}

test('S1 delayed Stop acknowledgment leaves timeout UI responsive and cannot stop the next run',
  {timeout:10000}, () => runBrowser(async (page, beforeFault) => {
    await page.clock.runFor(14799);
    assert.equal((await read(page)).state, 'live');
    await page.clock.runFor(1);
    checkTimeout(await read(page), beforeFault);
    await page.clock.runFor(1000);
    checkTimeout(await read(page), beforeFault);
    await invoke(page, 'start');
    let current = await read(page);
    assert.equal(current.session, '2'.repeat(32));
    assert.equal(current.pending, 2);
    await invoke(page, 'acknowledge');
    current = await read(page);
    assert.equal(current.state, 'live');
    assert.equal(current.session, '2'.repeat(32));
    assert.equal(callCount(current, '/stop'), 1);
    assert.deepEqual(current.observations, beforeFault.observations);
    await invoke(page, 'stop');
  }));

test('S2 a Chromium tab suspended past the deadline issues Stop after script execution resumes',
  {timeout:30000}, () => runBrowser(async (page, beforeFault) => {
    const cdp = await page.context().newCDPSession(page);
    const timeoutEvents = [];
    page.on('console', msg => { if (msg.text() === 'fixture-capture-timeout') timeoutEvents.push(performance.now()); });
    await cdp.send('Debugger.enable');
    const paused = new Promise(resolve => cdp.once('Debugger.paused', resolve));
    const evaluation = cdp.send('Runtime.evaluate', {expression:'debugger; void 0'}).catch(error => ({error}));
    const signal = new AbortController();
    let resumedAt;
    try {
      await Promise.race([paused, wait(3000, null, {signal:signal.signal}).then(() => {
        throw Error('Chromium did not acknowledge the suspension');
      })]);
      signal.abort();
      const pausedAt = performance.now();
      await wait(16500);
      assert.deepEqual(timeoutEvents, []);
      resumedAt = performance.now();
      const heldMs = resumedAt - pausedAt;
      assert.ok(heldMs >= 15000);
      console.log(`S2 paused_host_ms=${pausedAt.toFixed(1)} resume_requested_host_ms=${resumedAt.toFixed(1)} held_ms=${heldMs.toFixed(1)}`);
    } finally {
      signal.abort();
      await cdp.send('Debugger.resume').catch(() => {});
    }
    const completed = await evaluation;
    if (completed.error) throw completed.error;
    await page.waitForFunction(() => window.fixture.snapshot().code === 'FRAME_CAPTURE_TIMEOUT', null, {timeout:3000});
    const afterResume = await read(page);
    checkTimeout(afterResume, beforeFault);
    assert.equal(timeoutEvents.length, 1);
    assert.ok(timeoutEvents[0] >= resumedAt);
    console.log(`S2 timeout_host_ms=${timeoutEvents[0].toFixed(1)} stop_page_ms=${afterResume.calls.find(c => c.path.endsWith('/stop')).at.toFixed(1)}`);
    await invoke(page, 'acknowledge');
  }, {virtual:false}));

test('S3 stale result boundary and late capture isolation across an explicit restart',
  {timeout:10000}, () => runBrowser(async (page, beforeFault) => {
    await page.clock.runFor(1300);
    assert.equal((await read(page)).display, 'fresh');
    await page.clock.runFor(1);
    const stale = await read(page);
    assert.equal(stale.display, 'stale');
    assert.equal(stale.at - stale.resultAt, 1501);
    await page.clock.runFor(13499);
    checkTimeout(await read(page), beforeFault);
    await invoke(page, 'acknowledge');
    await invoke(page, 'start');
    await invoke(page, 'finish', 0);
    const beforeNewFrame = await read(page);
    assert.equal(beforeNewFrame.session, '2'.repeat(32));
    assert.equal(beforeNewFrame.result, false);
    assert.equal(callCount(beforeNewFrame, '/frame'), 1);
    await invoke(page, 'finish', 1);
    const afterNewFrame = await read(page);
    assert.equal(callCount(afterNewFrame, '/22222222222222222222222222222222/frame'), 1);
    assert.equal(afterNewFrame.display, 'fresh');
    assert.deepEqual(afterNewFrame.observations, beforeFault.observations);
    await invoke(page, 'stop');
  }));

test('S4 encoding wait counts toward the result age',
  {timeout:10000}, () => runBrowser(async (page, beforeFault) => {
    await page.clock.runFor(1700);
    await invoke(page, 'finish', 0);
    const afterSlowCapture = await read(page);
    assert.equal(callCount(afterSlowCapture, '/frame'), 2);
    assert.equal(afterSlowCapture.result, true);
    assert.equal(afterSlowCapture.at - afterSlowCapture.resultAt, 1700);
    assert.equal(afterSlowCapture.display, 'stale');
    assert.deepEqual(afterSlowCapture.observations, beforeFault.observations);
    await invoke(page, 'stop');
    await invoke(page, 'acknowledge');
  }));
