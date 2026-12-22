import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {savedPlan as saved} from './facility-test-helpers.mjs';
import {blankFacility, validateFacility} from '../../src/facility.mjs';
import {createLibrary, LIBRARY_KEY} from '../../src/facility-library.mjs';
import {compileZoneRules} from '../../src/facility-zones.mjs';

const fixture = validateFacility({...blankFacility(),name:'Rule preview fixture',
 cameras:[{id:'C1',name:'Loading entrance',x:0,y:0,z:4,bearing:0,tilt:30,hfov:90,vfov:60,range:50,enabled:true,pixelsWide:1920,channel:''}],
 zones:[{id:'walkway',name:'Walkway',type:'object_watch',footprint:[[0,0],[5,0],[5,5],[0,5],[0,0]],enabled:true,expectedClasses:['person','chair'],dwellSeconds:3,
 imageRegion:{cameraId:'C1',rect:[.1,.2,.3,.4],threshold:.7,maxGap:2}}]});

for (const width of [1440,375]) test(`rule preview matches saved export at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.addInitScript(({key,raw})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,raw);},{key:LIBRARY_KEY,raw:JSON.stringify(createLibrary(fixture))});
 await page.goto('/#facility');
 await page.getByRole('button',{name:/^7 Zones & objects/}).click();
 await page.getByRole('button',{name:/^Walkway/}).click();
 const preview=page.getByRole('region',{name:'Rule effect preview'});
 const exportButton=page.getByRole('button',{name:'Export recognition rules',exact:true});
 await expect(preview).toContainText('78 classes selected for review');
 const check=preview.getByLabel('Check an item class');
 await check.selectOption('person');
 await expect(preview).toContainText('person: no rule for this class');
 await check.selectOption('backpack');
 await expect(preview).toContainText('backpack: selected for review');
 await check.selectOption('');
 await expect(preview).toContainText('Unsupported item');
 await page.getByRole('checkbox',{name:'backpack',exact:true}).check();
 await check.selectOption('backpack');
 await expect(preview).toContainText('77 classes selected for review');
 await expect(preview).toContainText('Previewing unsaved changes');
 await expect(preview).toContainText('backpack: no rule for this class');
 await expect(exportButton).toBeDisabled();
 expect((await saved(page)).zones[0].expectedClasses).toEqual(['person','chair']);
 await page.getByRole('button',{name:'Save zone',exact:true}).click();
 await expect(preview).toContainText('Previewing the saved zone');
 const downloaded=page.waitForEvent('download');
 await exportButton.click();
 const download=await downloaded;
 const plan=await saved(page);
 const rules=JSON.parse(readFileSync(await download.path(),'utf8'));
 expect(rules).toEqual(compileZoneRules(plan.zones[0],plan.cameras));
 expect(rules).toHaveLength(77);
 await page.getByLabel('Zone purpose',{exact:true}).selectOption('restricted');
 await expect(preview).toContainText('1 class selected for review');
 await check.selectOption('person');
 await expect(preview).toContainText('person: selected for review');
 await page.getByLabel('Image region width',{exact:true}).fill('0');
 await expect(preview).toContainText('Not ready to export');
 await page.getByRole('button',{name:'Discard zone draft',exact:true}).click();
 await expect(preview).toContainText('77 classes selected for review');
 await page.getByRole('checkbox',{name:'Enable in plan and rule export',exact:true}).uncheck();
 await expect(preview).toContainText('Not ready to export');
 expect(errors).toEqual([]);
});
