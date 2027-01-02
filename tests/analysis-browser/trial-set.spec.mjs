import { test, expect } from '@playwright/test';

// Three drawn recordings, each checked with a few marks, then counted together.
// The marks are pressed by this test, so the counts mean nothing about the detector: this checks the page and its wording.
const read = async download => JSON.parse(Buffer.concat(await (await download.createReadStream()).toArray()).toString());

async function check(page, name, previous) {
  if (!previous) await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:name}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('yard-things');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:60000});
  const trial = page.getByRole('region', {name:'Check this timeline against the video'});
  // A worksheet is kept under the recording's fingerprint, so a new fingerprint means the new result is on the page.
  let sheet;
  await expect.poll(async () => {
    await trial.getByLabel('Of each kind of entry').fill('3');
    await trial.getByRole('button', {name:'Start a check'}).click();
    await expect(trial.getByRole('status')).toContainText(/^0 of \d+ marked/);
    for (const mark of ['Right', 'Right', 'Wrong', 'Unclear']) await trial.getByRole('button', {name:mark, exact:true}).click();
    const [download] = await Promise.all([page.waitForEvent('download'), trial.getByRole('button', {name:'Download worksheet and counts'}).click()]);
    sheet = await read(download);
    await trial.getByRole('button', {name:'Remove worksheet'}).click();
    await trial.getByRole('button', {name:'Yes, remove it'}).click();
    return sheet.recording.sha256;
  }, {timeout:90000}).not.toBe(previous);
  return {name:`trial-worksheet-${sheet.recording.sha256.slice(0, 12)}.json`, mimeType:'application/json', buffer:Buffer.from(JSON.stringify(sheet)), sha:sheet.recording.sha256};
}

test('three checked recordings give one combined report, by kind and by label, with a guide for one setting', async ({page}) => {
  test.setTimeout(240000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  const first = await check(page, 'gate_20270101_120000.mp4', null), second = await check(page, 'yard_20270101_120012.mp4', first.sha), third = await check(page, 'yard-things.mp4', second.sha);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('dvr.trial.')).length)).toBe(0);
  // The last recording's results are still open. The combined report is there all the same, with no reload.
  await page.getByRole('button', {name:/Open saved results/}).first().click();
  const set = page.getByRole('region', {name:'Combine checks of several recordings'});
  const open = set.getByLabel('Open trial worksheets');
  await open.setInputFiles([first]);
  await expect(set.getByRole('alert')).toContainText('Choose 2 to 12 worksheet files together');
  await open.setInputFiles([first, {...second, buffer:first.buffer}]);
  await expect(set.getByRole('alert')).toContainText('same recording');
  await open.setInputFiles([first, second, third]);
  for (const [n, label] of ['day', 'night', 'rain'].entries()) await set.getByLabel(`Label for recording ${n + 1}`).fill(label);

  const rows = set.getByRole('list', {name:'Counts across these recordings'}).getByRole('listitem');
  await expect(rows.first()).toContainText(/from 3 recordings\)/);
  await expect(set).toContainText('12 of ');
  await expect(set).toContainText(/marked, from 3 recordings\./);
  await expect(rows.first().getByRole('table')).toContainText('night');
  await expect(rows.first().getByRole('rowheader')).toHaveText(['day', 'night', 'rain']);
  // Twelve marks are a small sample: counts only, no range, and never the word accuracy.
  const text = await set.textContent();
  expect(text).not.toMatch(/accura|%/i);
  expect(text).toContain('too few to say more than the counts');
  expect(text).toContain('They are not a measure of how well the system works in general, and field acceptance stays on HOLD.');

  // One setting at a time, as a guide.
  await set.getByLabel('Setting').selectOption('stop_seconds');
  await set.getByLabel('Values to compare, in seconds').fill('1, 5000');
  await expect(set.getByRole('alert')).toContainText('from 0 to 3600');
  await set.getByLabel('Values to compare, in seconds').fill('1, 20');
  await expect(set.getByRole('status')).toContainText('A guide, not a result.');
  await expect(set.getByRole('status')).toContainText(/At 1 seconds: /);

  const [download] = await Promise.all([page.waitForEvent('download'), set.getByRole('button', {name:'Download combined report'}).click()]);
  const report = await read(download);
  expect(download.suggestedFilename()).toBe('trial-combined-report.json');
  expect(report.schema).toBe('intelligent-dvr.trial-set-report.v1'); expect(report.qualification).toBe('HOLD');
  expect(report.recordings.map(r => r.label)).toEqual(['day', 'night', 'rain']);
  expect(report.marked).toBe(12);
  expect(report.rows.every(r => r.range_percent === null)).toBe(true);
  expect(JSON.stringify(report)).not.toMatch(/accura|data:image|blob:/i);
  if (process.env.SHOT) { await set.scrollIntoViewIfNeeded(); await set.screenshot({path:process.env.SHOT}); }
  await page.setViewportSize({width:390, height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
