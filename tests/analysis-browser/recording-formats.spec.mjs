import { test, expect } from '@playwright/test';

test('an H.265 transport stream is analyzed, then shown through a playable copy with its boxes', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await page.getByText(/in this folder can’t be analyzed yet/).click();
  await expect(page.locator('.local-analysis-unsupported')).toContainText('gate.dav');
  await expect(page.locator('.local-analysis-unsupported')).toContainText('export it as MP4');
  await choices.selectOption(await choices.locator('option', {hasText:'parking-h265.ts'}).getAttribute('value'));
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  const copy = page.getByRole('region', {name:'Playable copy'});
  await expect(copy).toContainText('The analysis is complete and the original is unchanged');
  await expect(page.locator('.recognition-facts')).toContainText('recording completeness unverified');
  await expect(page.locator('video')).toHaveCount(0);
  await page.screenshot({path:'test-results/playable-copy-offer.png'});
  await copy.getByRole('button', {name:'Make a playable copy'}).click();
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(1, {timeout:20000});
  const notice = page.locator('.playback-copy-notice');
  await notice.locator('summary').click();
  await expect(notice).toContainText('from this H.265 recording');
  // Later samples are confirmed against the original's own frame times.
  await page.getByRole('button', {name:'Next sample'}).click();
  await expect(page.locator('.recognition-caption')).toContainText('Displayed frame confirmed');
  await expect(page.locator('.recognition-boxes rect')).toHaveCount(1);
  const [record] = await Promise.all([page.waitForEvent('download'), notice.getByRole('button', {name:'Save copy record'}).click()]);
  expect(record.suggestedFilename()).toBe('parking-h265-playable-copy.json');
  // The report still hands back the untouched original.
  await expect(page.getByRole('link', {name:'Save analyzed recording'})).toHaveAttribute('download', 'parking-h265.ts');
  await page.screenshot({path:'test-results/playable-copy.png', fullPage:true});
  expect(errors).toEqual([]);
});

test('opening another recording cancels an unfinished copy', async ({page}) => {
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  const analyze = async name => {
    await choices.selectOption(await choices.locator('option', {hasText:name}).getAttribute('value'));
    await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  };
  await analyze('parking-h265.ts');
  // An earlier job can still be open. Wait for this one, which would replace it.
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:30000});
  // Hold the copy in its running state.
  await page.route(/\/playback$/, route => route.fulfill({json:{state:'running', frames:3}}));
  const cancels = []; page.on('request', r => { if (r.url().endsWith('/playback/cancel')) cancels.push(r.method()); });
  const copy = page.getByRole('region', {name:'Playable copy'});
  await copy.getByRole('button', {name:'Make a playable copy'}).click();
  await expect(copy.getByRole('button', {name:'Cancel copy'})).toBeVisible();
  expect(cancels).toEqual([]);
  await analyze('synthetic.webm');
  await expect(copy).toHaveCount(0);
  await expect.poll(() => cancels).toEqual(['POST']);
});
