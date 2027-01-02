import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Two drawn recordings of the same yard (tests/yard_things.py). "gate" starts at 12:00:00 and "yard" 12 seconds later,
// as their names say. The car stands from 0:46 on the gate clock, which is 0:34 on the yard clock.
// A software check of the shared clock, not of accuracy on real footage.
async function analyzeAndSave(page, name, not = null) {
  if (!not) await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:name}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('yard-things');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:60000});
  const timeline = page.getByRole('region', {name:'Context timeline'});
  const save = async () => {
    const download = page.waitForEvent('download');
    await timeline.getByRole('button', {name:'Save timeline file'}).click();
    const file = await download;
    return {name:file.suggestedFilename(), mimeType:'application/json', buffer:await readFile(await file.path())};
  };
  // The file is named by the recording's fingerprint, so a new name means the new result is the one on the page.
  let saved;
  await expect.poll(async () => (saved = await save()).name, {timeout:90000}).not.toBe(not);
  expect(JSON.parse(saved.buffer.toString()).recording.name).toBe(name);
  return saved;
}
const carOn = (record, camera) => record.entries.find(e => e.camera === camera && e.kind === 'track' && e.class === 'car');

test('two recordings open on one shared clock, a wrong offset can be corrected, and a search names each camera', async ({page}) => {
  test.setTimeout(240000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  const gate = await analyzeAndSave(page, 'gate_20270101_120000.mp4'), yard = await analyzeAndSave(page, 'yard_20270101_120012.mp4', gate.name);
  // The second recording's results are still open. The period tool is there all the same, with no reload.
  await page.getByRole('button', {name:/Open saved results/}).first().click();
  const period = page.getByRole('region', {name:'Several cameras, one period'});
  const open = period.getByLabel('Open saved timelines for one period');
  // One file is not a period.
  await open.setInputFiles([gate]);
  await expect(period.getByRole('alert')).toContainText('Choose 2 to 4 saved timeline files together');
  await open.setInputFiles([gate, yard]);
  // The offsets are proposed from the start times in the recording names, and wait to be confirmed.
  await expect(period.getByLabel(/^Offset of .* 2 in seconds$/)).toHaveValue('12');
  const second = period.getByLabel('Offset of Yard in seconds');
  await expect(period.locator('.period-confirm')).toContainText('proposed from the time in the file name and have not been confirmed');
  await period.getByLabel('Name of camera 1').fill('Gate'); await period.getByLabel('Name of camera 2').fill('Yard');
  await period.getByRole('button', {name:'Confirm these offsets'}).press('Enter');
  await expect(period.locator('.period-confirm')).toContainText('set or confirmed by a person');
  await expect(period.locator('.period-summary')).toContainText('Yard covers 0:12.0 to 1:22.0 of the period.');
  await expect(period.locator('.period-summary')).toContainText('All 2 cameras cover 0:12.0 to 1:10.0.');

  const save = async () => { const d = page.waitForEvent('download'); await period.getByRole('button', {name:'Download period JSON'}).click(); return JSON.parse(await readFile(await (await d).path(), 'utf8')); };
  const right = await save(), step = right.cameras[0].sample_interval_seconds;
  expect(right.schema).toBe('intelligent-dvr.period.v1'); expect(right.offsets_confirmed).toBe(true);
  // The car is seen by both cameras. On the shared clock it lines up to within one sample.
  expect(Math.abs(carOn(right, 'Gate').start - carOn(right, 'Yard').start)).toBeLessThanOrEqual(step + 1e-9);
  expect(JSON.stringify(right)).not.toMatch(/data:image|blob:/);

  // A wrong offset moves that camera, and everything follows. Correcting it brings it back.
  await second.fill('0');
  await expect(period.locator('.period-summary')).toContainText('Yard covers 0:00.0 to 1:10.0 of the period.');
  const wrong = await save();
  expect(Math.abs(carOn(wrong, 'Gate').start - carOn(wrong, 'Yard').start - 12)).toBeLessThanOrEqual(step + 1e-9);
  await second.fill('soon');
  await expect(period.getByRole('alert')).toContainText('An offset is a number of seconds');
  // Nothing is built, answered or downloaded from the offset that was there before.
  await expect(period.getByRole('alert')).toHaveCount(1);
  await expect(period.getByRole('button', {name:'Download period JSON'})).toHaveCount(0);
  await expect(period.locator('.period-summary')).toHaveCount(0);
  await second.fill('0:12');
  await expect(period.locator('.period-summary')).toContainText('Yard covers 0:12.0 to 1:22.0 of the period.');
  expect(carOn(await save(), 'Yard').start).toBe(carOn(right, 'Yard').start);

  // Chapters for the period name cameras. Each line of detail is about one camera.
  const chapters = period.locator('.period-chapters');
  await expect(chapters).toContainText('Something in view on Gate and Yard');
  await expect(chapters).toContainText(/Gate: .*“car”/);
  // A search gives one answer for each camera, and entries with the camera's name.
  await period.getByLabel('Search or question, with times on the shared clock').fill('how many cars');
  await period.getByRole('button', {name:'Find', exact:true}).press('Enter');
  const answers = period.getByRole('list', {name:'One answer for each camera'}).getByRole('listitem');
  await expect(answers).toHaveCount(2);
  await expect(answers.nth(0)).toContainText(/^Gate: /); await expect(answers.nth(1)).toContainText(/^Yard: /);
  const rows = period.locator('.period-entries li');
  await expect(rows.filter({hasText:'Gate'})).not.toHaveCount(0); await expect(rows.filter({hasText:'Yard'})).not.toHaveCount(0);
  await expect(rows.first()).toContainText('car #');
  await period.getByLabel('Show entries from').selectOption('Yard');
  await expect(rows.filter({hasText:'Gate'})).toHaveCount(0);
  // Nothing on the page says the two cameras showed the same thing.
  for (const part of [chapters, period.locator('.period-answers'), period.locator('.period-entries'), period.locator('.period-summary')])
    await expect(part).not.toContainText(/same person|the same car|also seen on|then on Yard|then on Gate/i);
  await expect(period).toContainText('nothing here says that anyone on one camera is the one on another');
  if (process.env.SHOT) await page.screenshot({path:process.env.SHOT, fullPage:true});
  await page.setViewportSize({width:390, height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
