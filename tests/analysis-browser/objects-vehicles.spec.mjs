import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// A drawn 90-second yard (tests/yard_things.py) and a detector with three classes: person, backpack, car.
// A red person walks in with a bag, sets it down at 0:14 and leaves. A blue person stands in front of the bag
// from 0:34 to 0:39. A car drives in, stands from 0:46 to 1:02 and drives off. The red person comes back and
// walks off with the bag at 1:00. A software check of the written rules, not accuracy on real footage.
const never = /stolen|abandon|misplac|theft|thief|suspicious|forgot/i;

test('a bag that arrives and stays, a bag that leaves, and a car that stops each appear on the timeline, in chapters, in search and in the report', async ({page}) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'yard-things.mp4'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('yard-things');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:60000});
  const timeline = page.getByRole('region', {name:'Context timeline'}), summary = timeline.locator('.context-summary'), names = timeline.locator('.context-names');
  const areas = page.getByRole('region', {name:'Areas and patterns'});
  await expect(summary).toContainText('of a 1:30.0 recording');
  await expect(summary).toContainText(/“backpack” tracks?/);
  await expect(summary).toContainText(/One “car” track/);

  // Positions in the picture mean something only when the camera does not move. Until the person says so, nothing is claimed.
  await expect(summary).not.toContainText('came into view beside');
  await areas.getByLabel(/This camera does not move or zoom/).check();
  await expect(names).toContainText('Objects with people');
  await expect(names).toContainText('Vehicles stopping');

  // The three events, each once, in the words of the rules.
  const stays = /Backpack #\d+ came into view beside person #\d+ at 0:1[3-5]\.\d and stayed in view for 1[2-5] seconds with no person beside it\./;
  const leaves = /Backpack #\d+ was last seen beside person #\d+\. Its place was then in view for (2\d|30) seconds without it\./;
  const stops = /Car #\d+ stopped for 1[5-7] seconds, then moved\./;
  for (const line of [stays, leaves, stops]) await expect(summary).toContainText(line);
  const text = await summary.innerText();
  expect(text.match(/came into view beside/g)).toHaveLength(1); // The bag hidden behind the blue person is not a second arrival,
  expect(text.match(/was last seen beside/g)).toHaveLength(1);  // and not a departure with the blue person.
  expect(text.match(/stopped for/g)).toHaveLength(1);

  // Each entry opens its moment on the recording.
  await timeline.locator('.context-filter select').selectOption('patterns');
  const entries = timeline.locator('.context-entries');
  await expect(entries).toContainText(/backpack #\d+ came into view beside person #\d+/);
  await expect(entries).toContainText(/car #\d+ stopped for 1[5-7] seconds, then moved/);
  await entries.getByRole('button', {name:/car #\d+ stopped for/}).first().click();
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed', {timeout:20000});
  await expect(page.locator('.recognition-scene .eyebrow')).toContainText(/\+4[5-6]\.\d+s/);

  // Chapters and key moments carry them.
  const moments = timeline.getByRole('list', {name:'Key moments'});
  await expect(moments).toContainText(/Backpack #\d+ came into view beside person #\d+/);
  await expect(moments).toContainText(/Backpack #\d+ was last seen beside person #\d+/);
  await expect(moments).toContainText(/Car #\d+ stopped for 1[5-7] seconds, then moved/);
  const chapters = timeline.getByRole('list', {name:'Chapters'});
  await expect(chapters).toContainText('a vehicle stopped and moved again once');
  await expect(chapters).toContainText(/1 object gone from its place after being beside a person/);

  // Search and questions find them, and a question about why is declined.
  const box = timeline.getByLabel('Search or question'), reply = timeline.locator('.find-ask-reply');
  const ask = async words => { await box.fill(words); await box.press('Enter'); };
  await ask('vehicles stopping');
  await expect(reply).toContainText(/1 vehicle stop/);
  await expect(reply).toContainText(/car #\d+ stopped for 1[5-7] seconds, then moved/);
  await ask('objects with people');
  await expect(reply).toContainText(/2 object entries/);
  await ask('was the backpack stolen');
  await expect(reply).toContainText('The timeline cannot tell you whether anything was wrong, suspicious or against a rule of yours.');
  await expect(reply).toContainText('It describes what was seen and leaves that judgement to you.');

  // The report file and the printed report carry the same sentences.
  const download = page.waitForEvent('download');
  await timeline.getByRole('button', {name:'Download chapters JSON'}).click();
  const report = await readFile(await (await download).path(), 'utf8'), file = JSON.parse(report);
  expect(file.schema).toBe('intelligent-dvr.recording-report.v1');
  expect(file.key_moments.filter(m => m.kind === 'object')).toHaveLength(3);
  expect(report).not.toMatch(never);
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await timeline.getByRole('button', {name:'Print report'}).press('Enter');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  await page.emulateMedia({media:'print'});
  const printed = page.getByRole('article', {name:'Recording report'});
  await expect(printed).toContainText(/Car #\d+ stopped for 1[5-7] seconds, then moved/);
  await expect(printed).toContainText(/Backpack #\d+ came into view beside person #\d+/);
  await expect(printed).toContainText(/Backpack #\d+ was last seen beside person #\d+/);
  expect(await printed.innerText()).not.toMatch(never);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(printed).toHaveCount(0);

  // Nothing on the page says why, whose, or that anything was taken or left behind. "abandon", "stolen" and "misplaced" appear only
  // where the page says what it does not tell you, if at all.
  const whole = (await page.getByRole('region', {name:'Context timeline'}).innerText()).replace(/was the backpack stolen/gi, '');
  for (const line of whole.split('\n').filter(l => never.test(l))) expect(line).toMatch(/not|never|cannot|does not/i);
  if (process.env.DVR_SCREENSHOT) { await timeline.locator('.context-filter select').selectOption('patterns'); await names.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT}); }
  expect(errors).toEqual([]);
});
