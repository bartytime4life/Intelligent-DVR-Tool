import { test, expect } from '@playwright/test';

// A drawn 90-second recording (tests/long_recording.py, draw_moved): one block walks right the whole time, the camera
// turns between 0:45 and 0:46, and the picture is dark from 1:10 to 1:16. A software check, not accuracy on real footage.
test('a camera move found by picture health withholds direction for that stretch and warns', async ({page}) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'moved-yard.mp4'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:60000});
  const timeline = page.getByRole('region', {name:'Context timeline'}), summary = timeline.locator('.context-summary');
  const areas = page.getByRole('region', {name:'Areas and patterns'}), health = page.getByRole('region', {name:'Picture health'});
  await expect(summary).toContainText('of a 1:30.0 recording');

  // The person says the camera does not move. Before the check, nothing contradicts that.
  await areas.getByLabel(/This camera does not move or zoom/).check();
  await expect(timeline.locator('.context-names')).toContainText('Direction of travel');
  await expect(timeline.locator('.context-names')).toContainText('Vehicles stopping');
  await expect(timeline.locator('.context-names')).not.toContainText('Picture health');
  await expect(summary).toContainText(/Movement toward screen right/);
  await expect(health).toContainText('It looks at 90 moments, one every 1 second, on this computer.');

  // Starts only on its button, by keyboard. Nothing is requested from anywhere while it runs.
  const requests = []; page.on('request', r => requests.push(r.url()));
  await health.getByRole('button', {name:'Check picture health'}).press('Enter');
  const findings = health.getByRole('list', {name:'Picture health findings'}).getByRole('listitem');
  await expect(findings.filter({hasText:'Picture shifted (camera moved)'})).toHaveCount(1, {timeout:60000});
  expect(requests.filter(u => !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([]);
  await expect(findings.filter({hasText:'Picture shifted (camera moved)'})).toContainText(/0:4[45]\.0 – 0:4[67]\.0/);
  await expect(findings.filter({hasText:'Picture dark'})).toContainText(/1:10\.0 – 1:16\.0/);
  await expect(health).toContainText('“This camera does not move” is ticked, but the picture shifted or changed.');

  // The timeline gains the picture row, says the same in its summary, and stops claiming direction across the move.
  await expect(timeline.locator('.context-names')).toContainText('Picture health');
  await expect(summary).toContainText(/The picture shifted as a whole \(the camera moved\) once from 0:4[45]\.0 to 0:4[67]\.0\./);
  await expect(summary).toContainText(/The picture was dark once from 1:10\.0 to 1:16\.0\./);
  await expect(summary).toContainText('“This camera does not move” is ticked, but the picture shifted or changed. Direction of travel, objects with people and vehicles stopping are not measured there, and areas may no longer fit.');
  await timeline.locator('.context-filter select').selectOption('gaps');
  await expect(timeline.locator('.context-entries').last()).toContainText('Direction of travel: not measured (the picture shifted or changed)');
  await timeline.locator('.context-filter select').selectOption('picture');
  await expect(timeline.locator('.context-entries').last().locator('li')).toHaveCount(2);
  // No movement entry spans the camera move.
  const box = timeline.getByLabel('Search or question');
  await box.fill('moving right'); await box.press('Enter');
  const legs = await timeline.locator('.find-ask .context-entries li span:first-child').allTextContents();
  expect(legs.length).toBeGreaterThanOrEqual(2);
  for (const text of legs) {
    const [a, b] = text.split(' – ').map(t => { const [m, s] = t.split(':'); return Number(m) * 60 + Number(s); });
    expect(b <= 45 || a >= 46, text).toBe(true);
  }
  await box.fill('camera moved'); await box.press('Enter');
  await expect(timeline.locator('.find-ask-reply')).toContainText(/1 picture health entry matches/);

  // A finding opens the video at that moment in one action.
  await findings.filter({hasText:'Picture dark'}).getByRole('button').click();
  await expect(timeline.getByRole('heading', {name:'At 1:10.0'})).toBeVisible();
  // Unticking the statement removes the warning; the shift itself stays listed.
  await areas.getByLabel(/This camera does not move or zoom/).uncheck();
  await expect(health).not.toContainText('is ticked, but the picture shifted');
  await expect(summary).not.toContainText('is ticked');
  await expect(summary).toContainText('The picture shifted as a whole');
  // A threshold changes the result without checking the recording again.
  await health.getByText('How each is decided').click();
  await health.getByLabel(/^Dark/).fill('3');
  await expect(findings.filter({hasText:'Picture dark'})).toHaveCount(0);
  await health.getByRole('button', {name:'Use the standard values'}).click();
  await expect(findings.filter({hasText:'Picture dark'})).toHaveCount(1);
  if (process.env.DVR_SCREENSHOT) { await areas.getByLabel(/This camera does not move or zoom/).check(); await health.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.DVR_SCREENSHOT}); }
  expect(errors).toEqual([]);
});
