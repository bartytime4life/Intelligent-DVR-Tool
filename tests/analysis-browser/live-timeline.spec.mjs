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
  expect(record.schema).toBe('intelligent-dvr.context-timeline.v10');expect(record.source.kind).toBe('live');
  expect(record.live.gaps.map(g=>g.reason)).toContain('disconnected');expect(record.live.sessions).toHaveLength(2);
  expect(JSON.stringify(record)).not.toMatch(/data:image|blob:/);
  // Picture health comes from the pictures already taken for AI.
  expect(record.channels.map(c=>c.id)).toContain('picture');expect(record.picture_health.moments).toBeGreaterThan(1);
  expect(record.live.recording).toBeNull();expect(record.live.thinned).toEqual([]);
  await expect(timeline).toContainText('for up to 4 hours');
  // Save it, and open the file again: read-only, no recording behind it, gaps and sessions as they were.
  const saving=page.waitForEvent('download');
  await timeline.getByRole('button',{name:'Save timeline file'}).click();
  const kept=await saving;expect(kept.suggestedFilename()).toMatch(/^dvr-live-\d{14}-timeline\.json$/);
  const savedText=await readFile(await kept.path(),'utf8'),savedFile=JSON.parse(savedText);
  expect(savedFile.schema).toBe('intelligent-dvr.saved-live-timeline.v1');expect(savedFile.recording).toBeNull();
  expect(savedText).not.toMatch(/data:image|blob:/);
  const reopened=page.getByRole('region',{name:'Saved live timeline',exact:true});
  await expect(reopened.getByRole('button',{name:'Save timeline file'})).toHaveCount(0);
  await reopened.getByLabel('Open a saved live timeline').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:Buffer.from(savedText)});
  await expect(reopened).toContainText('No recording is behind it');
  await expect(reopened.locator('.context-summary')).toContainText('the camera was disconnected');
  await expect(reopened.locator('.context-entries')).toContainText('person #1 in session 2');
  await expect(reopened).toContainText('Opened from a saved file');
  await expect(reopened.getByRole('button',{name:/^Show /})).toHaveCount(0);
  await expect(reopened.getByRole('button',{name:'Save timeline file'})).toHaveCount(0);
  const again=page.waitForEvent('download');
  await reopened.getByRole('button',{name:'Download timeline JSON'}).click();
  const second=JSON.parse(await readFile(await (await again).path(),'utf8'));
  expect(second.live.sessions).toEqual(savedFile.live.sessions);expect(second.live.gaps.map(g=>g.reason)).toEqual(savedFile.live.gaps.map(g=>g.reason));
  expect(second.live.saved_at).toBe(savedFile.saved_at);
  // A changed file is refused, and the page says so.
  await reopened.getByLabel('Open a saved live timeline').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...savedFile,recording:{}}))});
  await expect(reopened).toContainText('damaged or was changed');
  await reopened.getByLabel('Open a saved live timeline').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:Buffer.from(savedText)});
  // Two timelines are on the page now. Listing a chapter's entries in the saved one goes to its own entries, not the live camera's.
  await expect(reopened.locator('.context-entries')).toContainText('person #1 in session 2');
  expect(await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);return ids.filter((id,i)=>ids.indexOf(id)!==i&&/context-entries/.test(id));})).toEqual([]);
  await timeline.scrollIntoViewIfNeeded();
  await reopened.getByRole('button',{name:/^List \d+ (entry|entries) for the (chapter|key moment) at /}).first().click();
  await expect(reopened.getByRole('button',{name:/Show everything/})).toBeVisible();
  await expect(reopened.locator('.context-entries-title')).toBeInViewport();
  if(process.env.SHOT){await reopened.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SHOT.replace('.png','-saved.png'),fullPage:true});}
  if(process.env.SHOT){await timeline.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SHOT,fullPage:true});}
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(process.env.SHOT)await timeline.screenshot({path:process.env.SHOT.replace('.png','-phone.png')});
  await page.getByRole('button',{name:'Stop AI',exact:true}).click();
  await timeline.getByRole('button',{name:'Clear this timeline'}).click();
  await expect(timeline).toHaveCount(0);
});
