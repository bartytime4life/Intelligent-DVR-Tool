import { test, expect } from '@playwright/test';

test('two people in one recording each get a movement lane with their own gaps', async ({page}) => {
  test.setTimeout(90000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'two-people.webm'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  // An earlier job can still be open. Wait for this one, which would replace it.
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:30000});
  const panel = page.getByRole('region', {name:'Movement of each person'}), timeline = page.getByRole('region', {name:'Context timeline'});
  await panel.getByRole('button', {name:'Measure movement for 2 person tracks'}).click();
  await expect(panel.getByRole('progressbar')).toBeVisible();
  await panel.getByRole('button', {name:'Cancel measurement'}).click();
  await expect(panel.getByRole('alert')).toContainText('The recording and its results are unchanged');
  await panel.getByRole('button', {name:'Measure movement for 2 person tracks'}).click();
  await expect(panel).toContainText('Measured 2 person tracks', {timeout:60000});
  await expect(timeline.locator('.context-names')).toContainText('Person #1 movement');
  await expect(timeline.locator('.context-names')).toContainText('Person #2 movement');
  const raised = timeline.locator('.context-summary li', {hasText:'Person #1: left wrist raised 3 times'});
  await expect(raised).toBeVisible();
  await expect(timeline.locator('.context-summary')).toContainText(/Person #2: movement not measured .*0:2[12]/);
  await expect(timeline.locator('.context-summary')).not.toContainText('Person #2: left wrist');
  // The sentence opens its own moment, and the joints are drawn on that confirmed frame.
  await raised.getByRole('button', {name:/Show video at/}).click();
  await expect(page.locator('.recognition-joints').first()).toBeVisible({timeout:15000});
  await expect(page.locator('.recognition-joints')).toHaveCount(2);
  // Direction and posture changes wait for a declared fixed camera.
  await timeline.getByText('What this can and cannot tell you').click();
  await expect(timeline.locator('.context-limits')).toContainText('not declared fixed');
  await panel.getByRole('checkbox').check();
  await expect(timeline.locator('.context-limits')).not.toContainText('not declared fixed');
  const [saved] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', {name:'Save movement record'}).click()]);
  expect(saved.suggestedFilename()).toMatch(/^dvr-[a-f0-9]{12}-movement\.json$/);
  await page.screenshot({path:'test-results/person-movement.png', fullPage:true});
  await panel.getByRole('button', {name:'Remove from timeline'}).click();
  await expect(timeline.locator('.context-names')).not.toContainText('Person #1 movement');
  expect(errors).toEqual([]);
});

test('opening another recording cancels an unfinished movement measurement', async ({page}) => {
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  const choose = async name => choices.selectOption(await choices.locator('option', {hasText:name}).getAttribute('value'));
  const analyze = page.getByRole('button', {name:'Analyze recording', exact:true});
  await choose('two-people.webm');
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await analyze.click();
  // An earlier job can still be open. Wait for this one, which would replace it.
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:30000});
  await page.route(/\/movement$/, route => route.fulfill({json:{state:'running', frames:3}}));
  const cancels = []; page.on('request', r => { if (r.url().endsWith('/movement/cancel')) cancels.push(r.method()); });
  const panel = page.getByRole('region', {name:'Movement of each person'});
  await panel.getByRole('button', {name:'Measure movement for 2 person tracks'}).click();
  await expect(panel.getByRole('button', {name:'Cancel measurement'})).toBeVisible();
  await choose('synthetic.webm');
  await analyze.click();
  await expect.poll(() => cancels, {timeout:15000}).toEqual(['POST']);
});
