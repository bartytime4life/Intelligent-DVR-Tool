import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {buildSync} from 'esbuild';
import {fileURLToPath} from 'node:url';

// Bundle the actual components into an intercepted test response. Keep the
// production Vite filesystem allowlist closed to tests and private files.
let harness;
test.beforeAll(async()=>{
  const output=buildSync({entryPoints:[fileURLToPath(new URL('./fixtures/motion-review.jsx',import.meta.url))],
    bundle:true,write:false,outfile:'motion-review.js'}).outputFiles;
  const js=output.find(f=>f.path.endsWith('.js')).text;
  const css=output.find(f=>f.path.endsWith('.css')).text;
  const html=await readFile(new URL('./fixtures/motion-review.html',import.meta.url),'utf8');
  // A callback keeps bundle strings such as $& from becoming replacement tokens.
  harness=html.replace(/<script[^>]*><\/script>/,
    ()=>'<style>'+css+'</style><script>'+js.replaceAll('</script','<\\/script')+'</script>');
});

for (const width of [390,1280]) test('motion ranges, exports and same-source replacement at '+width+'px',async({page},testInfo)=>{
  await page.setViewportSize({width,height:900});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/motion-review-harness',route=>route.fulfill({contentType:'text/html',body:harness}));
  await page.goto('/motion-review-harness');
  await page.locator('.motion-lab summary').click();
  const table=page.getByRole('table',{name:/All joints/});
  await expect(table.locator('tbody tr')).toHaveCount(12);
  await page.getByLabel('Motion sample',{exact:true}).fill('6');
  await page.getByRole('button',{name:'Start here',exact:true}).click();
  await page.getByLabel('Motion sample',{exact:true}).fill('12');
  await page.getByRole('button',{name:'End here',exact:true}).click();
  await expect(page.getByText('Selected 0.500–1.000s',{exact:true})).toBeVisible();
  await expect(table.getByRole('row').filter({hasText:'Left Wrist'})).toContainText('4/7');
  await page.getByRole('button',{name:'Keep reference',exact:true}).click();
  await page.getByRole('button',{name:'Whole clip',exact:true}).click();
  await expect(table.getByRole('columnheader',{name:'Coverage Δ pp',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Right Ankle',exact:true}).click();
  await expect(page.getByLabel('Tracked joint')).toHaveValue('5');
  await expect(page.getByRole('button',{name:'Right',exact:true})).toHaveAttribute('aria-pressed','true');
  for (const format of ['JSON','CSV']) {
    const pending=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export measurement '+format,exact:true}).click();
    const download=await pending;
    const text=await readFile(await download.path(),'utf8');
    if(format==='JSON') {
      const report=JSON.parse(text);
      expect(report.current.range).toEqual([0,23]);expect(report.baseline.range).toEqual([6,12]);
      expect(report.source.sha256).toBe('a'.repeat(64));expect(report.acceptance).toBe('HOLD');
      expect(report.current.rows[4].visible).toBe(21);
    } else expect(text.trimEnd().split('\r\n')).toHaveLength(25);
  }
  await expect(page.getByRole('region',{name:'Body angle table',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Show body measurements',exact:true}).click();
  await expect(page.getByRole('region',{name:'Body angle table',exact:true})).toBeVisible();
  await expect(page.getByRole('table',{name:/Observed angles/}).locator('tbody tr')).toHaveCount(4);
  const bodyDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export body measurement JSON',exact:true}).click();
  const bodyReport=JSON.parse(await readFile(await (await bodyDownload).path(),'utf8'));
  expect(bodyReport.schema).toBe('kinescope.body-measurements.v1');
  expect(bodyReport.current.range).toEqual([0,23]);
  expect(bodyReport.baseline.range).toEqual([6,12]);
  expect(bodyReport.source.sha256).toBe('a'.repeat(64));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.getByRole('button',{name:'Replace with import',exact:true}).click();
  await expect(page.getByRole('region',{name:'Body angle table',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Show body measurements',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Clear reference',exact:true})).toHaveCount(0);
  await expect(page.getByText(/nominal sample times; speed unavailable/)).toBeVisible();
  await expect(table.getByRole('row').filter({hasText:'Right Ankle'})).toContainText('Unknown');
  await page.getByRole('button',{name:'Keep reference',exact:true}).click();
  await page.getByRole('button',{name:'Replace with short measurement',exact:true}).click();
  await expect(page.getByRole('button',{name:'Clear reference',exact:true})).toHaveCount(0);
  await expect(page.getByText('Selected 0.000–0.417s',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/Sample 3, 0.17 seconds/}).click();
  await expect(page.getByLabel('Motion sample',{exact:true})).toHaveValue('2');
  await page.getByRole('button',{name:/Show DVR sample at 0.17s/}).click();
  await expect(page.getByLabel('Selected DVR frame')).toHaveText('2');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(errors).toEqual([]);
  await page.screenshot({path:testInfo.outputPath('motion-review.png'),fullPage:true});
});
