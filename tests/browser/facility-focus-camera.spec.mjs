import {test, expect} from '@playwright/test';
import {savedPlan as saved, openExample} from './facility-test-helpers.mjs';

for (const width of [1440,390]) {
  test(`focused map can save and discard camera drafts at ${width}px`,async ({page}) => {
    await page.setViewportSize({width,height:950});
    await page.route('**/*',route => new URL(route.request().url()).hostname==='127.0.0.1' ? route.continue() : route.abort());
    await page.goto('/#facility');
    await openExample(page);
    await page.getByRole('button',{name:/^4 Cameras/}).click();
    const before=await saved(page), original=before.cameras[0];
    const bearing=page.getByRole('spinbutton',{name:'Direction from north'});
    const focus=page.getByRole('button',{name:'Focus facility map'});
    const controls=page.getByRole('group',{name:'Unsaved camera placement'});
    await focus.click();
    await expect(controls).toHaveCount(0);
    await page.getByRole('button',{name:'Show facility panels'}).click();
    const first=(original.bearing+10)%360;
    await bearing.fill(String(first));
    await focus.click();
    await expect(controls).toContainText(original.name);
    await expect(controls).toContainText('Unsaved placement');
    await expect.poll(()=>saved(page)).toEqual(before);
    await controls.getByRole('button',{name:'Save camera on map'}).click();
    await expect(controls).toHaveCount(0);
    await expect.poll(async()=>(await saved(page)).cameras[0].bearing).toBe(first);
    await page.getByRole('button',{name:'Show facility panels'}).click();
    await bearing.fill(String((first+10)%360));
    await focus.click();
    await controls.getByRole('button',{name:'Discard preview'}).click();
    await expect(controls).toHaveCount(0);
    await expect.poll(async()=>(await saved(page)).cameras[0].bearing).toBe(first);
    await page.getByRole('button',{name:'Show facility panels'}).click();
    await page.getByRole('button',{name:'Undo edit'}).click();
    await expect.poll(()=>saved(page)).toEqual(before);
    await bearing.fill('370');
    await focus.click();
    await expect(controls.getByRole('alert')).toBeVisible();
    await expect(controls.getByRole('button',{name:'Save camera on map'})).toBeDisabled();
    await controls.getByRole('button',{name:'Discard preview'}).click();
    await expect.poll(()=>saved(page)).toEqual(before);
  });
}
