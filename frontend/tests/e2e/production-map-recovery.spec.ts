import { expect, test } from '@playwright/test';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';

// Run against `vite preview` after build; dev imports intentionally do not reload.
test.skip(process.env.UEC_TEST_PRODUCTION_BUILD !== '1', 'Requires compiled production assets.');

for (const persistent of [false,true]) test(`a ${persistent?'persistent':'one-off'} map-module download failure has bounded recovery`,async({page})=>{
  await installEmptyPublicMap(page,'synthetic-module-recovery');
  const worker = persistent ? null : page.waitForEvent('worker');
  let attempts=0,documents=0;
  page.on('request',request=>{if(request.isNavigationRequest()&&request.frame()===page.mainFrame())documents++;});
  await page.route(url=>/\/assets\/DesignLab-[^/]+\.js$/.test(url.pathname),route=>{
    attempts++;
    return persistent||attempts===1?route.abort('failed'):route.fallback();
  });
  await page.goto('./?lang=en#/map?release_id=synthetic-module-recovery');
  if(persistent){
    await expect(page.getByText('The public map could not be opened.',{exact:true})).toBeVisible({timeout:20000});
    await expect(page.getByRole('button',{name:'Reload to try again',exact:true})).toBeVisible();
  }else{
    await expect(page.getByRole('button',{name:'Search map',exact:true})).toBeVisible({timeout:20000});
    await worker;
    await expect(page.getByText('The public map could not be opened.',{exact:true})).toHaveCount(0);
  }
  // Failed import, explicit HTTP cache refresh (Safari), then one new document.
  expect(documents).toBe(2);expect(attempts).toBe(3);
});
