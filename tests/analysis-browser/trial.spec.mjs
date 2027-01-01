import { test, expect } from '@playwright/test';

// A generated recording. This checks that the worksheet works from start to report; it says nothing about real footage.
test('a check of the timeline can be started, marked, reopened and downloaded', async ({page}) => {
  test.setTimeout(120_000);
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choice = page.getByLabel('Recording to analyze');
  await choice.selectOption(await choice.locator('option', {hasText:'quiet-yard.mp4'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message', {hasText:'Analysis opened'})).toBeVisible({timeout:90_000});

  const trial = page.getByRole('region', {name:'Check this timeline against the video'});
  await trial.getByLabel('Of each kind of entry').fill('2');
  await trial.getByLabel('Quiet stretches').fill('3');
  await trial.getByRole('button', {name:'Start a check'}).click();
  await expect(trial.getByRole('status')).toContainText(/^0 of \d+ marked/);
  const total = Number((await trial.getByRole('status').textContent()).match(/of (\d+) marked/)[1]);
  expect(total).toBeGreaterThanOrEqual(5);
  await expect(trial.getByText(/Quiet stretches \(nothing found\): none of the 3 sampled marked yet\./)).toBeVisible();

  // Marking moves to the next unmarked item and seeks the video there.
  const video = page.locator('video').first(), item = trial.locator('.trial-item');
  await expect(item).toContainText(`Item 1 of ${total}`);
  await trial.getByRole('button', {name:'Right', exact:true}).click();
  await expect(item).toContainText(`Item 2 of ${total}`);
  await trial.getByRole('button', {name:'Wrong', exact:true}).click();
  await trial.getByLabel(/Note/).fill('hard to see');
  await trial.getByRole('button', {name:'Unclear', exact:true}).click();
  await expect(trial.getByRole('status')).toContainText(`3 of ${total} marked`);
  await trial.getByRole('button', {name:'Next'}).click();
  const shown = await item.locator('strong').textContent(), [m, s] = shown.match(/(\d+):(\d+\.\d)/).slice(1).map(Number);
  await expect.poll(() => video.evaluate(v => v.currentTime)).toBeGreaterThan(m * 60 + s - 1.5);
  expect(await video.evaluate(v => v.currentTime)).toBeLessThan(m * 60 + s + 1.5);

  // The wording never claims more than counts for a sample this small.
  const text = await trial.textContent();
  expect(text).not.toMatch(/accura|%/i);
  expect(text).toContain('They are not a measure of how well the system works in general.');

  // The worksheet is kept in this browser only, and comes back after a reload.
  const key = await page.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('dvr.trial.')));
  expect(key).toMatch(/^dvr\.trial\.[a-f0-9]{64}$/);
  const [download] = await Promise.all([page.waitForEvent('download'), trial.getByRole('button', {name:'Download worksheet and counts'}).click()]);
  const saved = JSON.parse(await (await download.createReadStream()).toArray().then(c => Buffer.concat(c).toString()));
  expect(saved.schema).toBe('intelligent-dvr.trial-worksheet.v1');
  expect(saved.report.marked).toBe(3);
  expect(saved.items.filter(i => i.note === 'hard to see').length).toBe(1);
  expect(JSON.stringify(saved)).not.toMatch(/accura|data:image|blob:/i);

  await page.reload();
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  await expect(page.getByRole('region', {name:'Check this timeline against the video'}).getByRole('status')).toContainText(`3 of ${total} marked`, {timeout:60_000});
  const again = page.getByRole('region', {name:'Check this timeline against the video'});
  await again.getByRole('button', {name:'Remove worksheet'}).click();
  await again.getByRole('button', {name:'Yes, remove it'}).click();
  await expect(again.getByRole('button', {name:'Start a check'})).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('dvr.trial.')).length)).toBe(0);
});
