import { test, expect } from '@playwright/test';

// A drawn 31-minute recording (tests/long_recording.py). This checks the software, not accuracy on real footage.
test('a 31-minute recording is analyzed in parts, resumed after a cancel and joined into one timeline', async ({page}) => {
  test.setTimeout(240000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const panel = page.getByRole('group', {name:'Analyze a whole recording in parts'});
  const choices = panel.getByLabel('Long recording');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'long-yard.mp4'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await expect(panel).toContainText('Up to 80 parts or 8.00 GiB in one run');

  // Start, let the first part finish, then cancel by keyboard.
  await panel.getByRole('button', {name:'Analyze whole recording'}).click();
  await expect(panel.locator('.local-analysis-job')).toContainText(/part [23] of 3/, {timeout:90000}); // The first part is done.
  await panel.getByRole('button', {name:'Cancel run'}).press('Enter');
  await expect(panel).toContainText('Cancelled. Finished parts are kept.', {timeout:30000});
  // Nothing else may use the analysis slot while a run holds it, and it is free again afterwards.
  await expect(page.getByText('The LAN recorder is running')).toHaveCount(0);
  const saved = panel.getByRole('list', {name:'Saved whole-recording runs'}).getByRole('listitem').filter({hasText:'long-yard.mp4'});
  await expect(saved).toContainText(/[12] of 3 parts have a result · not finished/);
  const kept = Number((await saved.textContent()).match(/(\d) of 3 parts/)[1]);

  // The unfinished run already opens as one timeline. What is missing reads as not measured.
  await saved.getByRole('button', {name:'Open timeline'}).click();
  const timeline = page.getByRole('region', {name:'Context timeline'}), summary = timeline.locator('.context-summary');
  await expect(summary).toContainText(`${kept} of 3 parts of the recording ${kept === 1 ? 'has' : 'have'} a result. The rest is marked not measured.`, {timeout:30000});
  await expect(summary).toContainText(/People and objects were not measured from (12:30\.0|25:00\.0) to 31:00\.0 \(this part has not been analyzed yet\)/);
  await expect(page.locator('.recognition-facts')).toContainText(`PARTIAL · ${kept} of 3 parts analyzed`);
  await timeline.locator('.context-filter select').selectOption('gaps');
  await expect(timeline.locator('.context-entries')).toContainText('People and objects: not measured (this part has not been analyzed yet)');

  // Continue: finished parts are not analyzed again.
  await saved.getByRole('button', {name:'Continue'}).click();
  await expect(panel).toContainText('Finished. All 3 parts have a result.', {timeout:120000});
  await expect(panel.locator('.local-analysis-job')).toContainText(`${kept} kept from before, not analyzed again`);
  await expect(saved).toContainText('3 of 3 parts have a result');
  await expect(saved.getByRole('button', {name:'Continue'})).toHaveCount(0);

  // Open the finished run. The page keeps painting while the timeline is built in the background.
  await page.evaluate(() => { window.__gap = 0; let last = performance.now(); const tick = now => { window.__gap = Math.max(window.__gap, now - last); last = now; window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
  await saved.getByRole('button', {name:'Open timeline'}).click();
  await expect(summary).toContainText('The recording was analyzed in 3 parts, joined here into one timeline.', {timeout:30000});
  await expect(panel).toContainText('Timeline opened with its recording.');
  const longest = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gap; });
  expect(longest).toBeLessThan(1500);
  await expect(summary).toContainText('of a 31:00.0 recording');
  await expect(summary).not.toContainText('not measured from');
  await expect(page.locator('.recognition-facts')).toContainText('All 3 parts analyzed and joined');
  // The ordinary recording report works for a joined run too. It cannot be saved as one review file, so that control is absent.
  const report = page.locator('section', {has:page.getByRole('button', {name:'Download observations CSV'})}).last();
  await expect(report).toBeVisible();
  await expect(page.getByText(/Report unavailable/)).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Save recognition results'})).toHaveCount(0);
  await expect(page.locator('.recognition-facts')).toContainText('2,232 sampled frames');
  // One rule observation for the whole recording: a part does not report again what was met before it began.
  await expect(summary).toContainText(/The rule “person present in whole frame for 1s” was met once at 0:01\.\d\./);
  // The red block walks across the 12:30 boundary between parts and keeps one track number.
  await expect(summary).not.toContainText('Track numbers could not be carried');
  await timeline.locator('.context-filter select').selectOption('objects');

  // The first sample of the second part shows both boxes on the original recording at that moment.
  const sample = page.getByLabel('Analyzed sample');
  await sample.fill('900');
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed against the sample time.', {timeout:20000});
  await expect(page.locator('.recognition-scene .eyebrow')).toContainText('+750.000000s · frame 4500');
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(2);

  // Zoom from the whole recording down to five seconds, by keyboard, and back.
  const zoom = timeline.getByRole('group', {name:'Timeline zoom'});
  await expect(zoom).toContainText('Showing all 31:00.0');
  for (let i = 0; i < 9; i++) await zoom.getByRole('button', {name:'Zoom in'}).press('Enter');
  await expect(zoom).toContainText(/Showing 12:2\d\.\d to 12:3\d\.\d of 31:00\.0/);
  await expect(zoom.getByRole('button', {name:'Zoom in'})).toBeDisabled();
  await timeline.getByLabel('Only the part shown above').check();
  await expect(timeline.locator('.context-entries li')).not.toHaveCount(0);
  const near = await timeline.locator('.context-entries li').count();
  await zoom.getByRole('button', {name:'Later'}).click();
  await zoom.getByRole('button', {name:'Whole recording'}).click();
  await expect(zoom).toContainText('Showing all 31:00.0');
  expect(await timeline.locator('.context-entries li').count()).toBeGreaterThanOrEqual(near);

  // A long recording is listened to in one go. This one has no sound track, which is not silence.
  const sound = page.getByRole('region', {name:'Sound', exact:true});
  await sound.getByRole('button', {name:'Listen to this recording'}).click();
  await expect(sound.getByRole('status')).toContainText('This recording has no sound track.', {timeout:30000});
  await expect(timeline.locator('.context-summary')).toContainText('so nothing could be listened to');

  // The joined timeline exports under its own schema version and names its parts.
  const download = page.waitForEvent('download');
  await timeline.getByRole('button', {name:'Download timeline JSON'}).click();
  const file = JSON.parse(await (await import('node:fs/promises')).readFile(await (await download).path(), 'utf8'));
  expect(file.schema).toBe('intelligent-dvr.context-timeline.v10');
  expect(file.source.kind).toBe('recording-in-parts');
  expect(file.whole.parts.map(p => p.state)).toEqual(['measured', 'measured', 'measured']);
  expect(file.whole.track_links).toBeGreaterThan(0);
  expect(file.whole.breaks).toEqual([]);
  expect(file.time.extent_seconds).toBe(1860);
  if (process.env.DVR_SCREENSHOT) { await zoom.getByRole('button', {name:'Zoom in'}).click(); await zoom.getByRole('button', {name:'Zoom in'}).click(); await page.locator('.recognition-stage').scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT, fullPage:true}); }
  expect(errors).toEqual([]);
});
