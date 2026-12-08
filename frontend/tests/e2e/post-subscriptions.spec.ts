import { expect, test } from '@playwright/test';
const id='550e8400-e29b-41d4-a716-446655440099';
for(const width of [390,1280]) for(const optOut of [false,true]) test(`post following is explicit and preserves opt-out at ${width}px (${optOut})`,async({page})=>{
  await page.setViewportSize({width,height:900});let submitted:Record<string,unknown>|undefined;
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(!path.startsWith('/api/'))return route.fallback();
    if(path==='/api/community/capabilities')return route.fulfill({json:{enabled:true,email_updates_enabled:true,thread_updates_enabled:true,replies_enabled:true,types:['facility','general','evidence','correction','duplicate','privacy_removal']}});
    if(path==='/api/community/submissions'){submitted=route.request().postDataJSON();return route.fulfill({status:201,json:{submission_id:id,receipt_secret:'synthetic-secret',status:'received',...(submitted?.thread_updates?{thread_updates_pending:true}:{})}});}
    return route.fulfill({status:404,json:{}});
  });
  await page.goto('./?lang=en#/contribute?type=general');
  const follow=page.getByRole('checkbox',{name:'Subscribe to public replies to this post',exact:true});
  await expect(follow).toHaveCount(0);
  await page.locator('input[name=contact_email]').fill('synthetic@example.test');
  await expect(follow).toBeChecked();
  if(optOut)await follow.uncheck();
  await page.locator('input[name=contact_email]').fill('');await expect(follow).toHaveCount(0);
  await page.locator('input[name=contact_email]').fill('synthetic@example.test');
  if(optOut)await expect(follow).not.toBeChecked();else await expect(follow).toBeChecked();
  await page.locator('input[name=title]').fill('Synthetic subscription discussion');
  await page.locator('textarea[name=description]').fill('Synthetic public discussion.');
  await page.getByRole('checkbox',{name:/permission to share/}).check();
  await page.getByRole('button',{name:'Send for review',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Contribution received',exact:true})).toBeVisible();
  expect(submitted).toMatchObject({contact_email:'synthetic@example.test',email_updates:true,email_consent_version:'until-opt-out-v1'});
  if(optOut)expect(submitted).not.toHaveProperty('thread_updates');else expect(submitted).toMatchObject({thread_updates:true,email_locale:'en'});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
for(const action of ['confirm','unsubscribe'] as const) test(`opening ${action} links alone never changes preferences`,async({page})=>{
  let requests=0;
  await page.route('**/api/community/subscriptions/**',route=>{requests++;expect(route.request().method()).toBe('POST');expect(route.request().postDataJSON()).toEqual({subscription_id:id,token:'a'.repeat(64)});return route.fulfill({json:action==='confirm'?{confirmed:true}:{unsubscribed:true}});});
  await page.goto(`./?lang=en#/email-preferences?subscription_id=${id}&action=${action}&token=${'a'.repeat(64)}`);
  const button=page.getByRole('button',{name:action==='confirm'?'Confirm post updates':'Stop post updates',exact:true});
  await expect(button).toBeVisible();expect(requests).toBe(0);
  await button.click();await expect(page.getByRole('status')).toContainText(action==='confirm'?'Post updates are now enabled':'Updates to this post have been stopped');
  expect(requests).toBe(1);expect(page.url()).not.toContain('token=');
});
test('expired confirmation links explain expiry without offering repeated confirmation',async({page})=>{
  await page.route('**/api/community/subscriptions/confirm',route=>route.fulfill({status:404,json:{}}));
  await page.goto(`./?lang=en#/email-preferences?subscription_id=${id}&action=confirm&token=${'a'.repeat(64)}`);
  await page.getByRole('button',{name:'Confirm post updates',exact:true}).click();
  await expect(page.getByRole('alert')).toHaveText('This post updates link is invalid or expired.');
  await expect(page.getByRole('button',{name:'Confirm post updates',exact:true})).toHaveCount(0);
});
