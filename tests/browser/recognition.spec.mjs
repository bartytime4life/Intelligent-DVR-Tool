import { timedVideo, withSourceTimes } from '../fixtures/timed-recording.mjs';
import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { recognitionFixture, trackingRecognitionFixture } from '../fixtures/recognition.mjs';
import { parseReceipt } from '../../src/data.mjs';

const upload = value => ({name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});

test('Recognition opens v2/v3 even-track summaries and historical v1 results', async ({page}, testInfo) => {
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  for(const method of ['bytetrack-style-iou-kalman-v2','bytetrack-style-iou-kalman-v3']){
    await page.getByLabel('Open recognition results').setInputFiles(upload(trackingRecognitionFixture(method)));
    await expect(page.getByText('No recording attached. Results alone are unverified metadata.')).toBeVisible();
    await expect(page.getByRole('heading', {name:/^Tracks /})).toBeVisible();
    await expect(page.locator('.recognition-tracks .recognition-counts')).toContainText('median 0.3 s');
  }
  await page.screenshot({path:testInfo.outputPath('v3-tracks.png'),fullPage:true});
  await page.getByLabel('Open recognition results').setInputFiles(upload(trackingRecognitionFixture('bytetrack-style-iou-kalman-v1')));
  await expect(page.locator('.recognition-tracks .recognition-counts')).toContainText('median 0.5 s');
  const malformed = trackingRecognitionFixture();
  malformed.trace.tracking.classes.person.median_duration_seconds = .5;
  await page.getByLabel('Open recognition results').setInputFiles(upload(malformed));
  await expect(page.getByRole('alert')).toContainText('Invalid tracking class summary');
});

test('recognition keeps evidence separate, rejects wrong files, and sends observations to review', async ({page}) => {
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  await expect(page.getByRole('heading', {name:'Recognition', exact:true})).toBeVisible();
  await page.getByLabel('Open recognition results').setInputFiles(upload(recognitionFixture()));
  await expect(page.getByText('No recording attached. Results alone are unverified metadata.')).toBeVisible();
  await expect(page.locator('.recognition-counts')).toContainText('person');
  await page.getByLabel('Match original recording').setInputFiles({name:'wrong.webm',mimeType:'video/webm',buffer:Buffer.from('wrong file')});
  await expect(page.getByRole('alert')).toContainText('does not match');
  await expect(page.locator('.recognition-boxes')).toHaveCount(0);
  await page.getByRole('button',{name:'Next sample'}).click();
  await expect(page.getByText('No detections meet this display threshold.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Send 1 observations to Events'}).click();
  await page.getByRole('button',{name:'Events',exact:false}).first().click();
  await expect(page.locator('.event-table-row').filter({hasText:'test-recording'})).toBeVisible();
  // The queue updates before its shared browser save lock commits storage.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('dvr.events.v1') || '[]')))
    .toEqual(parseReceipt(recognitionFixture().receipt));
});

test('recognition rejects mixed provenance and displays partial coverage on a narrow screen', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  const mixed = recognitionFixture(); mixed.trace.source_sha256 = 'f'.repeat(64);
  await page.getByLabel('Open recognition results').setInputFiles(upload(mixed));
  await expect(page.getByRole('alert')).toContainText('provenance');
  await expect(page.locator('.recognition-stage')).toHaveCount(0);
  const partial = recognitionFixture(); partial.receipt.state = partial.trace.state = 'partial';
  await page.getByLabel('Open recognition results').setInputFiles(upload(partial));
  await expect(page.getByText('PARTIAL · legacy result; coverage unverified', {exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('Recognition provenance distinguishes decision clocks even when both reviews have source timestamps', async ({page}) => {
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  const input = page.getByLabel('Open recognition results');
  const panel = page.locator('.recognition-provenance');
  const legacy = withSourceTimes(recognitionFixture());
  await input.setInputFiles(upload(legacy));
  await panel.getByText('Provenance and limits').click();
  await expect(panel.getByText(/estimated decision times from the nominal frame rate/)).toBeVisible();
  await expect(panel).not.toContainText('used source frame timestamps');

  // Frame five is at .7 seconds in the recording and .5 seconds at nominal FPS.
  const timed = structuredClone(legacy);
  const {trace} = timed;
  for (const part of [timed.receipt, trace]) {
    part.decision_clock = 'source-pts-v1';
    part.events[0].frame_index = 0;
  }
  trace.source_time_base = [1, 1000];
  trace.source_start_pts = 0;
  Object.assign(trace.frames[0], {source_pts:0, source_end_seconds:.1});
  Object.assign(trace.frames[1], {source_pts:700, source_end_seconds:.8, seconds:.7});
  await input.setInputFiles(upload(timed));
  await expect(panel.getByText(/used source frame timestamps for rule decisions/)).toBeVisible();
  await expect(panel).toContainText('Recording metadata lists 10.000 FPS');
  await expect(panel).not.toContainText(/constant frame rate|estimated decision times/i);
});

test('matching synthetic recording enables boxes only at paused analyzed samples', async ({page}) => {
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  const bytes = timedVideo;
  const buffer=Buffer.from(bytes), sha=createHash('sha256').update(buffer).digest('hex');
  await page.getByLabel('Open recognition results').setInputFiles(upload(withSourceTimes(recognitionFixture(sha))));
  await page.getByLabel('Match original recording').setInputFiles({name:'synthetic.webm',mimeType:'video/webm',buffer});
  await expect(page.locator('.recognition-status')).toContainText('fingerprint matched');
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:/^Events/}).click();
  await expect(page.locator('video')).not.toBeVisible();
  expect(await page.locator('video').evaluate(el=>el.paused)).toBe(true);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Recognition'}).click();
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);
  await expect(page.getByText(/Legacy analysis. The player uses source times/)).toBeVisible();
  await page.screenshot({path:'test-results/recognition-desktop.png',fullPage:true});
  await page.locator('video').evaluate(el=>el.play());
  await expect(page.locator('.recognition-boxes')).toHaveCount(0);
  await page.getByRole('button',{name:'Next sample'}).click();
  await expect(page.locator('.recognition-boxes')).toHaveCount(1);
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(0);
  await page.getByRole('button',{name:'Previous sample'}).click();
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);
  await page.getByLabel('Open recognition results').setInputFiles(upload(recognitionFixture('f'.repeat(64))));
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.locator('.recognition-boxes')).toHaveCount(0);
});

test('legacy verified PTS selects orange VFR frame 5, persists its still and reopens the same picture', async ({page})=>{
  const bundle=withSourceTimes(recognitionFixture(createHash('sha256').update(timedVideo).digest('hex')));
  bundle.receipt.events[0].seconds=.5; // The original rule time lies on blue frame four.
  const load=async()=>{
    await page.getByLabel('Open recognition results').setInputFiles(upload(bundle));
    await page.getByLabel('Match original recording').setInputFiles({name:'colors.webm',mimeType:'video/webm',buffer:timedVideo});
  };
  const orange=async el=>el.evaluate(async v=>{
    if(v.decode) await v.decode();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(v,0,0,1,1);
    const [r,g,b]=ctx.getImageData(0,0,1,1).data;
    return r>200 && g>80 && b<45;
  });
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  await load();
  await page.locator('.recognition-event').first().click();
  await expect(page.getByLabel('Analyzed sample',{exact:true})).toHaveValue('1');
  await expect(page.locator('.recognition-boxes')).toHaveCount(1);
  expect(await orange(page.locator('.recognition-stage video'))).toBe(true);
  await page.getByRole('button',{name:/Send 1 observations/}).click();
  await expect(page).toHaveURL(/#events$/);
  await expect(page.locator('.event-table-row img.event-still')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dvr.events.v1')||'[]').length)).toBe(1);
  await page.reload();
  expect(await orange(page.locator('.event-table-row img.event-still'))).toBe(true);
  await page.locator('.event-table-row').click();
  await page.getByRole('button',{name:'Open in Recognition'}).click();
  await load();
  await expect(page.getByLabel('Analyzed sample',{exact:true})).toHaveValue('1');
  await expect(page.locator('.recognition-boxes')).toHaveCount(1);
  expect(await orange(page.locator('.recognition-stage video'))).toBe(true);
});

test('rapid sample replacement, manual scrubbing and unavailable confirmation cannot leave stale boxes', async ({page})=>{
  const review=withSourceTimes(recognitionFixture(createHash('sha256').update(timedVideo).digest('hex')));
  await page.goto('/#recognition');
  await page.getByRole('button',{name:/^Open saved results/}).click();
  await page.getByLabel('Open recognition results').setInputFiles(upload(review));
  await page.getByLabel('Match original recording').setInputFiles({name:'colors.webm',mimeType:'video/webm',buffer:timedVideo});
  const video=page.locator('.recognition-stage video');
  const boxes=page.locator('.recognition-boxes');
  await expect(boxes.locator('rect')).toHaveCount(2);
  // Delay the orange callback beyond the return to blue, even after cancellation.
  await video.evaluate(v=>{
    v.requestVideoFrameCallback=callback=>{window.latePicture=callback;return 0;};
  });
  await page.getByRole('button',{name:'Next sample'}).click();
  await expect(boxes).toHaveCount(0);
  await page.waitForFunction(()=>typeof window.latePicture==='function');
  await video.evaluate(v=>{delete v.requestVideoFrameCallback;});
  await page.getByRole('button',{name:'Previous sample'}).click();
  await expect(boxes.locator('rect')).toHaveCount(2);
  await page.evaluate(()=>window.latePicture(0,{mediaTime:.7}));
  await expect(boxes.locator('rect')).toHaveCount(2);
  await video.evaluate(v=>{v.currentTime=.5;});
  await expect(boxes).toHaveCount(0);
  await page.evaluate(()=>{HTMLVideoElement.prototype.requestVideoFrameCallback=undefined;});
  await page.getByRole('button',{name:'Next sample'}).click();
  await expect(page.locator('.recognition-caption')).toContainText('confirmation is unavailable');
  await expect(page.getByRole('button',{name:'Retry selected frame'})).toBeVisible();
  await expect(boxes).toHaveCount(0);
  await page.getByRole('button',{name:/Send 1 observations/}).click();
  await expect(page.locator('.event-table-row')).toHaveCount(1);
  await expect(page.locator('img.event-still')).toHaveCount(0);
});
