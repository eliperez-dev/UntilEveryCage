import { expect, test, type Page } from '@playwright/test';
const id = '550e8400-e29b-41d4-a716-446655440000';
const contributionId = '550e8400-e29b-41d4-a716-446655440001';
const release = 'synthetic-contribution-release';
const time = '2026-12-01T00:00:00Z';
const publication = { contribution_id:contributionId, version:1, title:'Synthetic inspection report', body:'Synthetic approved evidence with a documented facility association.', source_urls:['https://example.test/report'], observed_on:'2026-11-01',
  review_outcome:'corroborated', review_summary:'Synthetic review of the source and its facility association.', reviewer_role:'project_reviewer', reviewed_at:time, published_at:time,
  facility_id:id, facility_name:'Synthetic facility', country_code:'DK', locality:'Synthetic locality', release_id:release, origin:'community-submitted',
  publication_status:'moderator-approved', factual_review_status:'project-reviewed', dataset_approval:'separate' };
const facility = {facility_id:id,canonical_name:'Synthetic facility',city:'Synthetic locality',country_code:'DK',category:'processing_and_preparation',source_type:'official',publication_profile:'official',
  factual_review_status:'reviewed',privacy_screening_status:'passed',project_approval:'approved',reviewer_role:null,publication_warning:null,display_precision:'unmapped',latitude:null,longitude:null,
  first_observed_at:null,last_observed_at:time,observation_count:1,lifecycle_status:'active_observed',provenance_source_id:'synthetic-source',provenance_source:null,provenance_source_name:'Synthetic source',
  provenance_source_url:'https://example.test/source',provenance_retrieved_at:time,source_rights_status:'cleared',release_id:release,release_ruleset_version:'synthetic-rules'};

async function mock(page: Page) {
  let status = 'screened';
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()); const path = url.pathname;
    if (!path.startsWith('/api/')) return route.fallback();
    let body: unknown;
    if (path === '/api/community/capabilities') body = {enabled:true,types:['facility','evidence','correction','duplicate','privacy_removal']};
    else if (path === '/api/community/contributions') body = {contributions:[publication],next_cursor:null};
    else if (path === `/api/community/contributions/${contributionId}`) body = publication;
    else if (path === '/api/private/community/submissions') body = {submissions:[{submission_id:id,kind:'evidence',status,created_at:time,target_record_id:id,title:publication.title,description:publication.body,source_url:publication.source_urls[0],publication_consent:true,private_note:'SYNTHETIC PRIVATE NOTE'}],pending_count:1};
    else if (path.endsWith('/publish')) { const draft = route.request().postDataJSON(); expect(draft).not.toHaveProperty('private_note'); expect(draft.review_summary).toBe('Synthetic scoped review.'); status = 'published'; body={contribution_id:contributionId,version:1}; }
    else if (path === '/api/v2/releases/manifest') body = {api_version:'v2',data:{release_id:release,profile:'official',manifest:{},manifest_sha256:'a'.repeat(64),suppression_generation:1}};
    else if (path === `/api/v2/locations/${id}`) body = {api_version:'v2',data:facility,meta:{release_id:release,ruleset_version:'synthetic-rules',profile:'official',release_created_at:time}};
    else if (path.endsWith('/graph/connections')) body={api_version:'v2',data:[],meta:{release_id:release,ruleset_version:'synthetic-rules',profile:'official',next_cursor:null}};
    else return route.fulfill({status:404,contentType:'application/json',body:'{}'});
    await route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
  });
}

for (const width of [1440, 375, 320]) test(`community hub and contribution reading work at ${width}px`, async ({ page }) => {
  await page.setViewportSize({width,height:900}); await mock(page);
  await page.goto('./#/community');
  if (process.env.UEC_COMMUNITY_CAPTURE_DIR) await page.screenshot({path:`${process.env.UEC_COMMUNITY_CAPTURE_DIR}/community-${width}.png`});
  await expect(page.getByRole('navigation',{name:'Primary'}).getByRole('link',{name:'Community Contributions',exact:true})).toHaveAttribute('href',/#\/community/);
  await page.getByRole('link',{name:publication.title,exact:true}).click();
  await expect(page.getByRole('heading',{name:publication.title,level:1})).toBeVisible();
  await expect(page.getByText(publication.review_summary,{exact:true})).toBeVisible();
  if (process.env.UEC_COMMUNITY_CAPTURE_DIR) await page.screenshot({path:`${process.env.UEC_COMMUNITY_CAPTURE_DIR}/contribution-${width}.png`,fullPage:true});
  await expect(page.getByRole('link',{name:'https://example.test/report',exact:true})).toHaveAttribute('rel','noopener noreferrer');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('SYNTHETIC PRIVATE NOTE')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link',{name:'Community Contributions',exact:true}).last().click();
  await page.getByRole('link',{name:'Contribute',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Contribute',level:1})).toBeVisible();
});

test('facility contribution tab fetches the selected record and dataset', async ({page}) => {
  await mock(page);
  const request = page.waitForRequest(request => new URL(request.url()).pathname === '/api/community/contributions');
  await page.goto(`./#/records/${id}?profile=official&release_id=${release}`);
  await page.getByRole('tab',{name:'Contributions',exact:true}).click();
  const url = new URL((await request).url());
  expect(url.searchParams.get('facility_id')).toBe(id); expect(url.searchParams.get('release_id')).toBe(release);
  await expect(page.getByRole('tabpanel',{name:'Contributions',exact:true}).getByRole('link',{name:publication.title})).toBeVisible();
  await page.getByRole('link',{name:'Add a contribution',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Add evidence',exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Contribution title',exact:true})).toBeVisible();
  await expect(page.getByText('Synthetic facility',{exact:true})).toBeVisible();
});

test('moderator must preview and approve a scoped public version', async ({page}) => {
  await mock(page); await page.goto('./#/contribution-review');
  await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token-not-a-real-credential');
  await page.getByRole('button',{name:'Open restricted queue'}).click();
  await page.getByText('Prepare public contribution',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Approve and publish contribution'})).toHaveCount(0);
  await page.getByLabel('Public review summary',{exact:true}).fill('Synthetic scoped review.');
  await page.getByRole('button',{name:'Preview public contribution'}).click();
  await expect(page.getByRole('article',{name:'Public contribution preview'})).not.toContainText('SYNTHETIC PRIVATE NOTE');
  await page.getByRole('button',{name:'Approve and publish contribution'}).click();
  await expect(page.getByText('Published to community submissions',{exact:false})).toBeVisible();
});
