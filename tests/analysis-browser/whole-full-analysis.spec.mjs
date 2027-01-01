import { test, expect } from '@playwright/test';

// A drawn 31-minute recording (tests/long_recording.py). This checks the software, not accuracy on real footage.
// The drawn figures are blocks, so the pose model finds no body in them: the person rows exist and say so.
// The test service allows one minute for movement, so the budget runs out after the first part and the page has to say what was left out.
test('one Full analysis action gives one timeline with objects, movement, patterns and picture health, and resumes after a cancel', async ({page}) => {
  test.setTimeout(600000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const panel = page.getByRole('group', {name:'Analyze a whole recording in parts'});
  const choices = panel.getByLabel('Long recording');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'long-yard.mp4'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await expect(panel).toContainText('Movement may use up to 1 minute in one run');

  // One action. Cancel by keyboard once the first part has its result.
  await panel.getByRole('button', {name:'Full analysis', exact:true}).click();
  const steps = panel.getByRole('group', {name:'Full analysis'}), step = name => steps.getByRole('listitem').filter({hasText:name});
  await expect(step('Objects, tracks and rules')).toContainText(/Running · [12] of 3 parts have a result/, {timeout:180000});
  await expect(panel.getByRole('button', {name:'Cancel run'})).toHaveCount(0); // One cancel for the whole thing.
  await steps.getByRole('button', {name:'Cancel full analysis'}).press('Enter');
  await expect(panel).toContainText('Cancelled. Finished parts are kept.', {timeout:60000});
  await expect(step('Picture health')).toContainText('not started, because the run was cancelled');
  const saved = panel.getByRole('list', {name:'Saved whole-recording runs'}).getByRole('listitem').filter({hasText:'long-yard.mp4'});
  await expect(saved).toContainText(/[12] of 3 parts have a result · not finished · movement in [012]/);
  const kept = Number((await saved.textContent()).match(/(\d) of 3 parts/)[1]);

  // Continue. Finished parts are not analyzed again, and the rest follows without another click.
  await page.evaluate(() => { window.__gap = 0; let last = performance.now(); const tick = now => { window.__gap = Math.max(window.__gap, now - last); last = now; window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
  await saved.getByRole('button', {name:'Continue full analysis'}).click();
  // Leave Recognition while the run goes on. It finishes while the person is elsewhere, where nothing can be opened,
  // and the last step is taken up when they come back, without another click.
  await page.evaluate(() => { window.location.hash = '#events'; });
  await expect(page).toHaveURL(/#events$/);
  // The workspace is hidden, not gone, so its words are read from the page itself.
  const away = name => page.locator('.full-analysis li', {hasText:name});
  await expect(away('Movement of each person')).toContainText('Done in part', {timeout:420000});
  await expect(away('Picture health')).not.toContainText('Done');
  await page.evaluate(() => { window.location.hash = '#recognition'; });
  await expect(step('Picture health')).toContainText('Done', {timeout:120000});
  const longest = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gap; });
  expect(longest).toBeLessThan(1500);
  await expect(panel.locator('.local-analysis-job')).toContainText(`${kept} kept from before, not analyzed again`);
  await expect(step('Objects, tracks and rules')).toContainText('Done · 3 of 3 parts have a result');
  await expect(step('Movement of each person')).toContainText('Done in part · measured in 1 part, not measured in 2');
  await expect(steps.getByRole('button', {name:'Cancel full analysis'})).toHaveCount(0);

  // One timeline with every kind of row.
  const timeline = page.getByRole('region', {name:'Context timeline'}), names = timeline.locator('.context-names'), summary = timeline.locator('.context-summary');
  await expect(summary).toContainText('The recording was analyzed in 3 parts, joined here into one timeline.', {timeout:30000});
  for (const row of ['People and objects', 'Rule observations', 'Time in areas', 'People near each other', 'Picture health', /Person #\d+ movement/]) await expect(names).toContainText(row);
  await expect(summary).toContainText(/The picture (had|did) /);
  await expect(summary).toContainText(/Person #\d+: movement could not be measured\./); // Blocks, not bodies.
  const movement = page.getByRole('region', {name:'Movement of each person'});
  await expect(movement).toContainText(/Movement was measured in 1 of 3 parts, for \d+ person tracks\./);
  await expect(movement).toContainText(/Not measured because the time allowed for movement ran out: parts 2, 3, with person tracks? #\d+/);
  await expect(movement).toContainText('One run may spend 1 minute measuring movement. The last run used about 1.');
  await expect(movement).toContainText('Nothing is joined across the boundary between two parts.');
  await expect(page.getByRole('region', {name:'Picture health'}).getByRole('button', {name:'Check picture health again'})).toBeVisible();
  await timeline.locator('.context-filter select').selectOption('gaps');
  await expect(timeline.locator('.context-entries')).toContainText(/Person #\d+ movement: not measured \((no clear body|the measurement stopped at its limit)/);
  await expect(timeline.locator('.context-entries')).toContainText('the time allowed for movement ran out');
  if (process.env.DVR_SCREENSHOT) { await panel.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT}); await names.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT.replace('.png', '-timeline.png')}); }

  // A later visit opens all three without doing any of them again.
  await page.reload();
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const moved = []; page.on('request', r => { if (/\/api\/analysis\/whole$/.test(r.url()) && r.method() === 'POST') moved.push(r.url()); });
  await expect(saved).toContainText('3 of 3 parts have a result · movement in 1, left out in 2');
  await expect(saved.getByRole('button', {name:'Measure the movement left out'})).toBeEnabled(); // Offered, never started by itself.
  await saved.getByRole('button', {name:'Open timeline'}).click();
  await expect(names).toContainText(/Person #\d+ movement/, {timeout:60000});
  await expect(names).toContainText('Picture health');
  await expect(page.getByRole('region', {name:'Picture health'}).getByRole('button', {name:'Check picture health again'})).toBeVisible();
  expect(moved).toEqual([]);

  // Leave nothing behind for the other whole-recording check, which starts the same recording from nothing.
  await saved.getByRole('button', {name:'Remove saved parts for long-yard.mp4'}).click();
  await expect(panel).toContainText('Removed the saved parts for long-yard.mp4.');
  expect(errors).toEqual([]);
});
