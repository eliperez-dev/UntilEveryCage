import { expect,test,type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { openSubmission } from './communityReviewActions';
const optionalDetails = (page: Page) => page.locator('form .optional-details summary');
const rootId='550e8400-e29b-41d4-a716-446655440001',replyId='550e8400-e29b-41d4-a716-446655440011';
const publication={contribution_id:rootId,kind:'evidence',parent_contribution_id:null,public_username:'Fieldnotes',reply_count:2,version:1,title:'A clearer source for the riverside site',body:'I found an updated public register while checking this record. The source separates the operating site from the registered office, which may help explain the conflicting location information.\n\nHas anyone found a more recent edition of the same register?',source_urls:['https://example.test/public-register'],observed_on:'2026-11-29',review_outcome:'inconclusive',review_summary:'Synthetic browser fixture: reviewed publication without a factual finding about any real facility.',reviewer_role:'project_reviewer',reviewed_at:'2026-12-01T12:00:00Z',published_at:'2026-12-01T12:00:00Z',facility_id:'550e8400-e29b-41d4-a716-446655440000',facility_name:'Synthetic Riverside Facility',country_code:'DK',locality:'Example town',release_id:'synthetic-release',origin:'community-submitted',publication_status:'moderator-approved',factual_review_status:'project-reviewed',dataset_approval:'separate'};
const replies=[{...publication,contribution_id:replyId,kind:'reply',parent_contribution_id:rootId,public_username:'ArchiveReader',reply_count:0,title:'Reply',body:'The archive includes a later edition. I would compare the establishment number before changing the location.',source_urls:[],observed_on:null,published_at:'2026-12-02T12:00:00Z'},{...publication,contribution_id:'550e8400-e29b-41d4-a716-446655440012',kind:'reply',parent_contribution_id:rootId,public_username:'Northwatch',reply_count:0,title:'Reply',body:'That distinction is helpful. I will add the newer source as a separate evidence contribution so it can be checked.',source_urls:[],observed_on:null,published_at:'2026-12-03T12:00:00Z'}];
async function mock(page:Page){let received:Record<string,unknown>|null=null;let queuePublished=false;
  await page.route('**/api/**',async route=>{const url=new URL(route.request().url()),path=url.pathname,json=(body:unknown,status=200)=>route.fulfill({status,json:body});
    if(!path.startsWith('/api/'))return route.fallback();
    if(path==='/api/community/capabilities')return json({enabled:true,email_updates_enabled:true,thread_updates_enabled:true,replies_enabled:true,types:['facility','evidence','correction','duplicate','privacy_removal']});
    if(path==='/api/community/contributions')return json({contributions:[publication,{...publication,contribution_id:'550e8400-e29b-41d4-a716-446655440002',kind:'facility',public_username:'Northwatch',reply_count:0,title:'A processing site missing from the map',body:'A possible new facility to check against the current public register.',facility_id:null,release_id:null,facility_name:'Synthetic Example Processing',country_code:'IT'},{...publication,contribution_id:'550e8400-e29b-41d4-a716-446655440003',public_username:null,reply_count:1,title:'Comparing the county source lists',body:'A few differences between the published source lists that may be useful to investigate.',country_code:'US'}],next_cursor:null});
    if(path===`/api/community/contributions/${rootId}/replies`)return json({contributions:url.searchParams.has('after')?[replies[1]]:[replies[0]],next_cursor:url.searchParams.has('after')?null:'synthetic-next-page'});
    if(path===`/api/community/contributions/${rootId}`)return json(publication);
    if(path===`/api/community/contributions/${replyId}`)return json(replies[0]);
    if(path==='/api/community/submissions'){received=route.request().postDataJSON();return json({submission_id:replyId,receipt_secret:'synthetic-private-receipt',status:'received'},201);}
    if(path==='/api/private/community/submissions')return json({pending_count:1,submissions:[{review_token:'a'.repeat(64),publication_version:null,submission_id:replyId,kind:'reply',status:queuePublished?'published':'screened',created_at:'2026-12-03T12:00:00Z',parent_contribution_id:rootId,public_username:'ProposedHandle',description:'A synthetic pending reply.',publication_consent:true}]});
    if(path.endsWith('/publication'))return json({submission_id:replyId,status:'screened',review_token:'a'.repeat(64),publication:null});
    if(path.endsWith('/publish')){const draft=route.request().postDataJSON();expect(draft).toMatchObject({title:'Reply',source_urls:[],public_username:'ReviewedHandle',body:'A synthetic pending reply.'});expect(draft).not.toHaveProperty('parent_contribution_id');expect(draft).not.toHaveProperty('observed_on');expect(draft).not.toHaveProperty('facility_name');queuePublished=true;return json({contribution_id:replyId,version:1,review_token:'a'.repeat(64)});}
    return json({},404);
  });return()=>received;
}
for(const width of [1440,390])test(`forum index, thread and form hierarchy at ${width}px`,async({page})=>{await page.setViewportSize({width,height:1000});await mock(page);await page.goto('#/community');
  await expect(page.locator('.topic-row')).toHaveCount(3);await expect(page.locator('.topic-byline').first()).toContainText('Fieldnotes');await expect(page.locator('.topic-byline').last()).toContainText('Anonymous');
  await expect(page.locator('.index-row .avatar')).toHaveCount(0);
  await page.getByRole('button', { name: /^(Filters|Filter & sort)$/ }).click();
  const filters = page.getByRole('region', { name: 'Community filters' });
  const countrySearch = filters.getByRole('searchbox', { name: 'Search countries' });
  await countrySearch.fill('aland');
  const aland = filters.getByRole('checkbox', { name: 'Åland Islands', exact: true });
  await expect(aland).toBeVisible();
  await expect(filters.getByRole('checkbox', { name: 'Denmark', exact: true })).toHaveCount(0);
  const filteredRequest = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === '/api/community/contributions' && url.searchParams.get('countries') === 'AX';
  });
  await aland.check();
  await filteredRequest;
  await countrySearch.fill('no matching place test');
  await expect(filters.getByRole('status')).toHaveText('No matching countries.');
  await countrySearch.clear();
  await expect(aland).toBeChecked();
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await expect(aland).not.toBeChecked();
  await filters.getByRole('button', { name: 'Show results' }).click();
  const cards = page.locator('.index-row');
  const paperColor = await cards.first().evaluate(element => getComputedStyle(element).backgroundColor);
  const cardBounds = await cards.evaluateAll(elements => elements.map(element => ({
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
    radius: parseFloat(getComputedStyle(element).borderRadius),
  })));
  const toolbarBottom = await page.locator('.topic-board .toolbar').evaluate(element => element.getBoundingClientRect().bottom);
  expect(cardBounds[0]!.top - toolbarBottom).toBeGreaterThan(0);
  for (let index = 0; index < cardBounds.length; index++) {
    expect(cardBounds[index]!.radius).toBeGreaterThan(0);
    if (index > 0) expect(cardBounds[index]!.top - cardBounds[index - 1]!.bottom).toBeGreaterThan(0);
  }
  await expect(page.getByRole('link',{name:publication.source_urls[0],exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve(`../target/community-forum-preview/forum-${width}.png`),fullPage:true});
  await page.getByRole('link',{name:publication.title,exact:true}).click();await expect(page.getByRole('heading',{name:publication.title,level:1})).toBeVisible();await expect(page.locator('.forum-post')).toHaveCount(2);
  await expect(page.locator('.thread-reader')).toHaveCSS('background-color', paperColor);
  await expect(page.getByRole('link',{name:publication.source_urls[0],exact:true})).toHaveAttribute('href',publication.source_urls[0]);
  await page.getByRole('button',{name:'Load more replies',exact:true}).click();await expect(page.locator('.forum-post')).toHaveCount(3);await expect(page.locator('.community-hub').getByText('Fieldnotes',{exact:true}).first()).toBeVisible();
  await expect(page.getByRole('heading',{name:'Join the conversation',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Reply',exact:true}).click();await expect(page.getByRole('heading',{name:'Join the conversation',exact:true})).toBeVisible();

  if (process.env.UEC_CAPTURE_UI === 'true') {
    await page.locator('textarea[name=reply_text]').fill('The later edition includes a publication date and an establishment number we can compare.');
    await page.screenshot({path:resolve('../target/community-form-rework/reply-' + width + '.png'),fullPage:true});
  }
  if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve(`../target/community-forum-preview/thread-${width}.png`),fullPage:true});
  await page.goto('#/contribute');const categories=page.getByRole('navigation',{name:'Contribution categories'});await expect(categories.getByRole('link')).toHaveCount(2);await expect(categories.getByRole('link',{name:/^Contribute/})).toHaveAttribute('aria-current','page');await expect(page.getByLabel('Public username',{exact:true})).toBeVisible();await expect(page.getByLabel('Public username',{exact:true})).not.toHaveAttribute('required');await expect(page.locator('.pin-map')).toHaveCount(0);await optionalDetails(page).click();await expect(page.getByLabel('Public username',{exact:true})).toBeVisible();
  await expect(page.locator('.pin-map')).toBeVisible();await expect(page.getByText('Loading location picker…',{exact:true})).toHaveCount(0);if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve(`../target/community-forum-preview/contribute-${width}.png`),fullPage:true});
  await categories.getByRole('link',{name:/^Report a problem/}).click();await expect(page.locator('textarea[name=description]')).toBeVisible();await expect(page.locator('input[name=public_username]')).toHaveCount(0);
  if (width === 390) {
    const reportBug = page.getByRole('link', { name: 'Report a website bug', exact: true });
    await expect(reportBug).toBeVisible();
    await reportBug.click();
    await expect(page).toHaveURL(/type=bug/);
    await expect(page.getByRole('combobox', { name: 'Problem type' })).toHaveValue('bug');
  }
});

test('reply intake keeps optional email visible and approved replies unchanged',async({page})=>{
  const submitted=await mock(page);
  await page.goto('#/community/contributions/' + rootId);
  await expect(page.getByLabel('Your reply',{exact:false})).toHaveCount(0);
  await page.getByRole('button',{name:'Reply',exact:true}).click();

  const composer=page.locator('.reply-composer');
  const reply=composer.getByLabel('Your reply',{exact:false});
  const details=composer.locator('.optional-details');
  const summary=details.getByText('Additional details (optional)',{exact:true});
  const email=composer.getByLabel('Email for follow-up (Optional)',{exact:true});
  const send=composer.getByRole('button',{name:'Submit reply',exact:true});

  await send.click();
  await expect(composer.getByText('This is a required field.',{exact:true})).toBeVisible();
  await expect(reply).toBeFocused();
  await expect(email).toBeVisible();
  await expect(email).not.toHaveAttribute('required');
  await reply.fill('Synthetic text waiting for moderation.');
  await summary.click();
  await composer.getByLabel('Public username',{exact:true}).fill('NewContributor');
  await expect(composer.locator('.post-composer-surface')).toContainText('NewContributor');
  await expect(email).toHaveAccessibleDescription('Get status updates about this submission and private messages from moderators. Your email stays private and is kept until you unsubscribe. Use the link in any email to stop these updates.');
  await email.fill('invalid-email');
  await summary.click();
  await composer.getByLabel(/I have permission/).check();
  await send.click();
  await expect(details).not.toHaveAttribute('open','');
  await expect(email).toBeFocused();
  expect(submitted()).toBeNull();
  await email.fill('private@example.test');
  await expect(composer.getByRole('checkbox',{name:'Subscribe to public replies to this post',exact:true})).toBeChecked();
  await send.click();
  await expect(composer.getByRole('heading',{name:'Reply sent for review',exact:true})).toBeVisible();
  expect(submitted()).toMatchObject({kind:'reply',parent_contribution_id:rootId,public_username:'NewContributor',description:'Synthetic text waiting for moderation.',publication_consent:true,consent:true,contact_email:'private@example.test',thread_updates:true,email_locale:'en'});
  await expect(page.locator('.forum-post')).toHaveCount(2);
  await expect(page.locator('.post-body').filter({hasText:'Synthetic text waiting for moderation.'})).toHaveCount(0);
  await expect(composer.getByRole('link',{name:'Track reply',exact:true})).toHaveAttribute('href',/receipt_secret=synthetic-private-receipt/);
  await expect(page.getByText('private@example.test',{exact:true})).toHaveCount(0);
});
test('direct reply links resolve their parent thread',async({page})=>{await mock(page);await page.goto(`#/community/contributions/${replyId}`);await expect(page.getByRole('heading',{name:publication.title,level:1})).toBeVisible();await expect(page.locator('.forum-post')).toHaveCount(2);});
test('moderators can review a reply and edit the public username before approval',async({page})=>{await mock(page);await page.goto('#/contribution-review');await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token');await page.getByRole('button',{name:'Open review queue',exact:true}).click();await openSubmission(page);await expect(page.getByRole('heading',{name:'Reply',level:2,exact:true})).toBeVisible();await expect(page.getByText('Link to an existing community release record',{exact:true})).toHaveCount(0);await expect(page.getByRole('complementary',{name:'Parent thread'}).getByRole('link')).toBeVisible();await expect(page.getByRole('complementary',{name:'Parent thread'}).getByRole('link')).toHaveAttribute('href',`#/community/contributions/${rootId}`);await page.getByRole('button',{name:'Edit public version',exact:true}).click();await page.getByLabel('Public username',{exact:true}).fill('ReviewedHandle');await page.getByLabel(/^Review note/).fill('Synthetic moderation scope.');await page.getByRole('checkbox',{name:/I checked this submission for privacy/}).check();await page.getByRole('checkbox',{name:/I approve this submission for public posting/}).check();await page.getByRole('button',{name:'Preview reply',exact:true}).click();await expect(page.getByRole('article',{name:'Public contribution preview',exact:true})).toContainText('ReviewedHandle');await page.getByRole('button',{name:'Approve and publish reply',exact:true}).click();await expect(page.getByText('Published to Community. The approved post is now public.',{exact:true})).toBeVisible();});

for(const width of [1440,390])test(`live unpublished post preview at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:1000});await mock(page);await page.goto('#/contribute');
  const preview=page.getByRole('region',{name:'Draft preview',exact:true});
  await expect(preview).toBeHidden();await optionalDetails(page).click();
  await expect(preview).toContainText('Anonymous');await expect(preview.locator('time')).toHaveCount(0);
  await page.getByLabel('Public username',{exact:true}).fill('  Fieldnotes  ');await page.getByLabel('Facility name',{exact:false}).fill('A facility missing from the map');await page.locator('textarea[name=description]').fill('I found a possible processing site in a public register. I would appreciate help comparing it with existing records.');
  await expect(preview.getByText('Fieldnotes', { exact: true })).toBeVisible();await expect(preview.getByRole('heading',{name:'A facility missing from the map',exact:true})).toBeVisible();
  await page.getByLabel('Email for follow-up (Optional)',{exact:true}).fill('private-synthetic@example.test');await page.locator('input[name=location_text]').fill('SYNTHETIC PRIVATE LOCATION NOTE');
  await expect(page.locator('.pin-map')).toBeVisible();await page.locator('.coordinate-inputs input').nth(0).fill('12.345678');await page.locator('.coordinate-inputs input').nth(1).fill('34.567891');
  for(const value of ['private-synthetic@example.test','SYNTHETIC PRIVATE LOCATION NOTE','12.345678','34.567891'])await expect(preview).not.toContainText(value);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve(`../target/post-composer-4h2jiueg.da0/facility-${width}.png`),fullPage:true});
  await page.getByLabel('Public username',{exact:true}).fill('   ');await expect(preview.getByText('Anonymous', { exact: true })).toBeVisible();
  await page.getByRole('checkbox',{name:'Post my contribution to the community board',exact:true}).uncheck();await expect(preview).toHaveCount(0);await page.getByRole('checkbox',{name:'Post my contribution to the community board',exact:true}).check();await expect(preview).toContainText('A facility missing from the map');
  await page.goto('#/contribute?type=evidence');await optionalDetails(page).click();await page.getByLabel('Public username',{exact:true}).fill('ArchiveReader');await page.locator('input[name=title]').fill('An updated source for the riverside record');await page.locator('textarea[name=description]').fill('The newer register separates the operating site from the registered office. This may help explain the location difference.');await page.locator('textarea[name=private_note]').fill('SYNTHETIC MODERATOR NOTE');await page.getByLabel('Email for follow-up (Optional)',{exact:true}).fill('private-evidence@example.test');await expect(preview).toContainText('ArchiveReader');await expect(preview).toContainText('An updated source for the riverside record');await expect(preview).not.toContainText('SYNTHETIC MODERATOR NOTE');await expect(preview).not.toContainText('private-evidence@example.test');
  await page.locator('input[name=title]').fill('A clearer source for the riverside record');await expect(preview).toContainText('A clearer source for the riverside record');await expect(preview).toContainText('Not published');if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve(`../target/post-composer-4h2jiueg.da0/evidence-${width}.png`),fullPage:true});

  if (process.env.UEC_CAPTURE_UI === 'true') {
    await page.goto('#/contribute?type=evidence&target=' + publication.facility_id);
    await page.locator('input[name=title]').fill('A clearer source for the riverside record');
    await page.locator('textarea[name=description]').fill('The newer register separates the operating site from the registered office.');
    await page.locator('input[name=source_url]').fill('https://example.test/public-register');
    await page.screenshot({path:resolve('../target/community-form-rework/evidence-' + width + '.png'),fullPage:true});
  }
  await page.getByRole('navigation',{name:'Contribution categories'}).getByRole('link',{name:/^Report a problem/}).click();await expect(preview).toHaveCount(0);
  await page.goto(`#/community/contributions/${rootId}`);await expect(page.locator('.forum-post')).toHaveCount(2);await expect(page.getByText('Sources and review',{exact:true})).toHaveCount(0);await expect(page.getByText('Moderation details',{exact:true})).toHaveCount(0);await expect(page.getByText(publication.review_summary,{exact:true})).toHaveCount(0);await expect(page.locator('.forum-post details')).toHaveCount(0);await expect(page.locator('textarea[name=reply_text]')).toHaveCount(0);if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({path:resolve(`../target/post-composer-4h2jiueg.da0/thread-${width}.png`),fullPage:true});await page.getByRole('button',{name:'Reply',exact:true}).click();await expect(page.locator('textarea[name=reply_text]')).toBeVisible();
});
test('unavailable intake does not invent a public draft preview',async({page})=>{await mock(page);await page.route('**/api/community/capabilities',route=>route.fulfill({json:{enabled:false,types:[]}}));await page.goto('#/contribute');await expect(page.getByRole('heading',{name:'Submissions are unavailable',exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'Draft preview',exact:true})).toHaveCount(0);});
test('topic metadata and stable links stay in the index while colored name icons stay in posts', async ({ page }) => {
  await mock(page);
  const anonymousId = '550e8400-e29b-41d4-a716-446655440003';
  const named = { ...publication, public_username: 'Until Every Cage Moderator' };
  let namedDetail = named;
  const anonymous = { ...publication, contribution_id: anonymousId, title: 'Anonymous inspection note', public_username: null };
  await page.route('**/api/community/contributions?*', route => route.fulfill({
    json: { contributions: [named, anonymous], next_cursor: null },
  }));
  await page.route(`**/api/community/contributions/${rootId}`, route => route.fulfill({ json: namedDetail }));
  await page.route(`**/api/community/contributions/${anonymousId}`, route => route.fulfill({ json: anonymous }));
  await page.route(`**/api/community/contributions/${anonymousId}/replies`, route => route.fulfill({
    json: { contributions: [], next_cursor: null },
  }));
  await page.goto('#/community');
  await expect(page.getByText('How contributions work', { exact: true })).toHaveCount(0);
  const rows = page.locator('.topic-row');
  const first = rows.filter({ hasText: named.title });
  const link = first.getByRole('link', { name: named.title, exact: true });
  await expect(link).toHaveAttribute('href', `#/community/contributions/${rootId}`);
  await expect(first.getByRole('link')).toHaveCount(1);
  await expect(first.getByText(/^\d+ source links?$/i)).toHaveCount(0);
  await expect(first.getByText('Denmark', { exact: true })).toBeVisible();
  const positions = await Promise.all([
    link, first.getByText(named.public_username, { exact: true }), first.getByText('Evidence', { exact: true }),
  ].map(item => item.boundingBox()));
  expect(positions[0]!.y).toBeLessThan(positions[1]!.y);
  expect(positions[1]!.y).toBeLessThan(positions[2]!.y);

  const anonymousRow = rows.filter({ hasText: anonymous.title });
  await expect(anonymousRow.getByText('Anonymous', { exact: true })).toBeVisible();
  await expect(first.locator('.avatar')).toHaveCount(0);
  await expect(anonymousRow.locator('.avatar')).toHaveCount(0);
  await link.click();
  await expect(page.getByRole('heading', { name: named.title, level: 1 })).toBeVisible();
  const threadIcon = page.locator(`#post-${rootId} .avatar`);
  await expect(threadIcon).toBeVisible();
  await expect(threadIcon).toHaveText('UEC');
  const namedColor = await threadIcon.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(namedColor).not.toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator(`#post-${replyId} .avatar`)).toBeVisible();

  namedDetail = { ...named, version: 2, title: 'Updated source for the riverside site' };
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`#/community/contributions/${rootId}$`));
  await expect(page.getByRole('heading', { name: namedDetail.title, level: 1 })).toBeVisible();
  await expect(threadIcon).toHaveCSS('background-color', namedColor);

  await page.goto('#/community');
  await anonymousRow.getByRole('link', { name: anonymous.title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/community/contributions/${anonymousId}$`));
  const anonymousThreadIcon = page.locator(`#post-${anonymousId} .avatar`);
  await expect(anonymousThreadIcon).toBeVisible();
  await expect(anonymousThreadIcon).toHaveText('?');
  const anonymousColor = await anonymousThreadIcon.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(anonymousColor).not.toBe('rgba(0, 0, 0, 0)');
  await page.reload();
  await expect(anonymousThreadIcon).toHaveCSS('background-color', anonymousColor);

  await page.goto('#/contribute');
  await optionalDetails(page).click();
  await page.getByLabel('Public username', { exact: true }).fill('  Julia   Turner  ');
  const preview = page.getByRole('region', { name: 'Draft preview', exact: true });
  await expect(preview.locator('.avatar').first()).toHaveText('JT');
});
