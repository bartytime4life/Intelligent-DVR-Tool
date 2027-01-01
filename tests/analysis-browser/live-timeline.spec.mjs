import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

// Chromium's generated camera and the constant-output fixture model. This checks the record
// and its gaps, never accuracy.
async function connect(page){
  await page.getByRole('button',{name:'Connect source',exact:true}).first().click();
  await page.getByRole('button',{name:'Connect webcam',exact:true}).click();
  await page.getByRole('button',{name:'View camera wall',exact:true}).click();
  const rules=page.getByLabel('Live AI rules',{exact:true});
  await expect(page.getByLabel('Live AI settings',{exact:true})).toContainText('Synthetic test model');
  if(await rules.count())await rules.selectOption({label:'Person presence'});
  await page.getByRole('button',{name:'Start AI',exact:true}).click();
}

test('a live camera gets the recording timeline, and a disconnect is a gap in it',async({page})=>{
  test.setTimeout(60000);
  await page.goto('/');
  const timeline=page.getByRole('region',{name:'Live timeline',exact:true});
  await expect(timeline).toHaveCount(0);
  await connect(page);
  await expect(timeline).toContainText('updating every 2 seconds');
  await expect(timeline).toContainText('WHAT THE CAMERA SHOWED');
  await expect(timeline.getByRole('button',{name:/^Show /})).toHaveCount(0);
  await expect(timeline.getByRole('button',{name:'Clear this timeline'})).toBeDisabled();
  await timeline.getByRole('button',{name:'Add an area'}).click();
  await expect(page.locator('.live-areas rect.draft')).toBeVisible();
  await page.waitForTimeout(3000);
  await page.getByRole('button',{name:'Disconnect all',exact:true}).click();
  await expect(timeline).toContainText('AI is not running');
  await page.waitForTimeout(2500);
  // The record outlives the camera and a visit to another page.
  page.once('dialog',dialog=>dialog.accept()); // Leaves the unsent observation behind.
  await page.goto('/#events');await expect(timeline).toHaveCount(0);
  await page.goto('/#monitor');await expect(timeline).toBeVisible();
  await connect(page);
  await expect(timeline.locator('.context-summary')).toContainText('the camera was disconnected');
  await expect(timeline.locator('.context-entries')).toContainText('person #1 in session 2',{timeout:10000});
  await page.waitForTimeout(2500);
  const download=page.waitForEvent('download');
  await timeline.getByRole('button',{name:'Download timeline JSON'}).click();
  const file=await download;expect(file.suggestedFilename()).toMatch(/^dvr-live-\d{14}-context\.json$/);
  const record=JSON.parse(await readFile(await file.path(),'utf8'));
  expect(record.schema).toBe('intelligent-dvr.context-timeline.v7');expect(record.source.kind).toBe('live');
  expect(record.live.gaps.map(g=>g.reason)).toContain('disconnected');expect(record.live.sessions).toHaveLength(2);
  expect(JSON.stringify(record)).not.toMatch(/data:image|blob:/);
  if(process.env.SHOT){await timeline.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SHOT,fullPage:true});}
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(process.env.SHOT)await timeline.screenshot({path:process.env.SHOT.replace('.png','-phone.png')});
  await page.getByRole('button',{name:'Stop AI',exact:true}).click();
  await timeline.getByRole('button',{name:'Clear this timeline'}).click();
  await expect(timeline).toHaveCount(0);
});
