import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('a drawn person crossing an added area is listed with an entry, an exit and a direction', async ({page}) => {
  test.setTimeout(60000);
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
  const panel = page.getByRole('region', {name:'Areas and patterns'}), timeline = page.getByRole('region', {name:'Context timeline'});
  const summary = timeline.locator('.context-summary');
  await expect(panel).toContainText('No area is set'); // The fixture rule covers the whole picture.
  await expect(timeline.locator('.context-names')).toContainText('People near each other');

  // By keyboard: a mistake is explained, then the outline follows the numbers.
  await panel.getByRole('button', {name:'Add an area'}).press('Enter');
  await expect(panel.getByLabel('Area name')).toBeFocused();
  await panel.getByLabel('Left edge (%)').fill('90');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('alert')).toContainText(/Name the area/);
  await panel.getByLabel('Area name').fill('Walkway');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('alert')).toContainText('inside the picture');
  await panel.getByLabel('Left edge (%)').fill('50'); await panel.getByLabel('Width (%)').fill('15');
  await panel.getByLabel('Top edge (%)').fill('0'); await panel.getByLabel('Height (%)').fill('100');
  await expect(page.locator('.recognition-areas .draft')).toHaveAttribute('x', '500');
  await panel.getByRole('button', {name:'Add area', exact:true}).click();
  await expect(panel.getByRole('button', {name:'Add an area'})).toBeFocused();
  await expect(page.locator('.recognition-areas .draft')).toHaveCount(0);
  await expect(page.locator('.recognition-areas rect')).toHaveCount(1);

  await expect(summary).toContainText(/Walkway: 1 track, 1 visit\./);
  await expect(summary).toContainText(/Walkway was entered once at 0:(19|20)\.\d, by person #2\./);
  await expect(summary).toContainText(/Walkway was left once at 0:2[12]\.\d, by person #2\./);
  await expect(summary).not.toContainText('Movement toward screen left');
  await panel.getByRole('checkbox').check();
  await expect(summary).toContainText(/Movement toward screen left once from 0:18\.0 to 0:\d\d\.\d, by person #2\./);

  // The sentence opens its own moment, and a threshold recalculates at once.
  await summary.locator('li', {hasText:'Walkway was entered once'}).getByRole('button', {name:/Show video at/}).click();
  await expect(page.locator('.recognition-boxes rect').first()).toBeVisible({timeout:15000});
  await page.screenshot({path:'test-results/patterns.png', fullPage:true});
  await panel.getByText('How each pattern is decided').click();
  await panel.getByLabel(/^Settle time/).fill('10');
  await expect(summary).toContainText('Walkway: no track stayed inside for 10 seconds');
  await panel.getByLabel(/^Settle time/).fill('99');
  await expect(panel.getByRole('alert')).toContainText('from 0 to 10');
  await panel.getByRole('button', {name:'Use the standard values'}).click();
  await expect(summary).toContainText(/Walkway: 1 track, 1 visit\./);

  const [saved] = await Promise.all([page.waitForEvent('download'), timeline.getByRole('button', {name:'Download timeline JSON'}).click()]);
  const value = JSON.parse(await readFile(await saved.path(), 'utf8'));
  expect(value.patterns).toMatchObject({fixed_camera_declared:true, areas:[{name:'Walkway', from:'reviewer'}], settings:{settle_seconds:.5}});
  await page.setViewportSize({width:390, height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await panel.screenshot({path:'test-results/patterns-phone.png'});
  await panel.getByRole('button', {name:'Remove area Walkway'}).click();
  await expect(panel).toContainText('No area is set');
  expect(errors).toEqual([]);
});

test('areas and the fixed-camera statement changed during a measurement are kept', async ({page}) => {
  test.setTimeout(60000);
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'two-people.webm'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:30000});
  // Hold the service's answers until the reviewer has made the changes.
  let release; const held = new Promise(resolve => { release = resolve; });
  await page.route(/\/movement$/, async route => { await held; await route.continue(); });
  const movement = page.getByRole('region', {name:'Movement of each person'}), panel = page.getByRole('region', {name:'Areas and patterns'});
  await movement.getByRole('button', {name:/^Measure movement for/}).click();
  await expect(movement.getByRole('button', {name:'Cancel measurement'})).toBeVisible();
  await panel.getByRole('button', {name:'Add an area'}).click();
  await panel.getByLabel('Area name').fill('Walkway');
  await panel.getByRole('button', {name:'Add area', exact:true}).click();
  await panel.getByRole('checkbox').check();
  release();
  await expect(movement).toContainText('Measured 2 person tracks', {timeout:45000});
  await expect(panel).toContainText('Walkway');
  await expect(panel.getByRole('checkbox')).toBeChecked();
  await expect(movement.getByRole('checkbox')).toBeChecked();
});
