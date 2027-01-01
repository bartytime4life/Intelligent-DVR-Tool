import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// The drawn three-minute recording from tests/long_recording.py: a red block walks left twice, and the
// picture is empty from 0:50 to 1:40. This checks the software, not accuracy on real footage.
test('find and ask answers from the entries, and a saved timeline reopens only with its own recording', async ({page}) => {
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
  const timeline = page.getByRole('region', {name:'Context timeline'}), areas = page.getByRole('region', {name:'Areas and patterns'});
  await expect(timeline.locator('.context-summary')).toContainText('of a 3:00.0 recording');

  // An area over the left third of the picture. The red block walks into it near the end.
  await areas.getByRole('button', {name:'Add an area'}).click();
  await areas.getByLabel('Area name').fill('Left side');
  await areas.getByLabel('Left edge (%)').fill('0'); await areas.getByLabel('Width (%)').fill('30');
  await areas.getByLabel('Top edge (%)').fill('0'); await areas.getByLabel('Height (%)').fill('100');
  await areas.getByRole('button', {name:'Add area', exact:true}).click();

  const box = timeline.getByLabel('Search or question'), reply = timeline.locator('.find-ask-reply');
  const ask = async text => { await box.fill(text); await box.press('Enter'); };
  const rests = timeline.locator('.find-ask .context-entries li');

  // A search from the brief, by keyboard. The answer lists its entry, and the entry opens the video there.
  await ask('entries into Left side after 2:00');
  await expect(reply).toContainText('Answer');
  await expect(reply).toContainText(/^Answer1 entry matches \(entries into an area, at Left side, starting at or after 2:00\.0\)\. The first is person #\d+ entered Left side, at 2:4\d\.\d\./);
  await expect(reply).toContainText('Read as: entries into an area, at Left side, starting at or after 2:00.0.');
  await expect(rests).toHaveCount(1);
  await rests.getByRole('button').press('Enter');
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed against the sample time.', {timeout:20000});
  await expect(timeline.getByRole('heading', {name:/^At 2:4\d\.\d$/})).toBeVisible();

  await ask('stays longer than 30 seconds');
  await expect(reply).toContainText(/^Answer\d+ stays match \(stays \(in view or in an area\), lasting longer than 30 seconds\)/);
  await expect(rests).not.toHaveCount(0);
  await ask('how many people?');
  await expect(reply).toContainText(/^Answer6 tracks match .*A track is one box followed over time, not a count of different people\./);
  await expect(rests).toHaveCount(6);
  // One moment: the empty stretch reads as nothing found, which is different from not measured.
  await ask('what happened at 1:10');
  await expect(reply).toContainText('At 1:10.0: nothing was found.');
  await expect(reply).toContainText('Not measured at that moment: mouth movement');
  await expect(rests).not.toHaveCount(0);
  // Direction needs the fixed-camera statement. Without it the answer is "not measured", never "none".
  await ask('moved left');
  await expect(reply).toContainText('Not measured');
  await expect(reply).toContainText('Direction of travel was not measured (the camera was not declared fixed).');
  await expect(rests).not.toHaveCount(0);
  // Outside what was measured, and unreadable text: refused, with nothing listed.
  await ask('why did they leave?');
  await expect(reply).toContainText('Outside what was measured');
  await expect(reply).toContainText('The timeline cannot tell you why anyone did something.');
  await expect(rests).toHaveCount(0);
  await ask('who is person #1');
  await expect(reply).toContainText('A track number is not an identity');
  await ask('purple elephants');
  await expect(reply).toContainText('Not understood');
  await expect(reply).toContainText('This could not be read: “purple elephants”. Nothing was guessed. This timeline has “person”, and the areas Left side.');

  // The filter form gives the same kind of answer.
  await timeline.getByText('Search with filters instead').click();
  const filters = timeline.locator('.find-ask-filters');
  await filters.getByLabel('Kind of entry').selectOption('rule');
  await filters.getByLabel('From', {exact:true}).fill('1:00');
  await filters.getByRole('button', {name:'Search'}).click();
  await expect(reply).toContainText(/^Answer1 rule observation matches \(rule observations, starting at or after 1:00\.0\)/);
  await filters.getByLabel('From', {exact:true}).fill('soon');
  await filters.getByRole('button', {name:'Search'}).click();
  await expect(timeline.locator('.find-ask-fault')).toContainText('From must be a time such as 2:05');
  await expect(reply).toHaveCount(0);

  // Save the timeline file. It holds results and areas, no video and no pictures.
  const download = page.waitForEvent('download');
  await timeline.getByRole('button', {name:'Save timeline file'}).click();
  const saved = await (await download).path(), text = await readFile(saved, 'utf8'), file = JSON.parse(text);
  expect(file.schema).toBe('intelligent-dvr.saved-timeline.v1');
  expect(file.recording.name).toBe('quiet-yard.mp4');
  expect(file.patterns.areas).toEqual([{name:'Left side', rect:[0, 0, .3, 1]}]);
  expect(text).not.toMatch(/data:image|blob:/);
  await expect(page.locator('.recognition-status, [role=status]').filter({hasText:'Timeline file saved as'}).first()).toBeVisible();

  // Change a threshold after saving, then open the saved file in the same page: the form shows the saved value again,
  // the one the timeline is made with, not the one typed since.
  const settings = page.getByRole('region', {name:'Areas and patterns'});
  await settings.getByText('How each pattern is decided').click();
  const nearTime = settings.getByLabel(/^Time near/);
  await expect(nearTime).toHaveValue('2');
  await nearTime.fill('7');
  await expect(nearTime).toHaveValue('7');
  await page.getByLabel('Open recognition results').setInputFiles({name:'saved-timeline.json', mimeType:'application/json', buffer:Buffer.from(text)});
  await expect(page.getByText('Saved timeline opened.')).toBeVisible({timeout:20000});
  await expect(page.getByRole('region', {name:'Areas and patterns'}).getByLabel(/^Time near/)).toHaveValue('2');

  // Open it again in a fresh page. Nothing is shown from the video until the right recording is matched.
  await page.reload();
  await page.getByLabel('Open recognition results').setInputFiles({name:'saved-timeline.json', mimeType:'application/json', buffer:Buffer.from(text)});
  await expect(page.getByText('Saved timeline opened. Choose its original recording (quiet-yard.mp4)')).toBeVisible({timeout:20000});
  await expect(page.getByRole('region', {name:'Areas and patterns'})).toContainText('Left side');
  await expect(timeline.locator('.context-summary')).toContainText(/Left side was entered/);
  // A different recording is refused, and the timeline stays unmatched.
  await page.getByLabel('Match original recording').setInputFiles('qa-local/analysis-browser/recordings/two-people.webm');
  await expect(page.getByRole('alert').filter({hasText:/does not match|different recording|fingerprint/i}).first()).toBeVisible({timeout:20000});
  await expect(page.locator('video')).toHaveCount(0);
  await expect(timeline).toContainText('Match the original recording');
  // Its own recording is accepted, and questions open the video again.
  await page.getByLabel('Match original recording').setInputFiles('qa-local/analysis-browser/recordings/quiet-yard.mp4');
  await expect(page.getByText('Recording fingerprint matched.')).toBeVisible({timeout:20000});
  await ask('entries into Left side after 2:00');
  await expect(rests).toHaveCount(1);
  await rests.getByRole('button').click();
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed against the sample time.', {timeout:20000});
  await expect(page.locator('.recognition-boxes rect')).not.toHaveCount(0);
  if (process.env.DVR_SCREENSHOT) { await ask('how long was anyone in Left side'); await timeline.getByRole('heading', {name:'Find and ask'}).scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT}); }
  expect(errors).toEqual([]);
});
