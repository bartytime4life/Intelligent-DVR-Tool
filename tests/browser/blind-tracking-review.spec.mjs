import { test, expect } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const taskId = 'a'.repeat(64);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const upload = (page, record) => page.getByLabel('Load draft').setInputFiles({
  name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(record)),
});

async function download(page, name) {
  const pending = page.waitForEvent('download');
  await button(page, name).click();
  const file = await pending;
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}

async function fillPixels(page, fields) {
  for (const [field, value] of Object.entries(fields)) {
    await page.getByLabel(field, { exact: true }).fill(String(value));
  }
}

test.use({ offline: true });

test.afterEach(async ({ page }) => {
  const urls = (await page.requests()).map(request => request.url());
  expect(urls.filter(url => /^https?:/.test(url)), 'Review must stay offline').toEqual([]);
  expect(await page.pageErrors()).toEqual([]);
});

test.beforeEach(async ({ page }, testInfo) => {
  await page.route(/^https?:/, route => route.abort());
  const packet = await page.evaluate(task_id => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 32;
    const png = canvas.toDataURL().split(',')[1];
    return {
      task_id, width: 64, height: 32, frame_count: 5, stride: 2, classes: ['person', 'car'],
      frames: [0, 2, 4].map(frame_index => ({ frame_index, seconds: frame_index / 10, png })),
    };
  }, taskId);
  const template = await readFile(new URL('../../tools/tracking_review.html', import.meta.url), 'utf8');
  const path = testInfo.outputPath('synthetic review.html');
  await writeFile(path, template.replace('__DVR_PACKET__', JSON.stringify(packet)));
  await page.goto(pathToFileURL(path).href);
  await expect(page.getByRole('img', { name: 'Source frame 0' })).toBeVisible();
});

test('a blind draft preserves uncertainty and needs complete, independent review for export', async ({ page }) => {
  const independent = page.getByRole('checkbox');
  const exportLabels = button(page, 'Export labels');
  await page.getByLabel('Reviewer alias').fill('reviewer-A');
  await expect(independent).toBeDisabled();
  const { x, y, width, height } = await page.locator('#stage').boundingBox();
  await page.mouse.move(x + width * .5, y + height * .75);
  await page.mouse.down();
  await page.mouse.move(x + width * .25, y + height * .25);
  await page.mouse.up();
  await expect(button(page, 'Mark empty')).toBeDisabled();
  await button(page, 'Next frame').click();
  await button(page, 'Unsure').click();
  const draft = await download(page, 'Save draft');
  expect(draft).toEqual({
    schema: 'intelligent-dvr.blind-labels.v1', task_id: taskId, reviewer: 'reviewer-A', independent: false,
    frames: [
      { frame_index: 0, state: 'labeled', objects: [{
        label: 'person', track_id: 'person-1', box: [.25, .25, .25, .5].map(n => expect.closeTo(n, 2)),
      }] },
      { frame_index: 2, state: 'uncertain', objects: [] },
      { frame_index: 4, state: 'unreviewed', objects: [] },
    ],
  });

  await page.reload();
  await upload(page, draft);
  await expect(page.getByRole('img', { name: 'Source frame 2' })).toBeVisible();
  await button(page, 'Reuse person-1').click();
  await page.getByText('Enter box in pixels').click();
  await fillPixels(page, { Left: 24, Top: 8, Width: 16, Height: 16 });
  await button(page, 'Add box').click();
  await button(page, 'Next frame').click();
  await button(page, 'Mark empty').click();
  await expect(independent).toBeDisabled();
  await button(page, 'Next unfinished').click();
  await button(page, 'Resolve').click();
  await expect(exportLabels).toBeDisabled();
  await independent.check();
  const final = await download(page, 'Export labels');
  expect(final).toEqual({ ...draft, independent: true, frames: [
    draft.frames[0],
    { frame_index: 2, state: 'labeled', objects: [{ label: 'person', track_id: 'person-1', box: [.375, .25, .25, .5] }] },
    { frame_index: 4, state: 'empty', objects: [] },
  ] });

  await page.reload();
  await upload(page, final);
  await expect(page.getByRole('status')).toContainText('Draft loaded');
  await expect(independent).not.toBeChecked();
  await expect(exportLabels).toBeDisabled();
  await upload(page, { ...draft, task_id: 'b'.repeat(64), reviewer: 'other' });
  await expect(page.getByRole('status')).toContainText('wrong task');
  await independent.check();
  expect(await download(page, 'Export labels')).toEqual(final);
});

test.describe('mobile review', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('removing a car leaves the frame unreviewed until explicitly marked empty', async ({ page }) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByLabel('Object class').selectOption('car');
    await page.getByText('Enter box in pixels').tap();
    await fillPixels(page, { Left: 56, Top: 8, Width: 16, Height: 16 });
    await button(page, 'Add box').tap();
    await expect(page.getByRole('status')).toContainText('inside the image');
    await page.getByLabel('Width', { exact: true }).fill('8');
    await button(page, 'Add box').tap();
    await button(page, 'Remove car-1').tap();
    await expect(page.locator('#state')).toHaveText('Unreviewed');
    await button(page, 'Mark empty').tap();
    await expect(page.locator('#state')).toHaveText('Empty');
    await button(page, 'Undo').tap();
    await expect(page.locator('#state')).toHaveText('Unreviewed');
  });
});
