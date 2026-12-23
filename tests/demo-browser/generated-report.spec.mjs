import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve('qa-local/demo-qualification');
const check=JSON.parse(await readFile(resolve(root,'qualification.json'),'utf8'));
if(check.status!=='PASSED') throw new Error('Execute scripts/qualify_demo.py successfully before this browser check.');
const folder=resolve(root,check.run_folder);
const receipt=JSON.parse(await readFile(resolve(folder,'execution.json'),'utf8'));

for(const width of [390,1280]) test(`generated report, keyboard and exact downloads at ${width}px`,async({page})=>{
  const errors=[],network=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/^https?:/.test(request.url())) network.push(request.url());});
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(pathToFileURL(resolve(folder,'Autonomous-DVR-Demo.html')).href);
  await expect(page.getByRole('heading',{name:'See how a plan becomes a result.'})).toBeVisible();
  await expect(page.locator('#scenario option')).toHaveCount(4);
  await expect(page.locator('#guardTitle')).toHaveText('The unfair test was stopped.');
  await expect(page.locator('#play')).toHaveAttribute('aria-pressed','false');
  for(const [index,item] of receipt.cases.entries()){
    await page.locator('#scenario').selectOption(String(index));
    await expect(page.locator('#plainResult')).toContainText(`${item.metrics.TP} matched observations`);
    await expect(page.locator('#plainResult')).toContainText(`${item.frames} scored frames`);
  }
  await page.locator('#frame').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#frame')).toHaveValue('1');
  await page.getByRole('button',{name:'Restart',exact:true}).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#frame')).toHaveValue('0');
  // The work plan download sits inside the report's advanced options.
  await page.getByText('Setup help and advanced options',{exact:true}).click();
  for(const [name,filename,expected] of [
    ['Download results (JSON)','execution.json',receipt],
    ['Download the executed work plan','work-plan.json',receipt.work_plan],
  ]){
    const pending=page.waitForEvent('download');
    await page.getByRole('button',{name,exact:true}).click();
    const download=await pending;
    expect(download.suggestedFilename()).toBe(filename);
    expect(JSON.parse(await readFile(await download.path(),'utf8'))).toEqual(expected);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(network).toEqual([]);
  expect(errors).toEqual([]);
});
