import {expect,test} from '@playwright/test';
import { resolve } from 'node:path';
import { openSubmission } from './communityReviewActions';
const id='550e8400-e29b-41d4-a716-446655440099';
for(const width of [1440,390])test(`general posts compose inline, retain optional details and reopen validation errors at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});
 let submitted:Record<string,unknown>|null=null;
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(!path.startsWith('/api/'))return route.fallback();
  if(path==='/api/community/capabilities')return route.fulfill({json:{enabled:true,email_updates_enabled:true,replies_enabled:true,types:['facility','general','evidence','correction','duplicate','privacy_removal']}});
  if(path==='/api/community/submissions'){submitted=route.request().postDataJSON();return route.fulfill({status:201,json:{submission_id:id,receipt_secret:'synthetic-tracking-secret',status:'received'}});}
  return route.fulfill({status:404,json:{}});
 });
 await page.goto('#/contribute?type=general');
 await expect(page.getByRole('heading',{name:'General post',exact:true})).toBeVisible();
 await expect(page.locator('input[name=label],select[name=claimed_activity],input[name=observed_on]')).toHaveCount(0);
 await expect(page.getByLabel('Facility',{exact:true})).toHaveCount(0);
 const editor=page.locator('.post-composer-surface');
 await editor.locator('input[name=title]').fill('An idea for the project');
 await editor.locator('textarea[name=description]').fill('Could we add more regional research guides? I would be glad to compare the public source lists for a first draft.');
 await expect(editor).toContainText('Anonymous');
 await expect(page.getByRole('region',{name:'Draft preview',exact:true})).toHaveCount(0);

 const details=page.locator('.intake .optional-details');
 const summary=details.getByText('Additional details (optional)',{exact:true});
 const email=page.getByLabel('Email for follow-up (Optional)',{exact:true});
 const link=details.locator('input[name=source_url]');
 await expect(email).toBeVisible();
 await expect(email).not.toHaveAttribute('required');
 await expect(email).toHaveAccessibleDescription('Get status updates about this submission and private messages from moderators. Your email stays private and is kept until you unsubscribe. Use the link in any email to stop these updates.');
 await expect(link).toBeHidden();
 await expect(page.getByRole('combobox',{name:'Country',exact:true})).toBeHidden();
 await summary.click();
 await page.getByLabel('Public username',{exact:true}).fill('Synthetic Reader');
 await expect(editor).toContainText('Synthetic Reader');
 await link.fill('incomplete-link');
 await page.getByRole('combobox',{name:'Country',exact:true}).selectOption('FR');
 await email.fill('synthetic@example.test');
 await summary.click();
 if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve('../target/community-form-rework/general-' + width + '.png'),fullPage:true});
 await page.getByRole('checkbox',{name:/permission to share/}).check();
 await page.getByRole('button',{name:'Send for review',exact:true}).click();
 await expect(details).toHaveAttribute('open','');
 await expect(link).toBeFocused();
 expect(submitted).toBeNull();
 await link.fill('https://example.test/context');
 await expect(email).toHaveValue('synthetic@example.test');
 await summary.click();
 await email.fill('invalid-email');
 await page.getByRole('button',{name:'Send for review',exact:true}).click();
 await expect(details).not.toHaveAttribute('open','');
 await expect(email).toBeFocused();
 expect(submitted).toBeNull();
 await email.fill('synthetic@example.test');
 await page.getByRole('button',{name:'Send for review',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Contribution received',exact:true})).toBeVisible();
 expect(submitted).toMatchObject({kind:'general',title:'An idea for the project',source_url:'https://example.test/context',country_code:'FR',contact_email:'synthetic@example.test',email_updates:true,publication_consent:true});

});
test('public General threads show ordinary links and a General label without evidence disclosures',async({page})=>{
 const post={contribution_id:id,kind:'general',parent_contribution_id:null,public_username:'Synthetic Reader',reply_count:0,replies_closed:false,version:1,title:'A synthetic community idea',body:'Could we improve the regional guides?',source_urls:['https://example.test/context'],observed_on:null,review_outcome:'not_applicable',review_summary:'Reviewed the proposed name, message and links for privacy and abuse.',reviewer_role:'project_reviewer',reviewed_at:'2026-12-01T12:00:00Z',published_at:'2026-12-01T12:00:00Z',facility_id:null,facility_name:null,country_code:'FR',locality:null,release_id:null,origin:'community-submitted',publication_status:'moderator-approved',factual_review_status:'not-applicable',dataset_approval:'separate'};
 await page.route('**/api/**',route=>{const path=new URL(route.request().url()).pathname;if(!path.startsWith('/api/'))return route.fallback();
  if(path==='/api/community/capabilities')return route.fulfill({json:{enabled:true,replies_enabled:true,types:['facility','general','evidence','correction','duplicate','privacy_removal']}});
  if(path===`/api/community/contributions/${id}`)return route.fulfill({json:post});
  if(path.endsWith('/replies'))return route.fulfill({json:{contributions:[],next_cursor:null}});return route.fulfill({status:404,json:{}});
 });
 await page.goto(`#/community/contributions/${id}`);await expect(page.getByRole('heading',{name:post.title,level:1})).toBeVisible();
 await expect(page.locator('.thread-category')).toContainText('General post');await expect(page.locator('.thread-category')).toContainText('France');
 await expect(page.getByRole('link',{name:'https://example.test/context',exact:true})).toHaveAttribute('href','https://example.test/context');
 await expect(page.getByRole('heading',{name:/Sources and review|Moderation details/})).toHaveCount(0);
});
test('email opt-out requires a deliberate action and sends its credential only in the POST body',async({page})=>{
 const token='a'.repeat(64),requests:unknown[]=[];
 await page.route('**/api/community/email/unsubscribe',route=>{requests.push(route.request().postDataJSON());expect(route.request().method()).toBe('POST');expect(new URL(route.request().url()).search).toBe('');return route.fulfill({json:{unsubscribed:true}});});
 await page.goto(`#/email-preferences?submission_id=${id}&token=${token}`);
 await expect(page.getByRole('heading',{name:'Email preferences',exact:true})).toBeVisible();expect(requests).toHaveLength(0);
 await page.getByRole('button',{name:'Stop emails about this submission',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Emails about this submission have been stopped');
 expect(requests).toEqual([{submission_id:id,token}]);
 const other='550e8400-e29b-41d4-a716-446655440098',otherToken='b'.repeat(64);
 await page.goto(`#/email-preferences?submission_id=${other}&token=${otherToken}`);
 await page.getByRole('button',{name:'Stop emails about this submission',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Emails about this submission have been stopped');
 expect(requests).toEqual([{submission_id:id,token},{submission_id:other,token:otherToken}]);
});
test('invalid email preference links cannot send opt-out requests',async({page})=>{
 let requests=0;await page.route('**/api/community/email/unsubscribe',route=>{requests++;return route.fulfill({json:{unsubscribed:true}});});
 await page.goto('#/email-preferences?submission_id=invalid&token=invalid');
 await expect(page.getByRole('alert')).toContainText('link is invalid');
 await expect(page.getByRole('button',{name:'Stop emails about this submission',exact:true})).toHaveCount(0);expect(requests).toBe(0);
});
test('moderators approve General posts through content review without facility evidence controls',async({page})=>{
 let approved:Record<string,unknown>|null=null,published=false;
 const original={submission_id:id,kind:'general',status:'received',created_at:'2026-12-01T12:00:00Z',title:'A synthetic project idea',description:'Could we improve the research guides?',country_code:'FR',public_username:'Julia Turner',publication_consent:true,review_token:'a'.repeat(64),publication_version:null};
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname,json=(body:unknown)=>route.fulfill({json:body});if(!path.startsWith('/api/'))return route.fallback();
  if(path==='/api/community/capabilities')return json({enabled:true,types:['facility','general','evidence','correction','duplicate','privacy_removal']});
  if(path==='/api/private/community/submissions')return json({submissions:[{...original,...(published?{status:'published',publication_version:1,review_token:'b'.repeat(64),published_contribution_id:id}:{})}],pending_count:published?0:1,matching_count:1,next_cursor:null,operator:{id:'moderator',label:'Project moderator'}});
  if(path.endsWith('/publication'))return json({submission_id:id,status:published?'published':'received',review_token:(published?'b':'a').repeat(64),publication:published?{contribution_id:id,version:1,title:original.title,body:original.description,source_urls:[],observed_on:null,public_username:original.public_username,facility_name:null,country_code:'FR',locality:null}:null});
  if(path.endsWith('/publish')){approved=route.request().postDataJSON();published=true;return json({contribution_id:id,version:1,public_url:`#/community/contributions/${id}`,review_token:'b'.repeat(64)});}
  if(path.endsWith('/history'))return json({events:[],next_cursor:null});return route.fulfill({status:404,json:{}});
 });
 await page.goto('#/contribution-review');await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token');await page.getByRole('button',{name:'Open review queue',exact:true}).click(); await openSubmission(page);
 await expect(page.getByRole('heading',{name:'Content review',exact:true})).toBeVisible();
 await expect(page.getByLabel('What does the evidence show?',{exact:true})).toHaveCount(0);
 await expect(page.getByLabel('Public message',{exact:false})).toHaveCount(0);
 await page.getByLabel(/^Review note/).fill('Checked the proposed name and message for personal details and abuse.');
 await page.getByRole('checkbox',{name:/I checked this submission for privacy/}).check();await page.getByRole('checkbox',{name:/I approve this submission for public posting/}).check();
 await page.getByRole('button',{name:'Preview post',exact:true}).click();await page.getByRole('button',{name:'Approve and publish contribution',exact:true}).click();
 await expect(page.getByText('Published to Community. The approved post is now public.',{exact:true})).toBeVisible();
 expect(approved).toMatchObject({review_outcome:'not_applicable',country_code:'FR',privacy_checked:true,public_posting_approved:true});expect(approved).not.toHaveProperty('facility_name');expect(approved).not.toHaveProperty('target_release_id');
});
