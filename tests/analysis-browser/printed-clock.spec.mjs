import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const PIXEL = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
async function open(page) {
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'sound-yard.webm'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:30000});
  return {panel:page.getByRole('region', {name:'Printed clock', exact:true}), timeline:page.getByRole('region', {name:'Context timeline'})};
}

test('without the text reader the step says how to install it and adds nothing', async ({page}) => {
  const asked = []; page.on('request', r => { if (r.url().endsWith('/clock')) asked.push(r.method()); });
  const {panel, timeline} = await open(page);
  expect(asked).toEqual([]);
  await panel.getByRole('button', {name:'Read the printed clock'}).click();
  await expect(panel.getByRole('alert')).toContainText('The text reader is not installed', {timeout:30000});
  await expect(panel.getByRole('link', {name:'How to install it'})).toBeVisible();
  await expect(timeline.locator('.context-names')).not.toContainText('Printed clock');
});

// The checks run without the optional text reader. This is what the service returns when it is installed.
test('an unclear date is asked about, and printed times appear only after they are confirmed', async ({page}, info) => {
  const errors = [], bodies = []; page.on('pageerror', e => errors.push(e.message));
  const {panel, timeline} = await open(page);
  const sha = await page.evaluate(() => [...document.querySelectorAll('.recognition-provenance code')][0].textContent);
  const readings = Array.from({length:30}, (_, t) => { const s = 10 + t + (t >= 12 ? 125 : 0); return [t, `03/02/2027 08:${String(15 + Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, .9]; });
  await page.route(/\/api\/analysis\/jobs\/[a-f0-9]{32}\/clock$/, route => { bodies.push(route.request().postDataJSON());
    return route.fulfill({json:{state:'completed', record:{schema:'intelligent-dvr.printed-clock.v1', method:'sampled-text-v1', source_sha256:sha, model:{name:'Stand-in for the browser check'}, area:null, places:[[.02, .02, .5, .09]],
      interval_seconds:1, read_until:29, stopped:null, readings, samples:[0, 29].map(t => ({seconds:t, text:readings[t][1], jpeg:PIXEL}))}}}); });
  await panel.getByRole('button', {name:'Read the printed clock'}).click();
  await expect(panel.getByRole('status')).toContainText('Say how this recorder writes dates');
  await expect.poll(() => panel.locator('img').first().evaluate(i => i.naturalWidth)).toBe(1);
  await panel.getByRole('button', {name:/^Day first, then month: starts 2027-02-03/}).click();
  await expect(panel.getByRole('status')).toContainText('The clock shows 2027-02-03 08:15:10 at 0:00.0. It jumps once. 30 readings of 30 fit.');
  await expect(panel.getByRole('status')).not.toContainText('$');
  await expect(timeline.locator('.context-names')).not.toContainText('Printed clock');
  await panel.getByRole('button', {name:'Yes, these times are right'}).click();
  await expect(timeline.locator('.context-names')).toContainText('Printed clock');
  await expect(timeline.getByRole('heading', {name:/^At 0:00\.0/})).toContainText('printed clock 2027-02-03 08:15:10');
  const jump = timeline.locator('.context-summary li', {hasText:'The printed clock jumps once at 0:11'});
  await jump.getByRole('button', {name:/^Show video at 0:11/}).click();
  await expect.poll(() => page.locator('.recognition-stage video').evaluate(v => v.currentTime)).toBeGreaterThan(10.5);
  await timeline.locator('.context-filter select').selectOption('clock');
  await expect(timeline.locator('.context-entries')).toContainText('Printed clock jumps forward 2 minutes 5 seconds, from 2027-02-03 08:15:21 to 2027-02-03 08:17:27');
  const [saved] = await Promise.all([page.waitForEvent('download'), timeline.getByRole('button', {name:'Save timeline file'}).click()]);
  const file = info.outputPath('saved.json'); await saved.saveAs(file);
  const held = JSON.parse(fs.readFileSync(file)).printed_clock; expect([held.order, held.confirmed, held.record.samples]).toEqual(['dmy', true, []]);

  // Looking in another place asks again and is not used until confirmed.
  await panel.getByRole('button', {name:'Show where the clock is'}).click();
  await panel.getByLabel('Height (%)').fill('95'); await panel.getByLabel('Top edge (%)').fill('50');
  await panel.getByRole('button', {name:'Read the clock here'}).click();
  await expect(panel.getByRole('alert')).toContainText('inside the picture');
  await panel.getByLabel('Height (%)').fill('20');
  await expect(page.locator('.recognition-areas')).toBeVisible();
  await panel.getByRole('button', {name:'Read the clock here'}).click();
  await expect(panel.getByRole('status')).toContainText('Say how this recorder writes dates');
  expect(bodies).toEqual([{}, {area:[0, .5, .5, .2]}]);
  await expect(timeline.locator('.context-names')).not.toContainText('Printed clock');

  await page.getByRole('button', {name:/^Open saved results/}).click();
  await page.getByLabel('Open recognition results').setInputFiles(file);
  await expect(page.locator('#recognition-review-status')).toContainText('Saved timeline opened');
  await expect(timeline.locator('.context-names')).toContainText('Printed clock');
  await expect(panel.getByRole('status')).toContainText('Confirmed by you.');
  await page.setViewportSize({width:390, height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
