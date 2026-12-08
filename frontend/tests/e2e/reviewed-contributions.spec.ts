import { expect, test, type Page } from '@playwright/test';
import { openSubmission } from './communityReviewActions';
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

async function mock(page: Page, kind: 'evidence' | 'facility' = 'evidence', awaitingApproval = false) {
  let status = 'screened';
  let post = {...publication,kind,...(kind === 'facility' ? {facility_id:null,release_id:null} : {})};
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()); const path = url.pathname;
    if (!path.startsWith('/api/')) return route.fallback();
    let body: unknown;
    if (path === '/api/community/capabilities') body = {enabled:true,replies_enabled:true,types:['facility','evidence','correction','duplicate','privacy_removal']};
    else if (path === '/api/community/contributions') {
      const contributions = awaitingApproval && status !== 'published' ? [] : [post];
      body = {contributions,next_cursor:null,...(url.searchParams.has('facility_id') ? {total_count:contributions.length} : {})};
    }
    else if (path === `/api/community/contributions/${contributionId}/replies`) body = {contributions:[],next_cursor:null};
    else if (path === `/api/community/contributions/${contributionId}`) body = post;
    else if (path === '/api/community/submissions' && route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({
        kind, publication_consent:true,
        ...(kind === 'facility' ? {claimed_activity:'unclassified'} : {target_record_id:id}),
      });
      body={submission_id:id,receipt_secret:'synthetic-receipt',status:'received'};
    }
    else if (path === '/api/private/community/submissions') body = {submissions:[{review_token:'a'.repeat(64),publication_version:null,submission_id:id,kind,status,created_at:time,...(kind === 'evidence' ? {target_record_id:id,title:publication.title} : {label:'Synthetic proposed facility',country_code:'DK',locality:'Synthetic locality'}),description:publication.body,source_url:publication.source_urls[0],publication_consent:true,private_note:'SYNTHETIC PRIVATE NOTE'}],pending_count:1};
    else if(path.endsWith('/publication'))body={submission_id:id,status,review_token:'a'.repeat(64),publication:null};
    else if (path.endsWith('/publish')) { const draft = route.request().postDataJSON(); expect(draft).not.toHaveProperty('private_note'); expect(draft.review_summary).toBe('Synthetic scoped review.'); if(kind === 'facility') {expect(draft.facility_name).toBe('Synthetic reviewed facility');expect(draft).not.toHaveProperty('target_release_id');} post={...post,...draft}; status = 'published'; body={contribution_id:contributionId,version:1,review_token:'a'.repeat(64)}; }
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
  await expect(page.getByRole('navigation',{name:'Primary'}).getByRole('link',{name:'Community',exact:true})).toHaveAttribute('href',/#\/community/);
  const topicLink = page.getByRole('link', { name: publication.title, exact: true });
  await expect(topicLink).toBeVisible();
  if (process.env.UEC_COMMUNITY_CAPTURE_DIR) await page.screenshot({path:`${process.env.UEC_COMMUNITY_CAPTURE_DIR}/community-${width}.png`});
  await topicLink.click();
  await expect(page.getByRole('heading',{name:publication.title,level:1})).toBeVisible();
  await expect(page.locator('.forum-post')).toContainText(publication.body);
  await expect(page.getByText('Sources and review',{exact:true})).toHaveCount(0);
  await expect(page.getByText(publication.review_summary,{exact:true})).toHaveCount(0);
  if (process.env.UEC_COMMUNITY_CAPTURE_DIR) await page.screenshot({path:`${process.env.UEC_COMMUNITY_CAPTURE_DIR}/contribution-${width}.png`,fullPage:true});
  await expect(page.getByRole('link',{name:publication.source_urls[0],exact:true})).toHaveAttribute('href',publication.source_urls[0]);
  await expect(page.getByRole('link',{name:'Synthetic facility',exact:true})).toHaveAttribute('href',/records/);
  await expect(page.getByRole('button',{name:'Submit reply',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Reply',exact:true}).click();
  await expect(page.getByRole('button',{name:'Submit reply',exact:true})).toBeVisible();
  await expect(page.getByText('SYNTHETIC PRIVATE NOTE')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link',{name:'Community',exact:true}).last().click();
  await page.getByRole('link',{name:'Start a discussion',exact:true}).click();
  await expect(page.getByRole('heading',{name:'General post',exact:true})).toBeVisible();
  await expect(page).toHaveURL(/#\/contribute\?type=general(?:&|$)/);
  await page.getByRole('link',{name:'Community',exact:true}).last().click();
  await page.getByRole('link',{name:'Contribute',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Add a facility',exact:true})).toBeVisible();
});

for (const width of [320,390,1440]) test(`community filters, sorting and tracking work at ${width}px`, async ({page}) => {
  const mobile = width < 600;
  await page.setViewportSize({width,height:900}); await mock(page);
  const requests: URL[]=[];
  page.on('request',request => {const url=new URL(request.url());if(url.pathname==='/api/community/contributions')requests.push(url);});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => {
        document.documentElement.dataset.copiedTopicLink = value;
      } },
    });
  });
  const map='#/map?lat=45&lon=5&z=2&release_id=synthetic-release';
  await page.goto(`./#/community?map=${encodeURIComponent(map)}`);
  await expect(page.getByRole('heading',{name:'Community',level:1})).toBeVisible();
  await expect(page.locator('.filter-summary')).toHaveText('All types · All countries');
  await expect.poll(()=>requests.length).toBeGreaterThan(0);
  expect(requests.at(-1)!.searchParams.has('types')).toBe(false);
  expect(requests.at(-1)!.searchParams.has('countries')).toBe(false);
  const track=page.getByRole('link',{name:'Track a submission',exact:true});
  await expect(track).toHaveAttribute('href',`#/contribution-status?map=${encodeURIComponent(map)}`);
  await expect(track).toHaveCSS('text-decoration-line','underline');
  await expect(page.getByRole('link',{name:'Start a discussion',exact:true})).toHaveAttribute('href',`#/contribute?type=general&map=${encodeURIComponent(map)}`);
  const toggle = page.getByRole('button', { name: mobile ? /^Filter & sort/ : /^Filters/ });
  const sort = page.getByRole('combobox', { name: 'Sort by', exact: true });
  if (mobile) {
    await expect(sort).toHaveCount(0);
    await expect(track).toHaveText('Track', { useInnerText: true });
    const toolbar = await page.locator('.topic-board .toolbar').boundingBox();
    expect(toolbar!.height).toBeLessThan(62);
    const actions = await page.locator('.community-actions a').evaluateAll(links => links.map(link => link.getBoundingClientRect().height));
    expect(actions).toHaveLength(3);
    expect(Math.min(...actions)).toBeGreaterThanOrEqual(44);
  } else {
    await expect(sort).toBeVisible();
  }
  await toggle.click();
  const filters=page.getByRole('region',{name:'Community filters',exact:true});
  if (mobile) await expect(filters.getByRole('combobox', { name: 'Sort by' })).toBeVisible();
  await expect(filters.getByRole('checkbox',{name:'All types',exact:true})).toBeChecked();
  await expect(filters.getByRole('checkbox',{name:'All countries',exact:true})).toBeChecked();
  await expect(filters.getByText('Sources',{exact:true})).toHaveCount(0);
  await filters.getByRole('checkbox',{name:'New facility',exact:true}).check();
  await filters.getByRole('checkbox',{name:'Denmark',exact:true}).check();
  await filters.getByRole('checkbox',{name:'United States',exact:true}).check();
  await expect.poll(()=>requests.at(-1)?.searchParams.get('countries')).toBe('DK,US');
  expect(requests.at(-1)!.searchParams.get('types')).toBe('facility');
  if (!mobile) await filters.getByRole('button',{name:'Show results',exact:true}).click();
  await sort.selectOption('oldest');
  await expect.poll(()=>requests.at(-1)?.searchParams.get('sort')).toBe('oldest');
  expect(requests.at(-1)!.searchParams.has('before')).toBe(false);
  if (!mobile) await toggle.click();
  await filters.getByRole('button',{name:'Clear filters',exact:true}).click();
  await expect(page.locator('.filter-summary')).toHaveText('All types · All countries');
  await filters.getByRole('button',{name:'Close filters',exact:true}).click();
  await expect(toggle).toBeFocused();
  if (mobile) await expect(sort).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

  const topic = page.getByRole('link', { name: publication.title, exact: true });
  await expect(topic).toHaveAttribute('href', `#/community/contributions/${contributionId}?map=${encodeURIComponent(map)}`);
  await topic.click();
  await expect(page.getByRole('heading', { name: publication.title, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Copy link', exact: true }).click();
  const canonicalUrl = new URL(`#/community/contributions/${contributionId}`, page.url()).href;
  await expect(page.locator('html')).toHaveAttribute('data-copied-topic-link', canonicalUrl);
  await expect(page.getByText('Link copied', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Community', exact: true }).last().click();
  if (mobile) await toggle.click();
  await expect(sort).toHaveValue('oldest');
  expect(await sort.evaluate(element => {
    const select = element as HTMLSelectElement;
    const style = getComputedStyle(select);
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.font = style.font;
    const labelWidth = canvas.measureText(select.selectedOptions[0]!.text).width;
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    return select.clientWidth >= labelWidth + padding + 20;
  })).toBe(true);
  await expect(track).toHaveAttribute('href', `#/contribution-status?map=${encodeURIComponent(map)}`);
});

test('new facilities can be submitted and approved as standalone community posts', async ({page}) => {
  await mock(page,'facility'); await page.goto('./#/contribute');
  await expect(page.getByRole('checkbox',{name:'Post my contribution to the community board',exact:true})).toBeChecked();
  await page.getByLabel('Facility name').fill('Synthetic proposed facility');
  await page.getByLabel('Primary activity').selectOption('unclassified');
  await page.getByLabel(/I have permission/).check();
  await page.getByRole('button',{name:'Send for review',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Contribution received',exact:true})).toBeVisible();
  await page.goto('./#/contribution-review');
  await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token-not-a-real-credential');
  await page.getByRole('button',{name:'Open review queue'}).click();
  await openSubmission(page);

  await page.getByRole('button',{name:'Edit public version',exact:true}).click();await page.getByLabel('Public facility name *',{exact:true}).fill('Synthetic reviewed facility');
  await page.getByLabel(/^Review note/).fill('Synthetic scoped review.');
  await page.getByRole('checkbox',{name:/I checked this submission for privacy/}).check();await page.getByRole('checkbox',{name:/I approve this submission for public posting/}).check();await page.getByRole('button',{name:'Preview post'}).click();
  const preview=page.getByRole('article',{name:'Public contribution preview'});
  await expect(preview).toContainText('Synthetic reviewed facility');
  await expect(preview.locator('a[href*="/records/"]')).toHaveCount(0);
  await page.getByRole('button',{name:'Approve and publish contribution'}).click();
  await page.goto('./#/community');
  await expect(page.locator('.contribution-feed article')).toContainText('New facility');
  await page.getByRole('link',{name:'Synthetic proposed facility',exact:true}).click();
  await expect(page.locator('.forum-post')).toContainText('Synthetic reviewed facility');
  await expect(page.locator('.forum-post a[href*="/records/"]')).toHaveCount(0);
});

test('facility contribution count is ready before opening the record', async ({page}) => {
  await mock(page);
  let finishRequest!: () => void;
  const responseReady = new Promise<void>(resolve => { finishRequest = resolve; });
  const requests: URL[] = [];
  await page.route('**/api/community/contributions?*', async route => {
    requests.push(new URL(route.request().url()));
    await responseReady;
    await route.fulfill({json:{contributions:[{...publication,kind:'evidence'}],next_cursor:'synthetic-cursor',total_count:12}});
  });
  await page.goto(`./#/records/${id}?profile=official&release_id=${release}`);
  try {
    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0].searchParams.get('facility_id')).toBe(id);
    expect(requests[0].searchParams.get('release_id')).toBe(release);
    await expect(page.locator('.record-title')).toHaveCount(0);
  } finally {
    finishRequest();
  }
  const tab = page.getByRole('tab',{name:'Contributions (12)',exact:true});
  await tab.click();
  await expect(page.getByRole('tabpanel',{name:'Contributions (12)',exact:true}).getByRole('link',{name:publication.title})).toBeVisible();
  await expect(page.getByText('Loading contributions…',{exact:true})).toHaveCount(0);
  await page.getByRole('tab',{name:'Location',exact:true}).click();
  await tab.click();
  await expect(tab.locator('.has-contributions')).toBeVisible();
  expect(requests).toHaveLength(1);
});

test('facility evidence link submits for review and approved evidence appears in both feeds', async ({page}) => {
  await mock(page, 'evidence', true);
  const recordUrl = `./#/records/${id}?profile=official&release_id=${release}`;
  await page.goto(recordUrl);
  const emptyTab = page.getByRole('tab',{name:'Contributions (0)',exact:true});
  await emptyTab.click();
  await expect(emptyTab.locator('.has-contributions')).toHaveCount(0);
  await page.getByRole('link',{name:'contribute here',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Add evidence',exact:true})).toBeVisible();
  await expect(page.getByText('Synthetic facility',{exact:true})).toBeVisible();
  await page.getByLabel(/^Contribution title/).fill(publication.title);
  await page.getByLabel(/^What did you find/).fill(publication.body);
  await page.getByLabel(/^Source link/).fill(publication.source_urls[0]);
  await page.getByLabel(/I have permission/).check();
  await page.getByRole('button',{name:'Send for review',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Contribution received',exact:true})).toBeVisible();

  await page.goto('./#/community');
  await expect(page.getByText('No approved contributions yet.',{exact:true})).toBeVisible();
  await page.goto('./#/contribution-review');
  await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token-not-a-real-credential');
  await page.getByRole('button',{name:'Open review queue'}).click();
  await openSubmission(page);
  await page.getByLabel(/^Review note/).fill('Synthetic scoped review.');
  await page.getByRole('checkbox',{name:/I checked this submission for privacy/}).check();
  await page.getByRole('checkbox',{name:/I approve this submission for public posting/}).check();
  await page.getByRole('button',{name:'Preview post'}).click();
  await page.getByRole('button',{name:'Approve and publish contribution'}).click();
  await expect(page.getByText('Published to Community. The approved post is now public.',{exact:true})).toBeVisible();

  await page.goto(recordUrl);
  await page.getByRole('tab',{name:'Contributions (1)',exact:true}).click();
  await expect(page.getByRole('link',{name:publication.title,exact:true})).toBeVisible();
  await page.getByRole('navigation',{name:'Primary'}).getByRole('link',{name:'Community',exact:true}).click();
  await expect(page.getByRole('link',{name:publication.title,exact:true})).toBeVisible();
});

test('moderator must preview and approve a scoped public version', async ({page}) => {
  await mock(page); await page.goto('./#/contribution-review');
  await page.getByLabel('Operator token',{exact:true}).fill('synthetic-operator-token-not-a-real-credential');
  await page.getByRole('button',{name:'Open review queue'}).click();
  await openSubmission(page);

  await expect(page.getByRole('button',{name:'Approve and publish contribution'})).toHaveCount(0);
  await page.getByLabel(/^Review note/).fill('Synthetic scoped review.');
  await page.getByRole('checkbox',{name:/I checked this submission for privacy/}).check();await page.getByRole('checkbox',{name:/I approve this submission for public posting/}).check();await page.getByRole('button',{name:'Preview post'}).click();
  await expect(page.getByRole('article',{name:'Public contribution preview'})).not.toContainText('SYNTHETIC PRIVATE NOTE');
  await page.getByRole('button',{name:'Approve and publish contribution'}).click();
  await expect(page.getByText('Published to Community. The approved post is now public.',{exact:true})).toBeVisible();
});
