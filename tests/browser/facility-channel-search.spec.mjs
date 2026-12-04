import {test, expect} from '@playwright/test';
import {blankFacility, validateFacility} from '../../src/facility.mjs';
import {createLibrary, LIBRARY_KEY} from '../../src/facility-library.mjs';

const base = {x:0,y:0,z:4,bearing:0,tilt:30,hfov:90,vfov:60,range:50,enabled:true};
const plan = validateFacility({...blankFacility(),cameras:[
  {...base,id:'C1',name:'North yard',channel:'Recorder A / CH 10'},
  {...base,id:'C2',name:'North gate',channel:'Recorder A / CH 10'},
  {...base,id:'C3',name:'Legacy view'},
]});

for (const width of [1440,390]) {
  test(`camera inventory matches recorder labels and retains unique camera IDs at ${width}px`,async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.route('**/*',route => new URL(route.request().url()).hostname==='127.0.0.1' ? route.continue() : route.abort());
    await page.addInitScript(({key,raw}) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key,raw);
    },{key:LIBRARY_KEY,raw:JSON.stringify(createLibrary(plan))});
    await page.goto('/#facility');
    await page.getByRole('combobox',{name:'Jump to facility task'}).selectOption({label:'4. Cameras'});
    const search=page.getByRole('textbox',{name:'Find a camera'});
    await search.fill('  CH 10  ');
    const inventory=page.locator('.facility-inventory');
    await expect(inventory.getByRole('button',{name:/North yard C1.*Recorder A/})).toBeVisible();
    await expect(inventory.getByRole('button',{name:/North gate C2.*Recorder A/})).toBeVisible();
    await expect(inventory.getByRole('button',{name:/Legacy view/})).toHaveCount(0);
    await search.fill('c3');
    await expect(inventory.getByRole('button',{name:/Legacy view C3/})).toBeVisible();
    await search.fill('legacy');
    await expect(inventory.getByRole('button',{name:/Legacy view C3/})).toBeVisible();
    await search.fill('unavailable label');
    await expect(inventory.getByText('No cameras match.')).toBeVisible();
  });
}
