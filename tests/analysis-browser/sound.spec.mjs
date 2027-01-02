import { test, expect } from '@playwright/test';
import fs from 'node:fs';

async function open(page) {
  await page.goto('/#recognition');
  await page.getByRole('button', {name:'Connect local analysis'}).click();
  const choices = page.getByLabel('Recording to analyze');
  await expect(choices).toBeEnabled();
  await choices.selectOption(await choices.locator('option', {hasText:'sound-yard.webm'}).getAttribute('value'));
  await page.getByLabel('Analysis model').selectOption('two-figures');
  await page.getByRole('button', {name:'Analyze recording', exact:true}).click();
  await expect(page.locator('.local-analysis-message')).toContainText('Analysis opened', {timeout:30000});
  return {panel:page.getByRole('region', {name:'Sound', exact:true}), timeline:page.getByRole('region', {name:'Context timeline'})};
}
// The checks run without the optional models. These rows are what the service returns when they are installed.
const withModels = record => ({...record,
  speech:{state:'listened', model:{name:'Stand-in for the browser check'}, found:[{start:8, end:9.9, words:'Your delivery is at the back door.'}]},
  sounds:{state:'listened', model:{name:'Stand-in for the browser check'}, least_score:.4, found:[{start:14, end:17, kind:'alarm', score:.9}]}});

test('listening starts only on request, and time without a signal is not silence', async ({page}) => {
  const errors = [], asked = []; page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (r.url().includes('/sound')) asked.push(r.method()); });
  const {panel, timeline} = await open(page);
  await expect(timeline.locator('.context-names')).not.toContainText('Speech');
  await expect(panel).toContainText('consent'); expect(asked).toEqual([]);
  await panel.getByRole('button', {name:'Listen to this recording'}).click();
  await expect(panel.getByRole('status')).toContainText('1 sudden loud moment', {timeout:30000});
  await expect(panel).toContainText('models are not installed'); await expect(panel.getByRole('link', {name:'How to install them'})).toBeVisible();
  await expect(timeline.locator('.context-names')).toContainText('Sudden loud moments');
  const summary = timeline.locator('.context-summary');
  await expect(summary).toContainText('Speech and sounds were not measured: the speech and sound models are not installed.');
  await expect(summary).not.toContainText('No speech was heard');
  await summary.locator('li', {hasText:'suddenly became much louder'}).getByRole('button', {name:/^Show video at 0:08/}).click();
  await expect.poll(() => page.locator('.recognition-stage video').evaluate(v => v.currentTime)).toBeGreaterThan(7.5);
  await timeline.locator('.context-filter select').selectOption('gaps');
  await expect(timeline.locator('.context-entries').last()).toContainText('the sound track carries no signal there');
  expect(errors).toEqual([]);
});

test('spoken words are searchable, labelled as a guess, and kept by a saved timeline', async ({page}, info) => {
  await page.route(/\/api\/analysis\/jobs\/[a-f0-9]{32}\/sound$/, async route => {
    const reply = await route.fetch(), value = await reply.json();
    await route.fulfill({response:reply, json:value.record ? {...value, record:withModels(value.record)} : value});
  });
  const {panel, timeline} = await open(page);
  await panel.getByRole('button', {name:'Listen to this recording'}).click();
  await expect(panel.getByRole('status')).toContainText('1 stretch of speech, 1 listed sound', {timeout:30000});
  await expect(panel).toContainText('The words are a machine’s guess');
  await expect(timeline.locator('.context-summary')).toContainText('written down by a machine: “Your delivery is at the back door.”');
  const ask = async text => { await timeline.getByLabel('Search or question').fill(text); await timeline.getByRole('button', {name:'Find', exact:true}).click(); };
  await ask('when was delivery said');
  await expect(timeline.locator('.find-ask-reply')).toContainText('1 stretch of speech matches');
  await ask('who said delivery');
  await expect(timeline.locator('.find-ask-reply')).toContainText('A voice is not tied to anyone');
  await ask('was an alarm heard');
  await expect(timeline.locator('.find-ask-reply')).toContainText('Alarm, from 0:14.0 to 0:17.0');
  await page.locator('.context-timeline').screenshot({path:'test-results/sound-timeline.png'});
  await panel.screenshot({path:'test-results/sound-panel.png'});
  const [saved] = await Promise.all([page.waitForEvent('download'), timeline.getByRole('button', {name:'Save timeline file'}).click()]);
  const file = info.outputPath('saved.json'); await saved.saveAs(file);
  expect(JSON.parse(fs.readFileSync(file)).sound.speech.found[0].words).toContain('delivery');
  await panel.getByRole('button', {name:'Remove from timeline'}).click();
  await expect(timeline.locator('.context-names')).not.toContainText('Speech');
  await page.getByRole('button', {name:/^Open saved results/}).click();
  await page.getByLabel('Open recognition results').setInputFiles(file);
  await expect(page.locator('#recognition-review-status')).toContainText('Saved timeline opened');
  await expect(timeline.locator('.context-names')).toContainText('Speech');
  await expect(panel.getByRole('button', {name:/Listen/})).toHaveCount(0);
  await page.setViewportSize({width:390, height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('stopping asks the service to finish and keeps what it returns', async ({page}) => {
  const {panel} = await open(page);
  let stopped = false, record = null;
  await page.route(/\/api\/analysis\/jobs\/[a-f0-9]{32}\/sound(\/cancel)?$/, async route => {
    if (route.request().url().endsWith('/cancel')) { stopped = true; return route.fulfill({json:{state:'completed'}}); }
    if (!record) { const sha = await page.evaluate(async () => [...document.querySelectorAll('.recognition-provenance code')][0].textContent);
      record = {schema:'intelligent-dvr.sound.v1', method:'decoded-audio-v1', source_sha256:sha, track:{codec:'opus', sample_rate:48000, channels:1, tracks:1}, stopped:'stopped', read_until:12, listened:[[0, 12]], no_signal:[],
        speech:{state:'not-installed', model:null, found:[]}, sounds:{state:'not-installed', model:null, found:[]}, loud:{omitted:0, found:[]}}; }
    return route.fulfill({json:stopped ? {state:'completed', record} : {state:'running', frames:12}});
  });
  await panel.getByRole('button', {name:'Listen to this recording'}).click();
  await expect(panel).toContainText('0:12.0 of 0:30.0');
  await panel.getByRole('button', {name:'Stop and keep what was heard'}).click();
  await expect(panel.getByRole('status')).toContainText('Then listening was stopped, so the rest reads not measured.');
});
