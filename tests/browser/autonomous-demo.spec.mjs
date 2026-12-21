import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

// UI fixtures only. Real workflow execution is covered by test_autonomous_demo.py.
const template=await readFile(new URL('../../scripts/templates/autonomous-demo.html',import.meta.url),'utf8');
const box={box:[.1,.2,.18,.3],track_id:'A',track:1};
const example=name=>({name,frames:2,metrics:{TP:1,FN:1,FP:0,IDSW:0,HOTA:.5,IDF1:.6,MOTA:.5},paths:[{frame:0,truth:[box],predictions:[box]},{frame:2,truth:[box],predictions:[]}]});
const record={goal:'UI test fixture',status:'COMPLETED',started_at:'2026-12-21T19:00:00Z',finished_at:'2026-12-21T19:00:01Z',steps:[{title:'Import labels',status:'DONE',duration_ms:12,exit_code:0}],cases:[example('crossing'),example('temporary-occlusion')],artifacts:[],execution:'UI fixture only',not_executed:['inference'],blocked_control:{status:'BLOCKED',conflicts:1},work_plan:{schema:'intelligent-dvr.autonomous-demo-plan.v1'}};
async function open(page,data=record){
  await page.route('**/autonomous-demo-harness',route=>route.fulfill({contentType:'text/html',body:template.replace('/*RUN_DATA*/',()=>JSON.stringify(data))}));
  await page.goto('/autonomous-demo-harness');
}
for(const width of [390,1280]) test(`guided demo controls and downloads at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await open(page);
  await expect(page.getByRole('heading',{name:'See how a plan becomes a result.'})).toBeVisible();
  await expect(page.locator('#plainResult')).toContainText('1 missed observations');
  await expect(page.locator('#metrics')).not.toBeVisible();
  await page.getByRole('button',{name:'Play example',exact:true}).click();
  await expect(page.locator('#frame')).toHaveValue('1');
  await expect(page.getByRole('button',{name:'Play example',exact:true})).toHaveAttribute('aria-pressed','false');
  await page.getByRole('button',{name:'Play example',exact:true}).click();
  await expect(page.locator('#play')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Restart',exact:true}).click();
  await expect(page.locator('#frame')).toHaveValue('0');
  await page.getByRole('button',{name:'Next example',exact:true}).click();
  await expect(page.locator('#scenario')).toHaveValue('1');
  await expect(page.locator('#scenarioHelp')).toContainText('briefly missing');
  await page.getByText('Technical scores and definitions',{exact:true}).click();
  await expect(page.locator('#metrics')).toBeVisible();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download results (JSON)',exact:true}).click();
  expect((await download).suggestedFilename()).toBe('execution.json');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
test('failed run shows recovery and disables unavailable replay',async({page})=>{
  await open(page,{...record,status:'FAILED',cases:[],blocked_control:null,error:'Import failed',steps:[{title:'Import labels',status:'FAILED',duration_ms:12,exit_code:2}]});
  await expect(page.locator('#status')).toHaveText('Run stopped');
  await expect(page.locator('#guardTitle')).toHaveText('Stopping check not completed');
  await expect(page.getByRole('button',{name:'Play example',exact:true})).toBeDisabled();
  await expect(page.locator('#plainResult')).toContainText('No examples were scored');
  await page.getByText('Inspect each executed step',{exact:true}).click();
  await expect(page.locator('#steps')).toContainText('FAILED');
});
