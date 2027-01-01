import { test, expect, type Page } from '@playwright/test';

const syntheticRelease = 'synthetic-landing-release';
const exampleId = '550e8400-e29b-41d4-a716-446655440012';
const anotherId = '550e8400-e29b-41d4-a716-446655440013';
const observed = '2026-01-01T00:00:00Z';
const detailMeta = { profile: 'official', release_id: syntheticRelease, ruleset_version: 'synthetic-rules', release_created_at: observed };
const example = { facility_id: exampleId, canonical_name: 'Synthetic facility', city: 'Example city', country_code: 'US',
  category: 'slaughter', source_type: 'official', publication_profile: 'official', factual_review_status: 'reviewed',
  privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null, publication_warning: null,
  display_precision: 'source_reported', latitude: 45, longitude: 5, first_observed_at: null, last_observed_at: observed,
  observation_count: 1, lifecycle_status: 'active_observed', provenance_source_id: 'us.aphis', provenance_source: null,
  provenance_source_name: 'Synthetic source', provenance_source_url: 'https://example.test/source', provenance_retrieved_at: observed,
  source_rights_status: 'cleared', release_id: syntheticRelease, release_ruleset_version: 'synthetic-rules' };
async function installLandingSummary(page: Page) {
  await page.route('**/health/live', route => route.fulfill({ json: { application_version: '2.0.0' } }));
  await page.route(url => url.pathname === '/' || url.pathname === '/v2-preview/', async route => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    const response = await route.fetch();
    const html = await response.text();
    const bootstrap = {
      releaseId: syntheticRelease,
      facilities: [
        { id: exampleId, name: 'Synthetic facility', category: 'slaughter', city: 'Example city', country: 'US', latitude: 45, longitude: 5, precision: 'source_reported' },
        { id: anotherId, name: 'Another synthetic facility', category: 'research_and_animal_use', city: 'Example town', country: 'US', latitude: 46, longitude: 6, precision: 'approximate' },
      ],
    };
    const data = '<script type="application/json" id="uec-featured-facilities">' + JSON.stringify(bootstrap) + '</script>';
    return route.fulfill({ response, body: html.replace('<!-- uec-featured-facilities -->', data) });
  });
  await page.route(`**/api/v2/locations/${exampleId}?**`, route => {
    const release_id = new URL(route.request().url()).searchParams.get('release_id') ?? syntheticRelease;
    return route.fulfill({ json: { api_version: 'v2', data: { ...example, release_id }, meta: { ...detailMeta, release_id } } });
  });
  await page.route(`**/api/v2/locations/${exampleId}/aphis-report-links?**`, route => {
    const params = new URL(route.request().url()).searchParams;
    const release_id = params.get('release_id') ?? syntheticRelease;
    const kind = params.get('kind');
    const annual = kind === 'annual_reports';
    return route.fulfill({ json: { api_version: 'v2', data: [{
      reference_id: '550e8400-e29b-41d4-a716-446655440090',
      source_id: annual ? 'us.aphis.annual-reports' : 'us.inspections', evidence_type: kind,
      event_date: annual ? null : '2025-02-03', event_period: annual ? '2025' : null,
      source_url: annual ? 'https://direct.aphis.usda.gov/awa/research-facility-report/annual-summary' : 'https://direct.aphis.usda.gov/awa/search/inspection-reports',
      report_url: null, column_e_url: null, reference_origin: 'release_approved_evidence', match_method: 'exact_source_identifier',
    }], meta: { profile: detailMeta.profile, ruleset_version: detailMeta.ruleset_version, release_id, kind, limit: Number(params.get('limit')), next_cursor: null, public_projection: true } } });
  });
  await page.route('**/api/v2/graph/connections?**', route => {
    const release_id = new URL(route.request().url()).searchParams.get('release_id') ?? syntheticRelease;
    const endpoint = (entity_type: string, entity_id: string, display_name: string) => ({ entity_type, entity_id, display_name, source_id: 'us.aphis', identifier_type: 'synthetic', source_identifier: entity_id });
    return route.fulfill({ json: { api_version: 'v2-graph-v1', data: [{
      connection_edge_id: '550e8400-e29b-41d4-a716-446655440050',
      from: endpoint('facility', exampleId, 'Synthetic facility'),
      to: endpoint('organization', '550e8400-e29b-41d4-a716-446655440051', 'Synthetic organization'),
      relationship_type: 'source_assertion', connection_type: 'exact', confidence: 1, confidence_band: 'exact', match_method: 'exact_source_identifier',
      signals: {}, contradictions: [], provenance: { source_ids: ['us.aphis'], observed_at: observed, release_id },
      source_references: [{ source_id: 'us.aphis' }], observed_at: observed, computed_at: observed, ruleset: 'synthetic-rules',
      conflicting: false, publication_warning: 'Synthetic connection fixture', disclaimer: 'Synthetic evidence only',
    }], meta: { ...detailMeta, release_id, limit: 20, page_max: 100, next_cursor: null, public_projection: true } } });
  });
  await page.route('https://server.arcgisonline.com/**', route => route.abort());
  await page.route('**/api/v2/releases/manifest?**', route => route.fulfill({ json: { api_version: 'v2', data: { profile: 'official', release_id: new URL(route.request().url()).searchParams.get('release_id') ?? syntheticRelease, manifest: {}, manifest_sha256: 'a'.repeat(64), suppression_generation: 1 } } }));
  await page.route('**/api/v2/discovery/facets?**', route => {
    const params=new URL(route.request().url()).searchParams,precision=params.get('display_precision');
    const dimensions=precision ? {display_precision:[{value:precision,count:precision==='source_reported'?8000:2005}],country_code:precision==='source_reported'?[{value:'DK',count:5000},{value:'US',count:3000}]:[{value:'US',count:2000},{value:'DK',count:5}]} : {display_precision:[{value:'source_reported',count:8000},{value:'approximate',count:2005},{value:'unmapped',count:2340}],source_id:[{value:'synthetic-a',count:5000},{value:'synthetic-b',count:4000},{value:'synthetic-c',count:3345}]};
    return route.fulfill({json:{api_version:'v2',meta:{profile:'official',release_id:params.get('release_id')??syntheticRelease,ruleset_version:'synthetic-rules',release_created_at:'2026-01-01T00:00:00Z',coverage_scope:'Synthetic public records',count_semantics:'Synthetic records',filters:precision?{display_precision:precision}:{}},dimensions}});
  });
}
test.beforeEach(async ({ page }) => installLandingSummary(page));
const onlyLandingRequests = (requests: readonly string[]) => requests.every(url =>
  ['/api/v2/releases/manifest', '/api/v2/discovery/facets'].includes(new URL(url).pathname));

test('landing shows a source-backed satellite example without loading the interactive map', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url()); });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('See the system animals live and die in.Follow the evidence.');
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link')).toHaveText(['Map', 'Community', 'About', 'Data']);
  await expect(page.locator('.masthead nav [aria-current]')).toHaveCount(0);
  await expect(page.locator('.hero-photo')).toHaveCount(0);
  const heroExample = page.locator('.hero-example');
  await expect(heroExample).toBeVisible();
  await expect(page.locator('.landing-page')).toHaveCSS('color-scheme', 'dark');
  await expect(heroExample.locator('figcaption')).toHaveCSS('color-scheme', 'light');
  const record = heroExample.getByRole('link', { name: 'View example record', exact: true });
  await expect(record).toBeVisible();
  // Synthetic/unknown identities must never inherit a real facility's story.
  await expect(heroExample.locator('.example-summary')).toHaveCount(0);
  const firstRecord = await record.getAttribute('href');
  expect(firstRecord).toContain('release_id=' + syntheticRelease);
  await heroExample.getByRole('button', { name: 'Next facility', exact: true }).click();
  await expect(record).not.toHaveAttribute('href', firstRecord!);
  await expect(heroExample.getByText('Approximate location', { exact: true })).toBeVisible();
  await expect(heroExample.getByLabel('Approximate road map preview')).toBeVisible();
  await expect(heroExample).not.toContainText('Source-provided coordinates');
  await expect(page.getByRole('heading', { name: 'What the map covers', exact: true })).toBeVisible();
  const collage = page.getByRole('img', { name: /^Individual facility pins/ });
  await expect(collage).toBeVisible();
  expect(await collage.evaluate(el => Boolean(
    el.compareDocumentPosition(document.querySelector('#discovery-title')!) & Node.DOCUMENT_POSITION_FOLLOWING
  ))).toBe(true);
  await expect(page.getByRole('heading', { name: 'Why we built this', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Why we built this' })).toContainText('We believe this accepted suffering is one of the deepest moral failures of our time.');
  await expect(page.getByRole('heading', { name: 'Public records. Traceable evidence. Clear limits.', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Help make the picture clearer.', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'New here? Learn how to use the site.', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Source code', exact: true })).toHaveCount(0);
  await expect(page.getByText('The South America panel shows municipality references.', { exact: true })).toHaveCount(0);
  const footer = page.getByRole('contentinfo', { name: 'Project information', exact: true });
  await expect(footer).toHaveCount(1);
  await expect(footer).toContainText('An independent, open-source, ad-free project.');
  for (const [name, href] of [
    ['Contact', 'mailto:untileverycageproject@protonmail.com'],
    ['GitHub', 'https://github.com/eliperez-dev/UntilEveryCage'],
    ['Discord', 'https://discord.gg/wbdTHzAZ4b'],
    ['Support the project', 'https://ko-fi.com/untileverycageisempty'],
    ['Vegan resources', 'https://linktr.ee/veganresource'],
    ['AGPLv3 or later', 'https://www.gnu.org/licenses/agpl-3.0.html'],
    ['ADAPTT', 'https://www.adaptt.org/'],
    ['Final Nail', 'https://finalnail.com/'],
  ]) await expect(footer.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
  await expect(footer.getByRole('link', { name: 'Data reuse terms', exact: true })).toHaveAttribute('href', /#\/database\/downloads\?focus=terms/);
  await expect(footer.getByLabel('Application version')).toHaveText('v2.0.0');
  await expect(page.getByRole('heading', { name: 'What a record shows', exact: true })).toHaveCount(0);
  await expect(page.locator('.record-showcase, .scale-section, .scale-story')).toHaveCount(0);
  await expect(page.locator('.maplibregl-map:not(.hero-example .maplibregl-map)')).toHaveCount(0);
  expect(onlyLandingRequests(apiRequests)).toBe(true);
  await expect(page.locator('.motion-toggle')).toHaveCount(0);
  await page.getByRole('link', { name: 'Open the map', exact: true }).first().click();
  await expect.poll(() => new URL(page.url()).hash.split('?')[0]).toBe('#/map');
  await expect(page.locator('.landing-page')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('See the system animals live and die in.Follow the evidence.');
});

test('landing supports narrow screens, keyboard entry and reduced motion', async ({ page, browserName }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.hero-photo')).toHaveCount(0);
  await expect(page.locator('.hero-example')).toBeVisible();
  const footer = page.getByRole('contentinfo', { name: 'Project information', exact: true });
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByRole('link', { name: 'Vegan resources', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('.motion-toggle')).toHaveCount(0);
  // WebKit's default Tab policy omits links, even in plain HTML. Exercise the
  // skip action explicitly there, and retain the Tab-order check in Chromium.
  if (browserName === 'webkit') await page.getByRole('link', { name: 'Skip to content' }).focus();
  else await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  expect(new URL(page.url()).hash).toBe('');
  for (const link of ['Map', 'Data', 'Community', 'About']) await expect(page.getByRole('navigation').getByRole('link', { name: link, exact: true })).toBeVisible();
});

// Retain the browser test for when the record showcase has a public home again.
test.skip('landing showcases a stable public record with working evidence tabs and no record navigation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const details: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === `/api/v2/locations/${exampleId}`) details.push(url.searchParams.get('release_id') ?? '');
  });
  await page.goto('./');
  const showcase = page.getByRole('region', { name: 'What a record shows' });
  await showcase.scrollIntoViewIfNeeded();
  await expect(showcase.getByRole('heading', { level: 3, name: 'Synthetic facility', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Until Every Cage');
  await expect(showcase.getByRole('navigation', { name: 'Record navigation' })).toHaveCount(0);
  await expect(showcase.getByRole('tab', { name: 'Source', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(showcase.getByRole('link', { name: 'Open source', exact: true })).toHaveAttribute('href', 'https://example.test/source');
  await showcase.getByRole('tab', { name: 'Location', exact: true }).click();
  await expect(showcase.getByRole('tabpanel', { name: 'Location', exact: true })).toContainText('Example city');
  await showcase.getByRole('tab', { name: 'Classification', exact: true }).click();
  await expect(showcase.getByRole('tabpanel', { name: 'Classification', exact: true })).toBeVisible();
  await showcase.getByRole('tab', { name: 'Reports', exact: true }).click();
  await expect(showcase.getByText('Annual report · FY2025', { exact: true })).toBeVisible();
  await expect(showcase.getByText('Inspection · 2025-02-03', { exact: true })).toBeVisible();
  await showcase.getByRole('tab', { name: 'Connections', exact: true }).click();
  await expect(showcase.getByText('Synthetic organization', { exact: true })).toBeVisible();
  await page.locator('.hero-example').getByRole('button', { name: 'Next facility', exact: true }).click();
  await expect(showcase.getByRole('heading', { level: 3, name: 'Synthetic facility', exact: true })).toBeVisible();
  expect(details).toEqual([syntheticRelease]);
  expect(await page.evaluate(key => localStorage.getItem(key), `uec-detached-record-history:${syntheticRelease}`)).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('saved Spanish choice applies to the landing and shared header', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('uec-language', 'es'));
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('./#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Conoce el sistema en el que los animales viven y mueren.Sigue las pruebas.');
  await expect(page.getByRole('link', { name: 'Abrir el mapa', exact: true }).first()).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await expect(nav.getByRole('link')).toHaveText(['Mapa', 'Comunidad', 'Acerca de', 'Datos']);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const link of await nav.getByRole('link').all()) {
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(24);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  }
  await page.getByRole('button', { name: 'Idioma', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Idioma', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Idioma', exact: true })).toBeFocused();
});

test('landing shared navigation preserves map context without loading map data', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url()); });
  await page.goto('./#/?lat=52&lon=5&z=6&release_id=synthetic-landing-context');
  const mapHref = '#/map?lat=52&lon=5&z=6&release_id=synthetic-landing-context';
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('link', { name: 'Map', exact: true })).toHaveAttribute('href', mapHref);
  await expect(nav.getByRole('link', { name: 'Data', exact: true })).toHaveAttribute('href', `#/database/downloads?map=${encodeURIComponent(mapHref)}`);
  await expect(nav.getByRole('link', { name: 'Community', exact: true })).toHaveAttribute('href', `#/community?map=${encodeURIComponent(mapHref)}`);
  await expect(page.locator('.hero-guide').getByRole('link')).toHaveAttribute('href', `#/about?tab=how-to-use&map=${encodeURIComponent(mapHref)}`);
  await expect(page.getByRole('link', { name: 'How to contribute', exact: true })).toHaveAttribute('href', `#/about?tab=contribute&map=${encodeURIComponent(mapHref)}`);
  await expect(page.getByRole('link', { name: 'Open the map', exact: true }).first()).toHaveAttribute('href', mapHref);
  await expect(page.locator('.maplibregl-map:not(.hero-example .maplibregl-map)')).toHaveCount(0);
  expect(onlyLandingRequests(apiRequests)).toBe(true);
});

test('landing guide links open the matching About sections', async ({ page }) => {
  await page.goto('./?lang=en#/');
  await page.locator('.hero-guide').getByRole('link').click();
  await expect(page.locator('.about-tabs [aria-current="page"]')).toHaveText('How to use');
  await expect(page.getByRole('heading', { name: 'How to use the map', exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'How to contribute', exact: true }).click();
  await expect(page.locator('.about-tabs [aria-current="page"]')).toHaveText('Contribute');
  await expect(page.getByRole('heading', { name: 'Where we’re heading', exact: true })).toBeAttached();
});

test('landing shows release-scoped totals and category shortcuts without fetching the full facility list or requesting device location', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__locationRequests = 0; Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition() { (window as any).__locationRequests += 1; } }, configurable: true }); });
  const requests: string[] = []; page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()); });
  await page.goto('./#/?lat=12&lon=3&z=5&release_id=synthetic-selected-release');
  await expect(page.getByRole('heading', { name: 'What the map covers', exact: true })).toBeVisible();
  await expect(page.getByText('Coverage varies by place and activity. Some records have no map location.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'How to read the map', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Find locations near me', exact: true })).toHaveCount(0);
  await expect(page.locator('.release-totals dd')).toHaveText(['12,345', '10,005', '3', '2']);
  const links = page.getByRole('navigation', { name: 'Explore by activity' }).getByRole('link');
  await expect(links).toHaveCount(6);
  const href = await links.filter({ hasText: 'Processing' }).getAttribute('href');
  const params = new URLSearchParams(href!.split('?')[1]);
  expect(params.get('release_id')).toBe('synthetic-selected-release'); expect(params.get('category')).toBe('processing_and_preparation'); expect(params.get('list')).toBe('open'); expect(params.get('lat')).toBe('12');
  expect(await page.evaluate(() => (window as any).__locationRequests)).toBe(0);
  expect(onlyLandingRequests(requests)).toBe(true);
  if(process.env.UEC_AREA_CAPTURE_DIR){await page.locator('.discovery').screenshot({path:`${process.env.UEC_AREA_CAPTURE_DIR}/landing-totals-desktop.png`});await page.setViewportSize({width:320,height:760});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.locator('.release-totals').screenshot({path:`${process.env.UEC_AREA_CAPTURE_DIR}/landing-totals-mobile.png`});}
});

test('landing aggregate failure offers retry without removing map entry', async ({ page }) => {
  let failed = true;
  await page.route('**/api/v2/discovery/facets?**', async route => { if (failed) await route.fulfill({ status: 503, json: {} }); else await route.fallback(); });
  await page.goto('./'); await expect(page.getByText('Release totals are unavailable.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the map', exact: true }).first()).toBeVisible();
  failed = false; await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.locator('.release-totals dd')).toHaveText(['12,345', '10,005', '3', '2']);
});

test('coverage keeps labels visible while loading and About uses the newest release', async ({ page }) => {
  let finishRequest!: () => void;
  let pending: Promise<void>;
  const newest = 'release-2031-01-12';
  const older = 'release-2030-12-08';
  await page.route('**/api/v2/discovery/facets?**', async route => {
    await pending;
    const release = new URL(route.request().url()).searchParams.get('release_id') ?? newest;
    await route.fulfill({ json: {
      api_version: 'v2',
      meta: { ...detailMeta, release_id: release, manifest_sha256: 'a'.repeat(64), suppression_generation: 1,
        coverage_scope: 'Synthetic coverage', count_semantics: 'Synthetic records', filters: {} },
      dimensions: { display_precision: [{ value: 'source_reported', count: 3 }],
        source_id: [{ value: 'synthetic-source', count: 3 }], mapped_country_code: [{ value: 'US', count: 3 }] },
    } });
  });
  for (const route of [`./#/?release_id=${older}`, `./#/about?map=${encodeURIComponent(`#/map?release_id=${older}`)}`]) {
    pending = new Promise(resolve => { finishRequest = resolve; });
    try {
      await page.goto(route);
      await expect(page.locator('.release-totals dt')).toHaveText(['Records in this release', 'Facilities mapped', 'Public sources', 'Countries mapped']);
      await expect(page.locator('.release-totals dd')).toHaveText(Array(4).fill('Loading…'));
      const isAbout = route.includes('#/about');
      await expect(page.getByRole('heading', { name: 'What the map covers' })).toHaveCount(isAbout ? 0 : 1);
      await expect(page.getByRole('navigation', { name: 'Explore by activity' }).getByRole('link')).toHaveCount(isAbout ? 0 : 6);
    } finally {
      finishRequest();
    }
    await expect(page.locator('.release-totals dd')).toHaveText(['3', '3', '1', '1']);
  }
  await page.locator('.about-tabs').getByRole('link', { name: 'FAQ', exact: true }).click();
  const releaseAnswer = page.locator('.faq-page details').filter({ has: page.locator('summary').filter({ hasText: /^How current are the records\?$/ }) });
  await releaseAnswer.locator('summary').click();
  const release = releaseAnswer.locator('time');
  await expect(release).toHaveAttribute('datetime', '2031-01-12');
  await expect(release).toHaveText('1/12/31');
});

test('capped or unavailable mapped-country facets preserve other totals and never show a false country count',async({page})=>{
  let fail=true;
  await page.route('**/api/v2/discovery/facets?**',async route=>{
    const params=new URL(route.request().url()).searchParams,precision=params.get('display_precision');if(!precision)return route.fallback();
    if(fail)return route.fulfill({status:503,json:{}});
    return route.fulfill({json:{api_version:'v2',meta:{profile:'official',release_id:params.get('release_id'),ruleset_version:'synthetic-rules',release_created_at:'2026-01-01T00:00:00Z',coverage_scope:'Synthetic',count_semantics:'Synthetic records',filters:{display_precision:precision}},dimensions:{display_precision:[{value:precision,count:precision==='source_reported'?8000:2005}],country_code:[{value:'DK',count:1}]}}});
  });
  await page.goto('./');await expect(page.locator('.release-totals dd')).toHaveText(['12,345','10,005','3','Unavailable']);
  fail=false;await page.reload();await expect(page.locator('.release-totals dd')).toHaveText(['12,345','10,005','3','Unavailable']);
  await expect(page.getByRole('link',{name:'Open the map',exact:true}).first()).toBeVisible();
});
