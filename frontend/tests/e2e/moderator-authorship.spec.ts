import {expect,test,type Page} from '@playwright/test';
import { openOtherDecisions, openSubmission } from './communityReviewActions';
import {resolve} from 'node:path';
const rootId='550e8400-e29b-41d4-a716-446655440001',draftId='550e8400-e29b-41d4-a716-446655440099',replyId='550e8400-e29b-41d4-a716-446655440011';
const name='Until Every Cage is Empty project team';
const root={contribution_id:rootId,kind:'general',parent_contribution_id:null,public_username:name,author_role:'moderator',reply_count:1,replies_closed:false,version:1,title:'Welcome to the community',body:'A synthetic welcome message.',source_urls:[],observed_on:null,review_outcome:'not_applicable',review_summary:'Synthetic review',reviewer_role:'project_reviewer',reviewed_at:'2026-12-01T12:00:00Z',published_at:'2026-12-01T12:00:00Z',facility_id:null,facility_name:null,country_code:null,locality:null,release_id:null,origin:'community-submitted',publication_status:'moderator-approved',factual_review_status:'not-applicable',dataset_approval:'separate'};
async function fixture(page:Page,{posting=true,failFirst=false,closed=false,staffPending=false}={}){
 let submitted:Record<string,unknown>|null=staffPending?{kind:'general',title:'Staff draft for read-only review',description:'Synthetic staff-authored message',public_username:name,publication_consent:true}:null,published=false,calls=0;
 const writes:Array<{request_id:string;submission:Record<string,unknown>}>=[];
 const row=()=>({submission_id:draftId,kind:submitted?.kind??'general',status:published?'published':'received',created_at:'2026-12-01T12:00:00Z',...submitted,author_role:'moderator',publication_version:published?1:null,review_token:(published?'b':'a').repeat(64),...(published?{published_contribution_id:draftId}:{})});
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname,json=(value:unknown,status=200)=>route.fulfill({status,json:value});
  if(!path.startsWith('/api/'))return route.fallback();
  if(path==='/api/community/capabilities')return json({enabled:true,email_updates_enabled:true,replies_enabled:true,types:['facility','general','evidence','correction','duplicate','privacy_removal']});
  if(path==='/api/private/community/submissions')return json({submissions:submitted?[row()]:[],pending_count:submitted&&!published?1:0,matching_count:submitted?1:0,next_cursor:null,operator:{id:posting?'project-moderator':'retention-maintenance',label:posting?'Project moderator':'Scheduled maintenance',posting_enabled:posting,public_name:posting?name:null}});
  if(path==='/api/private/community/posts'){
   const value=route.request().postDataJSON();writes.push(value);calls++;
   expect(route.request().headers().authorization).toBe('Bearer synthetic-operator-token');
   expect(value.submission).not.toHaveProperty('author_role');
   if(failFirst&&calls===1)return json({},503);
   submitted=value.submission;return json({submission_id:draftId,status:'received',review_token:'a'.repeat(64)},201);
  }
  if(path.endsWith('/publication'))return json({submission_id:draftId,status:published?'published':'received',review_token:(published?'b':'a').repeat(64),publication:published?{contribution_id:draftId,version:1,title:submitted?.title??'Reply',body:submitted?.description,source_urls:[],observed_on:null,public_username:name,facility_name:null,country_code:null,locality:null}:null});
  if(path.endsWith('/publish')){published=true;return json({contribution_id:draftId,version:1,review_token:'b'.repeat(64)});}
  if(path.endsWith('/history'))return json({events:[],next_cursor:null});
  if(path==='/api/community/contributions')return json({contributions:[root,{...root,contribution_id:draftId,public_username:'Project moderator',author_role:'community',title:'A visitor with a staff-looking name'}],next_cursor:null});
  if(path===`/api/community/contributions/${rootId}`)return json({...root,replies_closed:closed});
  if(path.endsWith('/replies'))return json({contributions:[{...root,contribution_id:replyId,kind:'reply',parent_contribution_id:rootId,title:'Reply',body:'A synthetic staff reply.',review_outcome:'inconclusive',factual_review_status:'project-reviewed'}],next_cursor:null});
  return json({},404);
 });
 return{writes};
}
async function open(page:Page){await page.goto('#/contribution-review');await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token');await page.getByRole('button',{name:'Open review queue',exact:true}).click();await page.getByRole('button',{name:'Write a post or reply',exact:true}).click();}
async function approve(page:Page,reply=false){await page.getByLabel(/^Review note/).fill('Checked the proposed public name and message for privacy and harmful content.');await page.getByRole('checkbox',{name:/I checked this submission for privacy/}).check();await page.getByRole('checkbox',{name:/I approve this submission for public posting/}).check();await page.getByRole('button',{name:reply?'Preview reply':'Preview post',exact:true}).click();await expect(page.getByRole('article',{name:'Public contribution preview',exact:true}).locator('.moderator-badge:visible')).toBeVisible();await page.getByRole('button',{name:reply?'Approve and publish reply':'Approve and publish contribution',exact:true}).click();await expect(page.getByText('Published to Community. The approved post is now public.',{exact:true})).toBeVisible();}

for(const width of [1440,390])test(`authenticated badges distinguish moderator rows, posts and replies at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});await fixture(page);
 await page.goto('#/community');
 await expect(page.locator('.topic-row').filter({hasText:'Welcome to the community'}).getByText('Moderator',{exact:true})).toBeVisible();
 await expect(page.locator('.topic-row').filter({hasText:'A visitor with a staff-looking name'}).getByText('Moderator',{exact:true})).toHaveCount(0);
 await page.goto(`#/community/contributions/${rootId}`);
 for(const id of [rootId,replyId])await expect(page.locator(`#post-${id}`).locator('.moderator-badge:visible')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:resolve(`../target/community-release/moderator-thread-${width}.png`),fullPage:true});
});

for(const width of [1440,390])test(`operator post uses the normal form and explicit review at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});const state=await fixture(page);await open(page);
 await expect(page.getByLabel('Moderator posting identity')).toContainText(name);
 const details=page.locator('.operator-composer .optional-details');
 const username=page.getByLabel('Public username',{exact:true});
 await expect(username).toBeVisible();await expect(username).not.toHaveAttribute('required');
 await details.locator('summary').click();
 await expect(username).toBeVisible();await expect(username).toHaveValue(name);await expect(username).toHaveAttribute('readonly','');
 await details.locator('summary').click();
 await page.locator('input[name=title]').fill('A synthetic moderator announcement');await page.locator('textarea[name=description]').fill('A synthetic message written by the project team.');
 await expect(page.locator('.post-composer-surface .moderator-badge')).toBeVisible();
 await expect(page.getByRole('region',{name:'Draft preview',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:resolve(`../target/community-release/moderator-composer-${width}.png`),fullPage:true});
 await page.getByRole('checkbox',{name:/permission to share/}).check();await page.getByRole('button',{name:'Review moderator post',exact:true}).click();
 await expect(page.locator('.review-detail .submission-heading')).toContainText('A synthetic moderator announcement');
 expect(state.writes).toHaveLength(1);expect(state.writes[0]!.submission).toMatchObject({kind:'general',public_username:name,publication_consent:true});
 expect(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}))).not.toContain('synthetic-operator-token');
 await approve(page);
});

test('failed private draft creation retains text and reuses the same request ID',async({page})=>{
 const state=await fixture(page,{failFirst:true});await open(page);await page.locator('input[name=title]').fill('A retained moderator draft');await page.locator('textarea[name=description]').fill('Keep this synthetic message after the failed request.');await page.getByRole('checkbox',{name:/permission to share/}).check();
 await page.getByRole('button',{name:'Review moderator post',exact:true}).click();await expect(page.locator('.form-error')).toBeVisible();await expect(page.locator('textarea[name=description]')).toHaveValue('Keep this synthetic message after the failed request.');
 await page.getByRole('button',{name:'Review moderator post',exact:true}).click();await expect(page.locator('.review-detail .submission-heading')).toContainText('A retained moderator draft');expect(state.writes[0]!.request_id).toBe(state.writes[1]!.request_id);
});

test('operator replies load root context and use the ordinary reply review',async({page})=>{
 const state=await fixture(page);await open(page);await page.getByRole('button',{name:'Reply to a thread',exact:true}).click();await page.getByLabel('Community thread link or ID',{exact:true}).fill(`https://example.test/#/community/contributions/${rootId}`);await page.getByRole('button',{name:'Load thread',exact:true}).click();
 await expect(page.locator('.thread-context')).toContainText(root.title);await expect(page.getByLabel('Public username',{exact:true})).toHaveValue(name);await expect(page.getByLabel('Public username',{exact:true})).toHaveAttribute('readonly','');
 await page.getByLabel('Your reply',{exact:false}).fill('A synthetic moderator reply.');await page.getByRole('checkbox',{name:/permission to share/}).check();await page.getByRole('button',{name:'Review moderator reply',exact:true}).click();
 expect(state.writes[0]!.submission).toMatchObject({kind:'reply',parent_contribution_id:rootId,public_username:name});await expect(page.getByRole('region',{name:'Submitted version',exact:true})).toContainText('A synthetic moderator reply.');await approve(page,true);
});

test('maintenance operators cannot open a composer and closed threads cannot receive replies',async({page})=>{
 await fixture(page,{posting:false,staffPending:true});await page.goto('#/contribution-review');await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token');await page.getByRole('button',{name:'Open review queue',exact:true}).click();await expect(page.getByRole('button',{name:'Write a post or reply',exact:true})).toHaveCount(0);await openSubmission(page);await expect(page.getByRole('region',{name:'Submitted version',exact:true})).toContainText('Synthetic staff-authored message');await expect(page.getByText('This contribution was authored by a project moderator.',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'Edit public version',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview post',exact:true})).toHaveCount(0);await openOtherDecisions(page);await expect(page.getByRole('button',{name:'Keep for later',exact:true})).toBeVisible();
 await page.unroute('**/api/**');await fixture(page,{closed:true});await page.getByRole('button',{name:'Close queue',exact:true}).click();await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token');await page.getByRole('button',{name:'Open review queue',exact:true}).click();await page.getByRole('button',{name:'Write a post or reply',exact:true}).click();await page.getByRole('button',{name:'Reply to a thread',exact:true}).click();await page.getByLabel('Community thread link or ID',{exact:true}).fill(rootId);await page.getByRole('button',{name:'Load thread',exact:true}).click();await expect(page.getByRole('alert')).toContainText('This thread is closed');await expect(page.getByLabel('Your reply',{exact:false})).toHaveCount(0);
});
