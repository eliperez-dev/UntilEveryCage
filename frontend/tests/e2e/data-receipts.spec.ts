import { expect, test, type Page } from '@playwright/test';
const id = '18c6ef3a-28cd-4c8e-a9bb-3951f45f210d';
const second = '27d7ef4b-39de-4d9f-bacc-4062f560321e';
const third = '38e8af5c-40ef-4e0a-adbd-5173f671432f';
const publicWire = {facility_id:id,canonical_name:'Synthetic public record',city:'Synthetic locality',country_code:'DK',category:'Synthetic activity',source_type:'official',publication_profile:'official',factual_review_status:'reviewed',privacy_screening_status:'passed',project_approval:'approved',reviewer_role:null,publication_warning:null,display_precision:'unmapped',latitude:null,longitude:null,first_observed_at:null,last_observed_at:'2026-01-01T00:00:00Z',observation_count:1,lifecycle_status:'active_observed',provenance_source_id:'synthetic.source',provenance_source:null,provenance_source_name:'Synthetic public authority',provenance_source_url:'https://example.test/source',provenance_retrieved_at:'2026-01-01T00:00:00Z',source_rights_status:'cleared',release_id:'synthetic-release',release_ruleset_version:'synthetic-rules'};
async function isolate(page: Page, publicShell = false) {
  await page.route('**/*', route => { const url = new URL(route.request().url()); return url.protocol.startsWith('http') && !['localhost','127.0.0.1'].includes(url.hostname) ? route.abort() : route.fallback(); });
  await page.route('**/api/**', route => new URL(route.request().url()).pathname.startsWith('/api/') ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ api_version:'v2', data:[], meta:{ release_id:null, profile:'official', coverage_note:'No public release.' } }) }) : route.fallback());
  await page.route('**/dev/real-preview/**', route => route.fulfill({ contentType:'application/json', body:JSON.stringify({ api_version:'real-preview-v1', data:[], meta:{private_preview:true,next_cursor:null} }) }));
  if (publicShell) await page.route('**/v2-preview/', async route => { const response = await route.fetch(); await route.fulfill({ response, body:(await response.text()).replace(/<meta name="uec-local-data-mode" content="real-preview">/g,'') }); });
}
const candidate = (candidate_id = id) => ({ candidate_id, source_id:'synthetic.source', location_class:'unmapped_private_observation', display_precision:'city_postal_coarse', country_code:'DK', city:'Synthetic locality', postal_code:null, latitude:null, longitude:null, coordinate_precision:null, coordinate_review_status:'pending_human_privacy_review', factual_review_status:'not_reviewed', privacy_screening_status:'pending', project_approval:false, publication_status:'not_published', preview_label:'Private development preview — not publication-approved', display_name:candidate_id === id ? 'Synthetic first record' : 'Synthetic next record', activity_label:'Synthetic activity', source_name:'Synthetic authority' });

test('direct API and About destinations preserve safe map context and section aliases', async ({ page }) => {
  await isolate(page); await page.goto('./#/about?map=%23%2Fmap%3Flat%3D44.5%26lon%3D8.1%26z%3D5%26release_id%3Drelease-2026-10');
  await expect(page.getByRole('button',{name:'Account menu'})).toHaveCount(0);
  await expect(page.locator('.about-intro').getByRole('link', { name: 'Our code is fully open source' })).toBeVisible();
  for (const [name, count] of [['How to use', 4], ['Reports', 2]] as const) {
    await page.locator('.about-tabs').getByRole('link', { name, exact: true }).click();
    const guideImages = page.locator('.about-guide').getByRole('img');
    await expect(guideImages).toHaveCount(count);
    for (const picture of await guideImages.all()) {
      await picture.scrollIntoViewIfNeeded();
      await expect.poll(() => picture.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
    }
  }
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('link')).toHaveText(['Map','Community','About','Data']);
  await nav.getByRole('link',{name:'Data',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Data',exact:true})).toBeVisible();
  expect(new URL(page.url()).hash).toContain('map=%23%2Fmap%3Flat%3D44.5%26lon%3D8.1%26z%3D5%26release_id%3Drelease-2026-10');
  await page.goto('./#/about/faq');
  await expect(page.getByRole('heading',{name:'FAQ',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Technology',exact:true})).toBeVisible();
});

test('private Database category filtering reaches the repository and resets paging and selection', async ({ page }) => {
  await isolate(page); const urls: URL[] = [];
  await page.route('**/dev/real-preview/locations?**', async route => { const url = new URL(route.request().url()); urls.push(url); const filtered = url.searchParams.has('category_keys'); const paged = url.searchParams.has('cursor'); await route.fulfill({ contentType:'application/json', body:JSON.stringify({ api_version:'real-preview-v1', data:[candidate(paged ? second : id)], meta:{private_preview:true,next_cursor:filtered || paged ? null : 'synthetic-next-page'} }) }); });
  await page.goto('./#/database?f1a=field');
  await expect(page.getByRole('heading',{name:'Browse records'})).toBeVisible();
  await expect(page.getByRole('columnheader')).toHaveText(['Name','Activity','Place','Source','Location precision']);
  await expect(page.getByRole('complementary',{name:'Selected record'})).toHaveCount(0);
  await page.getByRole('button',{name:'Synthetic first record',exact:true}).click();
  await expect(page.getByRole('complementary',{name:'Selected record'})).toBeVisible();
  await page.getByRole('button',{name:'Load more',exact:true}).click();
  await expect(page.getByText('2 records loaded',{exact:true})).toBeVisible();
  expect(urls.at(-1)!.searchParams.get('cursor')).toBe('synthetic-next-page');
  await page.getByRole('checkbox',{name:'Slaughter',exact:true}).check();
  await expect(page.getByText('1 record loaded',{exact:true})).toBeVisible();
  expect(urls.at(-1)!.searchParams.get('category_keys')).toBe('slaughter');
  expect(urls.at(-1)!.searchParams.has('cursor')).toBe(false);
  await expect(page.getByRole('complementary',{name:'Selected record'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Synthetic first record',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Slaughter',exact:true})).not.toBeChecked();
  expect(urls.at(-1)!.searchParams.has('category_keys')).toBe(false);
  await page.setViewportSize({width:375,height:844});
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button',{name:'Synthetic first record',exact:true})).toBeVisible();
});

test('retired public Database entries stay within public map routes', async ({ page }) => {
  await isolate(page,true);
  let privateReads = 0;
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/dev/')) privateReads++; });
  await page.goto('./#/database');
  await expect.poll(() => new URL(page.url()).hash.split('?')[0]).toBe('#/map');
  await expect(page.getByRole('complementary', { name:'Search, filters, and results' })).toBeVisible();
  await expect(page.locator('.public-database')).toHaveCount(0);
  expect(privateReads).toBe(0);
});

test('public record navigation reads the selected release and unavailable records stay empty', async ({ page }) => {
  await isolate(page,true); const reads: URL[] = [];
  const wire = publicWire;
  await page.route('**/api/v2/locations?**',route => route.fulfill({contentType:'application/json',body:JSON.stringify({api_version:'v2',data:[wire],meta:{release_id:'synthetic-release',ruleset_version:'synthetic-rules',profile:'official',next_cursor:null,coverage_note:'Synthetic release only.'}})}));
  await page.route(`**/api/v2/locations/${id}?**`,route => { reads.push(new URL(route.request().url())); return route.fulfill({contentType:'application/json',body:JSON.stringify({api_version:'v2',data:wire,meta:{release_id:'synthetic-release',ruleset_version:'synthetic-rules',profile:'official',release_created_at:'2026-01-01T00:00:00Z'}})}); });
  const mapContext = '#/map?lat=44.5&lon=8.1&z=5&pitch=32&bearing=-12&basemap=satellite&list=open&category=slaughter&country=DK&release_id=synthetic-release';
  await page.goto(`./#/records/${id}?release_id=synthetic-release&map=${encodeURIComponent(mapContext)}`);
  await expect(page.getByRole('region',{name:'Public record'}).getByRole('heading',{name:/Synthetic public record/})).toBeVisible();
  expect(reads[0]!.searchParams.get('release_id')).toBe('synthetic-release'); expect(reads[0]!.searchParams.get('profile')).toBe('official');
  expect(new URL(page.url()).hash).toContain(encodeURIComponent(mapContext));
  await expect(page.getByRole('tabpanel', {name:'Location',exact:true}).getByText('Unmapped · no public point',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Open in Map',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Copy facility link',exact:true})).toHaveCount(0);
  const backToMap = page.getByRole('link', {name:'Back to map',exact:true});
  const backHref = await backToMap.getAttribute('href') ?? '';
  const backParams = new URLSearchParams(backHref.split('?')[1]);
  for (const [key, value] of new URLSearchParams(mapContext.split('?')[1])) expect(backParams.get(key)).toBe(value);
  expect(backParams.get('selected')).toBe(id);
  await backToMap.click();
  await expect(page).toHaveURL(url => url.hash.startsWith('#/map?') && new URLSearchParams(url.hash.split('?')[1]).get('selected') === id);

  const mappedWire = {...publicWire, facility_id:second, display_precision:'exact', latitude:55.7, longitude:12.5};
  await page.route(`**/api/v2/locations/${second}?**`,route => route.fulfill({contentType:'application/json',body:JSON.stringify({api_version:'v2',data:mappedWire,meta:{release_id:'synthetic-release',ruleset_version:'synthetic-rules',profile:'official',release_created_at:'2026-01-01T00:00:00Z'}})}));
  await page.goto(`./#/records/${second}?profile=official&release_id=synthetic-release&map=${encodeURIComponent(mapContext)}`);
  await expect(page.getByRole('region',{name:'Public record'}).getByRole('heading',{name:/Synthetic public record/})).toBeVisible();
  const openInMap = page.getByRole('link',{name:'Open in Map',exact:true});
  await expect(openInMap).toBeVisible();
  const openHref = await openInMap.getAttribute('href') ?? '';
  const mapQuery = new URLSearchParams(openHref.split('?')[1]);
  expect(mapQuery.get('lat')).toBe('55.7'); expect(mapQuery.get('lon')).toBe('12.5');
  expect(mapQuery.get('z')).toBe('15'); expect(mapQuery.get('selected')).toBe(second);
  expect(mapQuery.get('release_id')).toBe('synthetic-release'); expect(mapQuery.get('basemap')).toBe('satellite');
  await openInMap.click();
  const mapRoute = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(mapRoute.get('lat')).toBe('55.7'); expect(mapRoute.get('lon')).toBe('12.5');
  expect(mapRoute.get('selected')).toBe(second); expect(mapRoute.get('release_id')).toBe('synthetic-release');
  await page.route(`**/api/v2/locations/${third}?**`,route => route.fulfill({status:404,contentType:'application/json',body:'{}'}));
  await page.goto(`./#/records/${third}?profile=official&release_id=synthetic-release`);
  await expect(page.getByRole('heading',{name:'Record unavailable',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Synthetic public record',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Copy facility link',exact:true})).toHaveCount(0);
});

test('an explicit public record stays public under the combined preview marker', async ({ page }) => {
  await isolate(page);
  await page.route('**/v2-preview/',async route => { const response = await route.fetch(); await route.fulfill({response,body:(await response.text()).replace('<head>','<head><meta name="uec-local-data-mode" content="real-preview">')}); });
  let privateReads = 0; let publicReads = 0;
  page.on('request',request => { if (new URL(request.url()).pathname.startsWith('/dev/')) privateReads += 1; });
  await page.route(`**/api/v2/locations/${id}?**`,route => { publicReads += 1; return route.fulfill({contentType:'application/json',body:JSON.stringify({api_version:'v2',data:publicWire,meta:{release_id:'synthetic-release',ruleset_version:'synthetic-rules',profile:'official',release_created_at:'2026-01-01T00:00:00Z'}})}); });
  await page.goto(`./#/records/${id}?profile=official&release_id=synthetic-release`);
  await expect(page.getByRole('heading',{name:'Synthetic public record',exact:true})).toBeVisible();
  expect(publicReads).toBe(1); expect(privateReads).toBe(0);
  await expect(page.getByText('PRIVATE DEVELOPMENT PREVIEW · NOT PUBLICATION-APPROVED',{exact:true})).toHaveCount(0);
});

test('empty public connections omit the Connections tab', async ({ page }) => {
  await isolate(page);
  await page.route(`**/api/v2/locations/${id}?**`, route => route.fulfill({ contentType:'application/json', body:JSON.stringify({ api_version:'v2', data:publicWire, meta:{ release_id:'synthetic-release', ruleset_version:'synthetic-rules', profile:'official', release_created_at:'2026-01-01T00:00:00Z' } }) }));
  await page.route('**/api/v2/graph/connections?**', route => route.fulfill({ contentType:'application/json', body:JSON.stringify({ api_version:'v2-graph-v1', data:[], meta:{ release_id:'synthetic-release', ruleset_version:'synthetic-rules', profile:'official', limit:20, page_max:100, next_cursor:null, public_projection:true } }) }));
  const emptyLookup = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v2/graph/connections');
  await page.goto(`./#/records/${id}?profile=official&release_id=synthetic-release`);
  const record = page.getByRole('region', { name: 'Public record' });
  await expect(record.getByRole('heading', { name: 'Synthetic public record' })).toBeVisible();
  await emptyLookup;
  await expect(record.getByRole('tabpanel', { name: 'Location', exact: true })).toBeVisible();
  await expect(record.getByRole('tabpanel', { name: 'Connections' })).toHaveCount(0);
  await expect(record.getByRole('tab', { name: 'Connections' })).toHaveCount(0);
});

test('Downloads scope and community warning are explicit on mobile', async ({ page, browserName }) => {
  await isolate(page,true);
  await page.setViewportSize({width:375,height:844});
  const createdAt = '2026-10-31T00:00:00Z';
  await page.route('**/api/v2/releases?**', route => {
    const profile = new URL(route.request().url()).searchParams.get('profile');
    return route.fulfill({ json: { api_version: 'v2', data: [{ release_id: 'synthetic-release', created_at: createdAt },
      ...(profile === 'official' ? [{ release_id: 'synthetic-older-release', created_at: '2026-10-18T00:00:00Z' }] : [])], meta: { profile } } });
  });
  await page.route('**/api/v2/discovery/facets?**', route => {
    const { searchParams } = new URL(route.request().url());
    return route.fulfill({ json: { api_version: 'v2', dimensions: {
      country_code: [{ value: 'DK', count: 1 }, { value: 'FR', count: 1 }], source_id: [{ value: 'synthetic.source', label: 'Synthetic authority', count: 1 }],
    }, meta: { profile: searchParams.get('profile'), release_id: searchParams.get('release_id'), ruleset_version: 'synthetic',
      release_created_at: createdAt, coverage_scope: 'synthetic', count_semantics: 'synthetic', filters: {} } } });
  });
  let resolveFirstCheck!: () => void;
  const firstCheck = new Promise<void>(resolve => { resolveFirstCheck = resolve; });
  let checkCount = 0;
  await page.route('**/api/v2/locations.csv?**', async route => {
    const { searchParams } = new URL(route.request().url());
    const availability = route.request().method() === 'HEAD' && searchParams.get('availability') === 'true';
    const matches = searchParams.get('country_code') === 'DK';
    if (availability && ++checkCount === 1) await firstCheck;
    await route.fulfill({ contentType: 'text/csv',
      body: availability ? '' : matches ? 'facility_id\nsynthetic-record\n' : 'facility_id\n',
      headers: {
        'content-disposition': 'attachment; filename="synthetic.csv"',
        'x-uec-export-profile': searchParams.get('profile') ?? '',
        'x-uec-release-id': searchParams.get('release_id') ?? '',
        'x-uec-export-has-rows': matches ? 'true' : 'false',
      },
    });
  });
  await page.goto('./#/database/downloads');
  const downloadLink = page.getByRole('link', { name: 'Download CSV' });
  const country = page.getByRole('combobox', { name: 'Country', exact: true });
  const source = page.getByRole('combobox', { name: 'Source', exact: true });
  const release = page.getByRole('combobox', { name: 'Public release', exact: true });
  await expect(downloadLink).toHaveAttribute('href', '/api/v2/locations.csv?profile=official&release_id=synthetic-release');
  await expect(country).toHaveValue('');
  await expect(source).toHaveValue('');
  await country.selectOption('DK');
  const availabilityRequest = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === '/api/v2/locations.csv' && request.method() === 'HEAD' && url.searchParams.get('availability') === 'true';
  });
  await source.selectOption('synthetic.source');
  await availabilityRequest;
  const disabledDownload = page.getByRole('button', { name: 'Download CSV' });
  await expect(page.getByText('Checking for matching records…')).toBeVisible();
  await expect(disabledDownload).toBeDisabled();
  await country.selectOption('FR');
  await expect(page.getByText('No records match these filters in this release.')).toBeVisible();
  resolveFirstCheck();
  await expect(disabledDownload).toBeDisabled();
  await country.selectOption('DK');
  const filtered = '/api/v2/locations.csv?profile=official&release_id=synthetic-release&country_code=DK&source_id=synthetic.source';
  await expect(downloadLink).toHaveAttribute('href', filtered);
  if (browserName === 'chromium') {
    const [download] = await Promise.all([page.waitForEvent('download'), downloadLink.click()]);
    expect(download.suggestedFilename()).toBe('synthetic.csv');
  }
  await release.selectOption('synthetic-older-release');
  await expect(downloadLink).toHaveAttribute('href', '/api/v2/locations.csv?profile=official&release_id=synthetic-older-release');
  await expect(country).toHaveValue('');
  await expect(source).toHaveValue('');
  await page.getByRole('combobox',{name:'Dataset',exact:true}).selectOption('community');
  await expect(page.getByText('Unreviewed community claims are not verified by Until Every Cage.',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Download CSV'})).toHaveAttribute('href','/api/v2/locations.csv?profile=community&release_id=synthetic-release');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Downloads distinguishes no release from a service failure and keeps its spec available', async ({ page }) => {
  await isolate(page,true); let responseStatus = 200;
  await page.route('**/api/v2/releases?**',route => route.fulfill({ status: responseStatus,
    json: { api_version: 'v2', data: [], meta: { profile: new URL(route.request().url()).searchParams.get('profile') } } }));
  await page.goto('./#/database/api');
  await expect(page.getByRole('link',{name:'OpenAPI specification'})).toBeVisible();
  await page.getByRole('link',{name:'Downloads',exact:true}).click();
  await expect(page.getByText('No public release is available for this dataset yet.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Download CSV',exact:true})).toBeDisabled();
  responseStatus = 503;
  await page.reload();
  await expect(page.getByText('Release availability could not be checked. Try again.',{exact:true})).toBeVisible();
  await expect(page.getByText('No public release is available for this dataset yet.',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
});

test('record details copy an ID and link and prefill correction and privacy requests', async ({ page }) => {
  await isolate(page); await page.route(`**/dev/real-preview/locations/${id}`,route => route.fulfill({contentType:'application/json',body:JSON.stringify({api_version:'real-preview-v1',data:candidate()})}));
  await page.goto(`./#/records/${id}?f1a=field`);
  await expect(page.getByRole('button',{name:'Copy record id',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Copy record link',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Suggest a correction',exact:true})).toHaveAttribute('href',new RegExp(`target=${id}`));
  await expect(page.getByRole('article').getByRole('link',{name:'Privacy or removal',exact:true})).toHaveAttribute('href',new RegExp(`target=${id}`));
});
