import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { recognitionFixture, trackingRecognitionFixture } from '../fixtures/recognition.mjs';
import { timedVideo, withSourceTimes } from '../fixtures/timed-recording.mjs';

const sha = createHash('sha256').update(timedVideo).digest('hex');
const upload = value => ({name:'review.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(value))});
function results(source = sha) {
  const value = withSourceTimes(trackingRecognitionFixture());
  for (const part of [value.receipt, value.trace, value.receipt.media_coverage]) part.source_sha256 = source;
  return value;
}
function movement(duration, source = sha) {
  const samples = Array.from({length:Math.ceil((duration - .001) * 12)}, (_, i) => ({t:i / 12, gap:i < 5 ? i * .05 : null, wrist:i < 4 ? .6 : 0, tilt:null}));
  return upload({schema:'kinescope.review.v2', source:'local single clip', model:'MediaPipe Holistic 0.5.1675471629', reviewRequired:true,
    source_sha256:source, durationSeconds:duration, samples, visualSpeechGuess:null});
}
async function open(page) {
  await page.goto('/#recognition');
  await page.getByRole('button', {name:/^Open saved results/}).click();
  await page.getByLabel('Open recognition results').setInputFiles(upload(results()));
}
const match = page => page.getByLabel('Match original recording').setInputFiles({name:'colors.webm', mimeType:'video/webm', buffer:timedVideo});

test('the timeline joins movement, opens moments and exports one record', async ({page}) => {
  await open(page);
  const timeline = page.getByRole('region', {name:'Context timeline'});
  await expect(timeline.getByText('Mouth movement: not measured anywhere in this recording.')).toBeVisible();
  await match(page);
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);

  // Movement for another file is refused and the timeline keeps saying not measured.
  await page.getByLabel(/I have permission to review/).check();
  const duration = await page.locator('.recognition-stage video').evaluate(v => v.duration);
  await page.getByLabel('Attach Kinescope metadata').setInputFiles(movement(duration, 'f'.repeat(64)));
  await expect(page.getByText(/recording fingerprint differs/)).toBeVisible();
  await expect(timeline.getByText('Mouth movement: not measured anywhere in this recording.')).toBeVisible();
  await page.getByLabel('Attach Kinescope metadata').setInputFiles(movement(duration));
  await expect(timeline.getByText(/Mouth moving once from 0:00\.0 to 0:00\.3\./)).toBeVisible();
  await expect(timeline.getByText(/Mouth movement: not measured for/)).toBeVisible();

  // Any sentence opens its moment in one action, by keyboard too.
  await page.getByRole('button', {name:'Next sample'}).click();
  await expect(page.getByLabel('Analyzed sample', {exact:true})).toHaveValue('1');
  await expect(timeline.locator('.context-now > .not-measured')).toContainText(['Mouth movement', 'Posture and reach']);
  const tracks = timeline.getByRole('button', {name:/^Show video at .*“person” tracks/});
  await tracks.focus(); await page.keyboard.press('Enter');
  await expect(page.getByLabel('Analyzed sample', {exact:true})).toHaveValue('0');
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);

  await timeline.getByRole('button', {name:/^List all 2 entries/}).first().click();
  await expect(timeline.locator('.context-entries li')).toHaveCount(2);
  await timeline.getByRole('button', {name:/Show everything/}).click();
  await timeline.getByRole('combobox').selectOption('gaps');
  await expect(timeline.locator('.context-entries li').first()).toContainText('not measured');

  const saved = page.waitForEvent('download');
  await timeline.getByRole('button', {name:'Download timeline JSON'}).click();
  const value = JSON.parse(await readFile(await (await saved).path(), 'utf8'));
  expect(value.schema).toBe('intelligent-dvr.context-timeline.v10');
  expect(value.source).toMatchObject({sha256:sha, fingerprint_matched:true});
  expect(value.entries.some(e => e.kind === 'mouth')).toBe(true);

  // Clearing movement returns the record to not measured.
  await page.getByRole('button', {name:'Clear metadata'}).click();
  await expect(timeline.getByText('Mouth movement: not measured anywhere in this recording.')).toBeVisible();
});

test('results with a single sample open before the recording is matched', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const value = recognitionFixture();
  value.receipt.frames_read = value.trace.frames_read = value.receipt.frames_analyzed = 1; value.trace.frames.length = 1;
  await page.goto('/#recognition');
  await page.getByRole('button', {name:/^Open saved results/}).click();
  await page.getByLabel('Open recognition results').setInputFiles(upload(value));
  await expect(page.getByRole('region', {name:'Context timeline'}).getByText('Mouth movement: not measured anywhere in this recording.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the timeline fits a phone and brings the video back into view', async ({page}) => {
  await page.setViewportSize({width:390, height:844});
  await open(page); await match(page);
  const timeline = page.getByRole('region', {name:'Context timeline'});
  await timeline.locator('.context-entries button').last().click();
  await expect(page.locator('.recognition-stage')).toBeInViewport({ratio:.9});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
