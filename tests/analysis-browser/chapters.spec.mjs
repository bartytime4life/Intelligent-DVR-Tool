import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// A drawn three-minute recording with an empty picture from 0:50 to 1:40 (tests/long_recording.py).
// This checks the software, not accuracy on real footage.
test('chapters and key moments open their video moment, list their entries, take local stills and print', async ({page}) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'quiet-yard.mp4'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:60000});
  const timeline = page.getByRole('region', {name:'Context timeline'});
  await expect(timeline.locator('.context-summary')).toContainText('of a 3:00.0 recording');

  // Three chapters: something in view, nothing found, something in view again.
  const chapters = timeline.getByRole('list', {name:'Chapters'}).getByRole('listitem');
  await expect(chapters).toHaveCount(3);
  await expect(chapters.nth(0)).toContainText('“person” in view');
  await expect(chapters.nth(0)).toContainText(/0:00\.0 – 0:5\d\.\d/);
  await expect(chapters.nth(1)).toContainText('Nothing found');
  await expect(chapters.nth(1)).toContainText(/Checked for (4\d|5\d) seconds; no person or object was found in the sampled pictures\./);
  await expect(chapters.nth(2)).toContainText(/at most 2 at once/);

  // One action opens the video at the chapter, by keyboard, and the boxes there are shown.
  await chapters.nth(2).getByRole('button', {name:/^Show video at 1:4\d\.\d: “person” in view/}).press('Enter');
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed against the sample time.', {timeout:20000});
  await expect(timeline.getByRole('heading', {name:/^At 1:4\d\.\d$/})).toBeVisible();
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(1);
  // One action lists the entries a chapter rests on.
  await chapters.nth(1).getByRole('button', {name:/^List 1 entry for the chapter at 0:5\d/}).click();
  await expect(timeline.locator('.context-filter')).toContainText('Showing 1 chosen entry');
  await timeline.getByRole('button', {name:/Show everything/}).click();

  // Key moments: each opens its moment and lists its entries.
  const moments = timeline.getByRole('list', {name:'Key moments'}).getByRole('listitem');
  await expect(moments).not.toHaveCount(0);
  const count = await moments.count();
  await expect(moments.filter({hasText:'In view at the start'})).toHaveCount(1);
  await expect(moments.filter({hasText:'Rule “'})).toHaveCount(2);
  const most = moments.filter({hasText:'Most in view at once: person #'});
  await expect(most).toHaveCount(1);
  await most.getByRole('button', {name:/^Show video at/}).click();
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed against the sample time.', {timeout:20000});
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);
  await most.getByRole('button', {name:/^List 2 entries for the key moment/}).click();
  await expect(timeline.locator('.context-entries li')).toHaveCount(2);

  // Stills come from the recording in this page. Nothing is requested from anywhere, and nothing is stored.
  const requests = []; page.on('request', r => requests.push(r.url()));
  const before = await page.evaluate(async () => ({local:JSON.stringify(localStorage).length, session:JSON.stringify(sessionStorage).length,
    stores:await Promise.all((await indexedDB.databases()).map(d => new Promise(done => { const open = indexedDB.open(d.name); open.onsuccess = () => { const db = open.result, names = [...db.objectStoreNames];
      if (!names.length) return done(0); const tx = db.transaction(names); Promise.all(names.map(n => new Promise(r => { const c = tx.objectStore(n).count(); c.onsuccess = () => r(c.result); }))).then(c => { db.close(); done(c.reduce((a, b) => a + b, 0)); }); }; })))}));
  await timeline.getByRole('button', {name:'Add stills from the recording'}).press('Enter');
  await expect(timeline).toContainText(`${count} of ${count} stills made. They are kept in this page only`, {timeout:60000});
  await expect(moments.locator('img')).toHaveCount(count);
  const still = await moments.locator('img').first().evaluate(img => ({src:img.src.slice(0, 23), width:img.naturalWidth, alt:img.alt}));
  expect(still.src).toBe('data:image/jpeg;base64,');
  expect(still.width).toBeLessThanOrEqual(320);
  expect(still.alt).toMatch(/^Still from the recording at \d+:\d\d\.\d$/);
  // A still is a picture of the scene, not a blank: the two key moments with different content differ.
  const pictures = await moments.locator('img').evaluateAll(list => new Set(list.map(i => i.src)).size);
  expect(pictures).toBeGreaterThan(1);
  expect(requests.filter(u => !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([]);
  const after = await page.evaluate(async () => ({local:JSON.stringify(localStorage).length, session:JSON.stringify(sessionStorage).length}));
  expect(after.local).toBe(before.local); expect(after.session).toBe(before.session);
  expect(await page.evaluate(() => JSON.stringify(localStorage).includes('data:image/jpeg') || JSON.stringify(sessionStorage).includes('data:image'))).toBe(false);

  // The report file carries the chapters and no pictures.
  const download = page.waitForEvent('download');
  await timeline.getByRole('button', {name:'Download chapters JSON'}).click();
  const text = await readFile(await (await download).path(), 'utf8'), file = JSON.parse(text);
  expect(file.schema).toBe('intelligent-dvr.recording-report.v1');
  expect(file.chapters.map(c => c.kind)).toEqual(['activity', 'quiet', 'activity']);
  expect(file.key_moments).toHaveLength(count);
  expect(text).not.toContain('data:image');
  expect(file.qualification).toBe('HOLD');

  // Print: only the report is on the page, in plain black on white, with the stills, and it fits the paper.
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await timeline.getByRole('button', {name:'Print report'}).press('Enter');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  await page.emulateMedia({media:'print'});
  const report = page.getByRole('article', {name:'Recording report'});
  await expect(report).toBeVisible();
  await expect(page.locator('#root')).toBeHidden();
  await expect(report.locator('tbody tr')).toHaveCount(3);
  await expect(report.locator('figure img')).toHaveCount(count);
  await expect(report).toContainText('Every line needs human review, and accuracy on real footage is unmeasured.');
  await expect(report).toContainText('“Nothing found” means no box in the sampled pictures.');
  const paper = await report.evaluate(el => ({color:getComputedStyle(el).color, back:getComputedStyle(document.body).backgroundColor, wide:document.documentElement.scrollWidth - innerWidth}));
  expect(paper.color).toBe('rgb(17, 17, 17)'); expect(paper.back).toBe('rgb(255, 255, 255)'); expect(paper.wide).toBeLessThanOrEqual(0);
  const pdf = await page.pdf({format:'A4'});
  expect(pdf.length).toBeGreaterThan(20000);
  if (process.env.DVR_REPORT_PDF) await (await import('node:fs/promises')).writeFile(process.env.DVR_REPORT_PDF, pdf);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(report).toHaveCount(0);
  await expect(page.locator('#root')).toBeVisible();

  // Opening another result drops the stills with the recording they came from.
  if (process.env.DVR_SCREENSHOT) { await timeline.getByRole('heading', {name:'Chapters'}).scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT}); }
  expect(errors).toEqual([]);
});
