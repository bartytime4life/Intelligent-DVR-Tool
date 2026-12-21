import {test,expect} from '@playwright/test';

for(const width of [390,1440]) test('visual controls preserve navigation and never activate cameras at '+width+'px',async({page},testInfo)=>{
  await page.setViewportSize({width,height:960});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(()=>{
    window.visualCameraCalls=0;
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{enumerateDevices:async()=>[],
      getUserMedia:()=>{window.visualCameraCalls++;throw Error('Unexpected camera activation');}}});
  });
  await page.goto('/#monitor');
  await expect(page.getByRole('heading',{name:/See the moment/})).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-motion','full');
  const toggle=page.getByRole('button',{name:'Pause decorative motion',exact:true});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.app-shell')).toHaveAttribute('data-motion','quiet');
  expect(await page.locator('.signal-orbit').first().evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
  await toggle.click();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-motion','full');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.app-shell')).toHaveAttribute('data-motion','quiet');
  await expect(toggle).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.getByRole('group',{name:'Choose your next task'}).getByRole('button',{name:/Watch cameras/}).click();
  await expect(page.getByRole('button',{name:'Connect source',exact:true})).toBeFocused();
  expect(await page.evaluate(()=>window.visualCameraCalls)).toBe(0);
  await page.screenshot({path:testInfo.outputPath('visual-monitor-'+width+'.png'),fullPage:true});
});
