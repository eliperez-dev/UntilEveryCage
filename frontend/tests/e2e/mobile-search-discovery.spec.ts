import { expect, test, type Page } from '@playwright/test';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { MAP_TIPS_ENABLED, mapTipsStorageKey } from '../../src/map/mapTips';

const release = 'synthetic-mobile-discovery';
const stamp = '2026-10-18T00:00:00Z';
const frenchSource = 'fr.georisques.icpe.animal';
const categories = ['slaughter','animal_keeping_and_production','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified'];
const rows = Array.from({length:132}, (_, index) => ({
  facility_id:`550e8400-e29b-41d4-a716-${String(index).padStart(12,'0')}`,
  canonical_name:`Synthetic facility ${String(index + 1).padStart(3,'0')}`,
  category:categories[index % 6], country_code:'US', city:'Sample district',
  display_precision:index >= 130 ? 'unmapped' : index % 2 ? 'approximate' : 'source_reported',
  latitude:index >= 130 ? null : 39.2 + index % 10 / 100,
  longitude:index >= 130 ? null : -94.5 + Math.floor(index / 10) / 100,
  source_type:'official', publication_profile:'official', factual_review_status:'reviewed', privacy_screening_status:'passed',
  project_approval:'approved', reviewer_role:null, publication_warning:null, first_observed_at:null,
  last_observed_at:stamp, observation_count:1, lifecycle_status:'active_observed', provenance_source_id:`synthetic-source-${index % 2}`,
  provenance_source:null, provenance_source_name:'Example register', provenance_source_url:'https://example.test/register',
  provenance_retrieved_at:stamp, source_rights_status:'cleared', release_id:release, release_ruleset_version:'synthetic-rules',
  taxonomy_display_category:categories[index % 6], taxonomy_primary_categories:[categories[index % 6]], taxonomy_leaf_activities:[], taxonomy_assignments:[],
}));

async function install(page:Page, busyOnceFor?: string, inlineMask?: 'current' | 'stale' | 'deferred') {
  await page.route('https://**/*', route => process.env.UEC_MOBILE_CAPTURE_DIR && /^https:\/\/(?:tile\.openstreetmap\.org|server\.arcgisonline\.com)\//.test(route.request().url()) ? route.continue() : route.abort());
  const identity = {profile:'official',release_id:release,manifest_sha256:'a'.repeat(64),suppression_generation:1};
  const meta = {profile:'official',release_id:release,ruleset_version:'synthetic-rules',release_created_at:stamp};
  const calls:{path:string;method:string;params:Record<string,string>}[] = [];
  const municipalityCalls:typeof calls = [];
  await page.route('**/api/v2/**', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const params = Object.fromEntries(url.searchParams);
    // Administrative display geometry is independent of list/match scheduling.
    // Keep the search debounce/retry assertions scoped to those authoritative
    // requests, and exercise the reference request separately below.
    if (path === '/api/v2/map/municipality-references') {
      municipalityCalls.push({path,method:request.method(),params});
      return route.fulfill({json:{api_version:'v2',data:{schemaVersion:'uec-municipality-references-v1',
        releaseId:release,manifestSha256:identity.manifest_sha256,suppressionGeneration:identity.suppression_generation,
        artifactSha256:null,candidate:false,attribution:'',municipalities:[]}}});
    }
    calls.push({path,method:request.method(),params});
    if (busyOnceFor && params.q === busyOnceFor &&
      (path === '/api/v2/locations' || path === '/api/v2/map/matches') &&
      calls.filter(call => call.path === path && call.params.q === busyOnceFor).length === 1) {
      return route.fulfill({status:503,json:{error:{code:'search_busy',message:'Search is busy. Try again shortly.'}}});
    }
    const filtered = rows.filter(row => (!params.q || (params.q === 'slaugh' ? row.category === 'slaughter'
      : row.canonical_name.toLowerCase().includes(String(params.q).toLowerCase()))) &&
      (!params.country_code || params.country_code.split(',').includes(row.country_code)) &&
      (!params.category_keys || String(params.category_keys).split(',').includes(row.category!)) &&
      (!params.display_precision || String(params.display_precision).split(',').includes(row.display_precision)) &&
      (!params.min_lon || (row.longitude !== null && row.latitude !== null && row.longitude >= Number(params.min_lon) && row.longitude <= Number(params.max_lon) && row.latitude >= Number(params.min_lat) && row.latitude <= Number(params.max_lat))) &&
      (!params.radius_km || row.latitude !== null) && (!params.us_state || row.latitude !== null) &&
      (!params.slaughter_volume || (params.slaughter_volume === '2' && row.category === 'slaughter')) &&
      (!params.slaughter_species || (params.slaughter_species === 'cattle' && row.category === 'slaughter')));
    let body:unknown;
    if(path === '/api/v2/releases/manifest') body = {api_version:'v2',data:{...identity,manifest:{}}};
    else if(path === '/api/v2/locations') {
      const start = Number(params.cursor ?? 0), end = start + Number(params.limit ?? 100);
      const facilityIds = filtered.filter(row => row.latitude !== null).map(row => row.facility_id);
      const deferred = inlineMask === 'deferred' && params.defer_total === 'true';
      const mapMatches = inlineMask && !deferred && params.include_map_matches === 'true' ? {
        map_matches: { api_version: 'v2', data: { facility_ids: facilityIds }, meta: {
          ...identity, suppression_generation: inlineMask === 'stale' ? 0 : identity.suppression_generation,
          total_count: filtered.length, mapped_count: facilityIds.length,
        } },
      } : {};
      body = {api_version:'v2',data:filtered.slice(start,end),meta:{...meta,...mapMatches,...(deferred ? {} : {total_count:filtered.length}),next_cursor:end < filtered.length ? String(end) : null,coverage_note:'Synthetic interface checks.'}};
    }
    else if(path.startsWith('/api/v2/locations/')) body = {api_version:'v2',data:rows.find(row => row.facility_id === path.split('/').pop()),meta};
    else if(path === '/api/v2/map/feed') body = {api_version:'v2',data:{type:'FeatureCollection',features:rows.filter(row => row.latitude !== null).map(row => ({type:'Feature',id:row.facility_id,geometry:{type:'Point',coordinates:[row.longitude,row.latitude]},properties:{facility_id:row.facility_id,source_id:row.provenance_source_id,country_code:row.country_code,category_key:row.category,category_keys:[row.category],precision:row.display_precision,weight:1}}))},meta:{...identity,feature_count:130,public_record_count:132,unmapped_count:2,release_label:'Synthetic area fixture',dataset_version:'synthetic'}};
    else if(path === '/api/v2/map/matches') body = {api_version:'v2',data:{facility_ids:filtered.filter(row => row.latitude !== null).map(row => row.facility_id)},meta:{...identity,total_count:filtered.length,mapped_count:filtered.filter(row => row.latitude !== null).length}};
    else if(path === '/api/v2/discovery/facets') body = {api_version:'v2',dimensions:{country_code:[{value:'US',count:132},{value:'FR',count:0}],source_id:[{value:'synthetic-source-0',label:'Example register A',count:66},{value:'synthetic-source-1',label:'Example register B',count:66},{value:frenchSource,label:frenchSource,count:12499}]},meta:{...meta,filters:{},coverage_scope:'Synthetic checks',count_semantics:'Matching synthetic records'}};
    else if(path.startsWith('/api/v2/graph/')) body = {api_version:'v2-graph-v1',data:[],meta:{...meta,limit:20,page_max:100,next_cursor:null,public_projection:true}};
    else return route.fulfill({status:404,json:{}});
    return route.fulfill({json:body});
  });
  return { calls, municipalityCalls };
}
async function open(page: Page) {
  await page.goto(`./#/map?release_id=${release}&list=closed&lat=38.8&lon=-94.45&z=8`);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 15_000 });
}


test('map controls work with tips disabled', async ({ page }) => {
  test.skip(MAP_TIPS_ENABLED, 'This check is for the disabled configuration.');
  await install(page);
  await open(page);
  const legend = page.getByRole('button', { name: 'Pin legend', exact: true });
  await legend.click();
  await expect(legend).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#map-pin-legend').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search across public release records' }).click();
  await expect(page.getByRole('button', { name: 'Close workspace' })).toBeVisible();
  await page.getByRole('button', { name: 'Close workspace' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByText('Debug menu', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reset map tips', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-map-tip]')).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), mapTipsStorageKey)).toBeNull();
});

test('map tips start with the legend, follow a panned pin, and support a debug reset', async ({ page }) => {
  test.skip(!MAP_TIPS_ENABLED, 'Map tips are disabled.');
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 850 });
  await install(page);
  const map = './#/map?release_id=' + release + '&lat=39.2&lon=-94.5&z=14';
  await page.goto(map);
  const tip = (id: string) => page.locator('[data-map-tip="' + id + '"]');
  const completed = () => page.evaluate(() => JSON.parse(localStorage.getItem('uec.mapTips.completed') ?? '[]'));
  await expect(tip('legend')).toBeVisible({ timeout: 20_000 });
  await expect(tip('legend').locator('#map-tip-legend svg')).toBeVisible();
  await expect(tip('search')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pin legend', exact: true }).click();
  await expect.poll(completed).toContain('legend');
  await page.locator('#map-pin-legend').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(tip('search')).toBeVisible({ timeout: 20_000 });
  await expect(tip('search').locator('#map-tip-search svg')).toBeVisible();
  await page.getByRole('combobox', { name: 'Search across public release records' }).click();
  await expect(tip('search')).toHaveCount(0);
  await expect.poll(completed).toContain('search');
  await page.getByRole('button', { name: 'Close workspace' }).click();

  await expect(tip('pin')).toBeVisible({ timeout: 20000 });
  const followedCamera = await page.evaluate(async () => {
    const map = (window as Window & { __UEC_LOCAL_PREVIEW_MAP__?: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__!;
    const hint = document.querySelector('[data-map-tip="pin"]')!;
    const left = hint.getBoundingClientRect().left;
    await new Promise<void>(resolve => {
      map.once('moveend', () => requestAnimationFrame(() => resolve()));
      map.panBy([25, 10], { duration: 240 });
    });
    return hint.isConnected && Math.abs(hint.getBoundingClientRect().left - left) > 10;
  });
  expect(followedCamera).toBe(true);
  const point = await page.evaluate(() => {
    const map = (window as Window & { __UEC_LOCAL_PREVIEW_MAP__?: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__!;
    const point = map.project([-94.5, 39.2]);
    const canvas = map.getCanvas().getBoundingClientRect();
    return { x: point.x + canvas.x, y: point.y + canvas.y - 17 };
  });
  await page.mouse.click(point.x, point.y);
  const summary = page.locator('.map-summary');
  await expect(summary.getByRole('link', { name: 'Open full record' })).toBeVisible();
  await expect(summary.locator('[data-map-tip="full-record"]')).toContainText('Open the full record for sources and details.');
  await expect(summary.locator('#map-tip-full-record svg')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Map tip', exact: true })).toHaveCount(1);
  await expect.poll(completed).toContain('pin');
  await summary.getByRole('link', { name: 'Open full record' }).click();
  await expect(page).toHaveURL(/#\/records\//);
  await expect.poll(completed).toEqual(expect.arrayContaining(['legend', 'search', 'pin', 'full-record']));

  await page.goto(map);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Map tip', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByText('Debug menu', { exact: true }).click();
  await page.getByRole('button', { name: 'Reset map tips', exact: true }).click();
  await expect.poll(completed).toEqual([]);
  await expect(tip('legend')).toBeVisible();
  await expect(tip('search')).toHaveCount(0);
});

test('phone search teaches Filters and retires the two result actions independently', async ({ page }) => {
  test.skip(!MAP_TIPS_ENABLED, 'Map tips are disabled.');
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await install(page);
  await open(page);
  const tip = (id: string) => page.locator('[data-map-tip="' + id + '"]');
  const completed = () => page.evaluate(() => JSON.parse(localStorage.getItem('uec.mapTips.completed') ?? '[]'));
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  const phone = page.locator('.phone-search-workspace');
  await expect(tip('legend')).toBeVisible({ timeout: 20_000 });
  await query.click();
  await expect(phone).toBeVisible();
  await expect(tip('filters')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close workspace' }).click();
  await tip('legend').getByRole('button', { name: 'Dismiss tip' }).click();
  await query.fill('Synthetic facility 00');
  await expect(phone.locator('[data-map-tip="filters"]')).toBeVisible();
  await expect(phone.locator('#map-tip-filters svg')).toBeVisible();
  await expect(query).toBeFocused();
  await phone.getByRole('button', { name: /^Filters\b/ }).click();
  await expect.poll(completed).toContain('filters');
  await phone.getByRole('button', { name: 'Back to results' }).click();
  await expect(phone.locator('[data-map-tip="result-location"]')).toBeVisible();
  await expect(tip('record-preview')).toHaveCount(0);
  await phone.getByRole('button', { name: /^Show on map:/ }).first().click();
  await expect.poll(completed).toContain('result-location');
  expect(await completed()).not.toContain('record-preview');

  const summary = page.locator('.map-summary');
  await expect(summary.getByRole('link', { name: 'Open full record' })).toBeVisible();
  await summary.getByRole('button', { name: 'Close record detail' }).click();
  await expect(tip('record-preview')).toBeVisible();
  await page.getByRole('link', { name: /^Open full record:/ }).first().click();
  await expect(page).toHaveURL(/#\/records\//);
  await expect(page.locator('.public-record > h1')).toBeVisible();
  await expect.poll(completed).toEqual(expect.arrayContaining(['legend', 'search', 'filters', 'result-location', 'full-record']));
  await expect(page.getByRole('complementary', { name: 'Map tip', exact: true })).toHaveCount(0);
});

test('a below-threshold filter never expands the previous map pins', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  await page.addInitScript(() => localStorage.setItem('uec-map-display-settings', JSON.stringify({ clusterStartCount: 100 })));
  await install(page);
  await open(page);
  await expect.poll(() => page.evaluate(async () => {
    const map = (window as unknown as { __UEC_LOCAL_PREVIEW_MAP__: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__;
    const source = map?.getSource<GeoJSONSource>('locations');
    const data = await source?.getData();
    return data?.type === 'FeatureCollection' && source?.getClusterOptions().cluster ? data.features.length : null;
  })).toBe(130);
  const calls = await page.evaluateHandle(() => {
    const map = (window as unknown as { __UEC_LOCAL_PREVIEW_MAP__: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__;
    const source = map.getSource<GeoJSONSource>('locations')!;
    const oldSourceSettings = source.setClusterOptions.bind(source);
    const changes: boolean[] = [];
    source.setClusterOptions = options => {
      changes.push(options.cluster);
      return oldSourceSettings(options);
    };
    return changes;
  });
  await page.getByRole('combobox', { name: 'Search across public release records' }).focus();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Research', exact: true }).check();
  await expect.poll(() => page.evaluate(async () => {
    const map = (window as unknown as { __UEC_LOCAL_PREVIEW_MAP__: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__;
    const source = map.getSource<GeoJSONSource>('locations');
    const data = await source?.getData();
    return data?.type === 'FeatureCollection' && source && !source.getClusterOptions().cluster
      ? data.features.map(feature => feature.properties?.category_key) : [];
  })).toEqual(Array.from({ length: 22 }, () => 'research_and_animal_use'));
  expect(await calls.jsonValue()).toEqual([]);
  await calls.dispose();
});

test('a filter that keeps the same map points does not reload the native source', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  await install(page);
  await open(page);
  await expect.poll(() => page.evaluate(async () => {
    const map = (window as unknown as { __UEC_LOCAL_PREVIEW_MAP__: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__;
    const data = await map?.getSource<GeoJSONSource>('locations')?.getData();
    return data?.type === 'FeatureCollection' ? data.features.length : 0;
  })).toBe(130);
  const updates = await page.evaluateHandle(() => {
    const map = (window as unknown as { __UEC_LOCAL_PREVIEW_MAP__: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__;
    const source = map.getSource<GeoJSONSource>('locations')!;
    let changes = 0;
    const setData = source.setData.bind(source);
    source.setData = data => { changes++; return setData(data); };
    return { read: () => changes };
  });
  await page.getByRole('combobox', { name: 'Search across public release records' }).focus();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('checkbox', { name: /^United States\b/ }).check();
  await page.getByRole('button', { name: 'Back to results' }).click();
  await expect(page.locator('.public-results-heading:visible')).toContainText('132 matching records');
  expect(await updates.evaluate(changes => changes.read())).toBe(0);
  await updates.dispose();
});

test('USDA research filters stay in sync with the map and shared URL', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  const { calls } = await install(page);
  await open(page);
  await page.getByRole('combobox', { name: 'Search across public release records' }).focus();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByText('USDA Filters', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Slaughter volume (animals / 360 days)', exact: true }).selectOption('2');
  await page.getByRole('combobox', { name: 'Animals slaughtered', exact: true }).selectOption('cattle');
  await expect.poll(() => calls.some(call => call.path === '/api/v2/map/matches'
    && call.params.slaughter_volume === '2' && call.params.slaughter_species === 'cattle')).toBe(true);
  expect(calls.some(call => call.path === '/api/v2/locations'
    && call.params.slaughter_volume === '2' && call.params.slaughter_species === 'cattle')).toBe(true);
  await expect.poll(() => new URL(page.url()).hash).toContain('slaughter_species=cattle');
  await page.getByRole('button', { name: 'Back to results', exact: true }).click();
  const chip = page.getByRole('button', { name: 'Remove filter: Animals slaughtered', exact: true });
  await expect(chip).toHaveCount(0);
  await page.getByRole('button', { name: /^Filters\b/ }).click();
  await expect(page.getByRole('region', { name: 'Currently Active' })).toBeVisible();
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).not.toContain('slaughter_species=');
  await expect.poll(() => new URL(page.url()).hash).toContain('slaughter_volume=2');
});

for (const width of [390, 1440]) test(`search preloads before opening and reuses results at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  const { calls, municipalityCalls } = await install(page);
  await open(page);
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  const results = page.locator('#field-record-list');
  await expect(results).toBeHidden();
  await expect(results.locator('[data-record-id]')).toHaveCount(20);
  await expect.poll(() => calls.filter(call => call.path === '/api/v2/discovery/facets').length).toBe(1);
  await expect.poll(() => calls.filter(call => call.path === '/api/v2/map/feed').length).toBe(1);
  const lists = () => calls.filter(call => call.path === '/api/v2/locations');
  expect(lists()).toHaveLength(1);
  expect(lists()[0]?.params.limit).toBe('20');
  const reads = calls.length, references = municipalityCalls.length;
  for (let attempt = 0; attempt < 3; attempt++) {
    await query.focus();
    const panel = width === 390 ? page.locator('#phone-record-list') : results;
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-record-id]')).toHaveCount(20);
    await expect(panel.getByText('Searching…', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close workspace', exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(results.locator('[data-record-id]')).toHaveCount(20);
  }
  // Cross the search debounce to catch a delayed visibility-triggered request.
  await page.waitForTimeout(250);
  expect(calls).toHaveLength(reads);
  expect(municipalityCalls).toHaveLength(references);
});

test('opening and closing search shares the pending initial preload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  const { calls } = await install(page);
  let release!: () => void;
  let preloadRequests = 0;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/v2/locations', async route => {
    preloadRequests++;
    await pending;
    await route.fallback();
  });
  const started = page.waitForRequest(url => new URL(url.url()).pathname === '/api/v2/locations');
  await open(page);
  await started;
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.focus();
  await expect(page.locator('#phone-record-list')).toBeVisible();
  await page.getByRole('button', { name: 'Close workspace', exact: true }).click();
  await query.focus();
  expect(preloadRequests).toBe(1);
  release();
  await expect(page.locator('#phone-record-list [data-record-id]')).toHaveCount(20);
  await page.waitForTimeout(250);
  expect(calls.filter(call => call.path === '/api/v2/locations')).toHaveLength(1);
  expect(preloadRequests).toBe(1);
});

for (const width of [320, 390, 1440]) {
  test(`search is stable at ${width}px and accepts immediate submission`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 812 });
    const { calls } = await install(page);
    await open(page);
    const query = page.getByRole('combobox', { name: 'Search across public release records' });
    const search = page.getByRole('search');
    const filters = page.getByRole('button', { name: /^Filters(?: \d+)?$/ });
    const results = page.locator('#field-record-list');
    await expect(query).toBeVisible();
    await expect(filters).toHaveCount(0);
    const searchBox = (await search.boundingBox())!;
    const toolbarBox = (await page.locator('.map-toolbar').boundingBox())!;
    expect(toolbarBox.width - searchBox.width).toBeLessThanOrEqual(2);

    await query.fill('e');
    if (width === 1440) await expect(results).toBeVisible();
    else await expect(results).toBeHidden();
    await query.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Enter at least 3 letters or numbers.' })).toBeVisible();
    expect(calls.filter(call => call.params.q)).toHaveLength(0);

    await query.fill('California');
    await expect(page.getByRole('option', { name: 'California State' })).toBeVisible();
    // Selectable facets must survive the shorter free-text debounce.
    await page.waitForTimeout(350);
    await expect(page.getByRole('option', { name: 'California State' })).toBeVisible();
    if (width !== 1440) {
      const phoneSearch = page.locator('.phone-search');
      await expect(phoneSearch.getByRole('button', { name: 'Close workspace' })).toBeVisible();
      await expect(page.locator('.map-stage')).toHaveAttribute('inert', '');
      await expect(page.locator('.field-masthead')).toHaveAttribute('inert', '');
      await expect(filters).toHaveAccessibleName('Filters 1');
      await page.evaluate(() => {
        const viewport = window.visualViewport!;
        // Phone keyboards shrink the visual viewport without resizing the layout viewport.
        Object.defineProperty(viewport, 'height', { configurable: true, value: 230 });
        Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 96 });
        viewport.dispatchEvent(new Event('scroll'));
        viewport.dispatchEvent(new Event('resize'));
      });
      const california = page.getByRole('option', { name: 'California State' });
      await expect(california).toBeInViewport();
      await expect(query).toBeFocused();
      await expect(query).toHaveValue('California');
      await expect.poll(() => phoneSearch.boundingBox()).toMatchObject({ y: 96, height: 230 });
      await expect(results).toBeHidden();
      await phoneSearch.getByRole('button', { name: 'Close workspace' }).click();
      await expect(filters).toHaveCount(0);
      await expect(query).toHaveValue('California');
      await expect(page.locator('.map-stage')).not.toHaveAttribute('inert', '');
      await page.evaluate(() => {
        const viewport = window.visualViewport!;
        Reflect.deleteProperty(viewport, 'height');
        Reflect.deleteProperty(viewport, 'offsetTop');
        viewport.dispatchEvent(new Event('resize'));
      });
    }
    await query.fill('slaughter houses in oh');
    await expect(page.getByRole('option', { name: 'Ohio State' })).toBeVisible();
    const options = page.getByRole('listbox', { name: 'Search suggestions' }).getByRole('option');
    await expect(options).toHaveCount(2);
    await expect(options.nth(0)).toHaveAccessibleName('Ohio State');
    await expect(options.nth(1)).toHaveAccessibleName('Slaughter Category');
    // Phone layout checks can outlast the debounce and submit California.
    // Explicit submission must still issue exactly one request per Ohio endpoint.
    await query.press('ArrowDown');
    await query.press('Enter');
    await expect(results).toBeVisible();
    await page.getByRole('button', { name: /^Filters\b/ }).click();
    const active = page.getByRole('region', { name: 'Currently Active' });
    await expect(active.getByRole('button', { name: /Remove filter: Ohio/ })).toBeVisible();
    const back = page.getByRole('button', { name: 'Back to results' });
    await back.click();
    const boundaryCount = () => page.evaluate(async () => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      return (await map?.getSource('place-search-boundary')?.getData())?.features.length ?? 0;
    });
    await expect.poll(boundaryCount).toBe(1);
    await expect.poll(() => calls.filter(call => call.params.us_state === 'US-OH').map(call => call.path).sort())
      .toEqual(['/api/v2/locations', '/api/v2/map/matches']);
    expect(calls.filter(call => call.params.us_state === 'US-OH').every(call => call.params.category_keys === 'slaughter' && !call.params.q)).toBe(true);
    expect(page.url()).not.toContain('slaughter%20houses');

    await query.fill('France');
    await query.press('Enter');
    await expect.poll(() => calls.some(call => call.params.country_code === 'FR')).toBe(true);
    await expect.poll(boundaryCount).toBe(0);
    await page.getByRole('button', { name: /^Filters\b/ }).click();
    await expect(active.getByRole('button', { name: /Remove filter: Ohio/ })).toHaveCount(0);
    await active.getByRole('button', { name: 'Remove filter: France' }).click();
    await active.getByRole('button', { name: 'Remove filter: Slaughter' }).click();
    await back.click();

    await query.fill('Synthetic facility 00');
    expect(calls.filter(call => call.params.q === 'Synthetic facility 00')).toHaveLength(0);
    await search.getByRole('button', { name: 'Search map' }).click();
    await expect.poll(() => calls.filter(call => call.params.q === 'Synthetic facility 00').map(call => call.path).sort())
      .toEqual(['/api/v2/locations', '/api/v2/map/matches']);
  });
}

for (const width of [390, 1280]) {
  test(`partial suggestions share the searched records list at ${width}px and clearing filters keeps the query`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    const { calls } = await install(page);
    await open(page);
    const query = page.getByRole('combobox', { name: 'Search across public release records' });
    await query.fill('slaugh');
    const option = page.getByRole('option', { name: 'Slaughter Category' });
    await expect(option).toBeVisible();
    await expect.poll(() => calls.filter(call => call.path === '/api/v2/locations' && call.params.q === 'slaugh').length).toBe(1);
    const list = option.locator('xpath=ancestor::ol');
    await expect(list.locator(':scope > li').first()).toContainText('Slaughter');
    await expect(list.locator('[data-record-id]').first()).toContainText('Synthetic facility 001');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Research', exact: true }).check();
    await page.getByRole('button', { name: 'Back to results' }).click();
    const empty = page.locator('.list-empty:visible');
    await expect(empty).toContainText('No records match this search and these filters.');
    await empty.getByRole('button', { name: 'Clear filters' }).click();
    await expect(query).toHaveValue('slaugh');
    const resultPanel = page.locator(width === 390 ? '#phone-record-list' : '#field-record-list');
    await expect(resultPanel.locator('[data-record-id]').first()).toContainText('Synthetic facility 001');
    if (width === 1280) {
      await query.focus();
      await expect(option).toBeVisible();
      await resultPanel.locator('.full-record').first().click();
      await expect(page.locator('.map-record-panel')).toBeVisible();
    }
  });
}

test('a 500 ms pause runs the search once and keeps the phone search field focused', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  const { calls, municipalityCalls } = await install(page);
  await open(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1_000));
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.fill('Synthetic facility');
  await query.fill('Synthetic facility 00');
  await page.clock.runFor(499);
  expect(calls.filter(call => call.params.q)).toHaveLength(0);
  await page.clock.runFor(10);
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(9);
  await page.clock.runFor(20);
  await expect.poll(() => calls.filter(call => call.params.q).map(call => call.params.q)).toEqual(['Synthetic facility 00', 'Synthetic facility 00']);
  await expect.poll(() => municipalityCalls.filter(call => call.params.q === 'Synthetic facility 00').length).toBe(1);
  await expect(query).toBeFocused();
  await expect(page.locator('.phone-search .phone-search-results')).toContainText('Synthetic facility 001');
});

test('an exact place suggestion does not block the first automatic search', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 812 });
  const { calls } = await install(page);
  await open(page);
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.fill('Leeds');
  await expect(page.getByRole('option', { name: /^Leeds,.* City$/ })).toBeVisible();
  await expect.poll(() => calls.filter(call =>
    call.path === '/api/v2/locations' && call.params.q === 'Leeds').length).toBe(1);
  await expect(page.getByText('Results for Leeds', { exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: /^Leeds,.* City$/ })).toBeVisible();
  await expect(query).toBeFocused();
});

test('structured searches run automatically and copied state filters open in a fresh page', async ({ page, context }) => {
  const { calls } = await install(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async (value: string) => { document.documentElement.dataset.copiedMap = value; } },
    });
  });
  await open(page);
  const input = page.getByRole('combobox', { name: 'Search across public release records' });
  await input.fill('slaughterhouses in Ohio');
  await expect.poll(() => calls.some(call => call.path === '/api/v2/locations' &&
    call.params.us_state === 'US-OH' && call.params.category_keys === 'slaughter' && !call.params.q)).toBe(true);
  await expect(input).toHaveValue('slaughterhouses in Ohio');
  expect(calls.some(call => call.params.q === 'slaughterhouses in Ohio')).toBe(false);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  await page.getByRole('button', { name: 'Copy link to this map view' }).click();
  const href = (await page.locator('html').getAttribute('data-copied-map'))!;
  const params = new URLSearchParams(new URL(href).hash.split('?')[1]);
  expect(params.get('us_state')).toBe('US-OH');
  expect(params.has('q')).toBe(false);
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await input.fill('Synthetic facility 00');
  await expect.poll(() => calls.some(call => call.path === '/api/v2/locations' &&
    call.params.q === 'Synthetic facility 00' && !call.params.us_state && !call.params.category_keys)).toBe(true);

  const fresh = await context.newPage();
  const reopened = await install(fresh);
  await fresh.goto(href);
  await expect.poll(() => reopened.calls.some(call => call.path === '/api/v2/locations' &&
    call.params.us_state === 'US-OH' && call.params.category_keys === 'slaughter')).toBe(true);
  await expect.poll(() => fresh.evaluate(async () => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return (await map?.getSource('place-search-boundary')?.getData())?.features.length ?? 0;
  })).toBe(1);
});

test('two letters suggest filters and Enter submits without the typing delay', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 812 });
  const { calls } = await install(page);
  await open(page);
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.fill('oh');
  await expect(page.getByRole('option', { name: 'Ohio State' })).toBeVisible();
  await query.fill('sl');
  await expect(page.getByRole('option', { name: 'Slaughter Category' })).toBeVisible();
  await query.fill('US');
  await expect(page.getByRole('option', { name: 'United States Country' })).toBeVisible();

  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1_000));
  await query.fill('zx');
  await page.clock.runFor(510);
  expect(calls.some(call => call.params.q === 'zx')).toBe(false);
  await query.fill('US');
  await query.press('Enter');
  await page.clock.runFor(10);
  await expect.poll(() => calls.some(call => call.path === '/api/v2/locations'
    && call.params.country_code === 'US' && !call.params.q)).toBe(true);
  expect(calls.filter(call => call.params.q)).toHaveLength(0);

  await query.fill('Synthetic facility 00');
  await query.press('Enter');
  await page.clock.runFor(10);
  await expect.poll(() => calls.some(call => call.path === '/api/v2/locations'
    && call.params.q === 'Synthetic facility 00')).toBe(true);
});

test.describe('touch search', () => {
  test.use({ viewport: { width: 390, height: 812 }, hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox does not support Playwright mobile emulation.');

  test('a phone city suggestion searches the city by name and returns to the map', async ({ page }) => {
    const { calls } = await install(page);
    await open(page);
    const query = page.getByRole('combobox', { name: 'Search across public release records' });
    await query.tap();
    await query.fill('San Diego');
    const suggestion = page.getByRole('option', { name: /^San Diego, California, United States City$/ });
    await expect(suggestion).toBeVisible();
    expect(calls.some(call => call.params.radius_km)).toBe(false);
    await suggestion.tap();
    await expect(page.locator('.phone-search')).toHaveCount(0);
    await expect(page.locator('.results')).toBeVisible();
    await expect.poll(() => calls.filter(call => call.params.q === 'San Diego').map(call => call.path).sort())
      .toEqual(['/api/v2/locations', '/api/v2/map/matches']);
    expect(calls.some(call => call.params.radius_km || call.params.min_lat)).toBe(false);
  });

  test('filtered phone results scroll under the search row when the keyboard shrinks the viewport', async ({ page }) => {
    await install(page);
    await open(page);
    await page.getByRole('button', { name: 'Search map', exact: true }).tap();
    const filters = page.getByRole('button', { name: /^Filters/ });
    await filters.tap();
    const panel = page.getByRole('region', { name: 'Filters', exact: true });
    await panel.getByRole('checkbox', { name: 'Research', exact: true }).check();
    await page.getByRole('button', { name: 'Back to results', exact: true }).tap();

    const input = page.getByRole('combobox', { name: 'Search across public release records' });
    await input.tap();
    const overlay = page.locator('.phone-search');
    const results = overlay.locator('.phone-search-results');
    await expect(results.getByRole('button', { name: 'Remove filter: Research' })).toHaveCount(0);

    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 310 });
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 75 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect.poll(() => overlay.boundingBox()).toMatchObject({ x: 0, y: 75, width: 390, height: 310 });
    await expect(input).toBeFocused();
    const frame = (await overlay.boundingBox())!;
    const row = (await overlay.getByRole('search').boundingBox())!;
    const list = (await results.boundingBox())!;
    expect(list.y).toBeGreaterThanOrEqual(row.y + row.height);
    expect(list.y + list.height).toBeLessThanOrEqual(frame.y + frame.height);
    await expect.poll(() => results.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
    await results.evaluate(node => { node.scrollTop = node.scrollHeight; });
    expect(await results.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    expect(await overlay.getByRole('search').boundingBox()).toEqual(row);
    expect(await overlay.evaluate(node => {
      const backdrop = getComputedStyle(node, '::before');
      return { position: backdrop.position, top: backdrop.top, bottom: backdrop.bottom, coversMap: backdrop.backgroundColor === 'rgba(20, 20, 20, 0.8)' };
    })).toEqual({ position: 'fixed', top: '0px', bottom: '0px', coversMap: true });
    await overlay.getByRole('button', { name: 'Close workspace' }).tap();
    await expect(overlay).toHaveCount(0);
    await expect(filters).toHaveCount(0);
    await input.tap();
    await expect(filters).toHaveAccessibleName(/Filters\s*1/);
  });
});

test('filters apply immediately and use readable activity and source labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  const { calls } = await install(page);
  await open(page);
  const count = () => calls.filter(call => call.path === '/api/v2/locations').length;
  await expect.poll(count).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Search map', exact: true }).click();
  const filters = page.getByRole('button', { name: /^Filters/ });
  const closeFilters = page.getByRole('button', { name: 'Back to results', exact: true });
  const panel = page.getByRole('region', { name: 'Filters', exact: true });
  const slaughter = panel.getByRole('checkbox', { name: 'Slaughter', exact: true });
  const before = count();
  const [filterBox, headingBox] = await Promise.all([filters.boundingBox(), page.locator('.public-results-heading').boundingBox()]);
  expect(filterBox!.x + filterBox!.width).toBeCloseTo(headingBox!.x + headingBox!.width);
  await filters.click();
  await expect(panel).toBeVisible();
  await expect(panel.locator('details[open]')).toHaveCount(3);
  await expect(slaughter.locator('..')).toHaveCSS('font-size', '12px');
  await expect(slaughter.locator('..').locator('.swatch')).toHaveCSS('width', '12px');
  const title = panel.getByText('Activity category', { exact: true });
  const titleStyle = await title.evaluate(node => ({ color: getComputedStyle(node).color, size: getComputedStyle(node).fontSize }));
  for (const summary of await panel.locator('summary').all()) {
    await expect(summary).toHaveCSS('color', titleStyle.color);
    await expect(summary).toHaveCSS('font-size', titleStyle.size);
  }
  await title.click();
  await expect(slaughter).toBeHidden();
  await title.click();
  await page.evaluate(() => {
    let flashes = 0;
    const observer = new MutationObserver(records => {
      flashes += records.flatMap(record => [...record.addedNodes]).filter(node => node instanceof HTMLElement && node.matches('.map-startup:not(.compact-startup)')).length;
    });
    observer.observe(document.body, { childList: true, subtree: true });
    Object.assign(window, { readMapLoadingFlashes: () => { observer.disconnect(); return flashes; } });
  });
  await slaughter.check();
  await expect(panel.getByText('Location precision', { exact: true })).toHaveCount(0);
  await expect.poll(count).toBe(before + 1);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Apply filters', exact: true })).toHaveCount(0);
  await closeFilters.click();
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(20);
  expect(await page.evaluate(() => (window as unknown as { readMapLoadingFlashes(): number }).readMapLoadingFlashes())).toBe(0);
  await page.getByRole('button', { name: 'Load more (20 of 22)' }).click();
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(22);
  await filters.click();
  await expect(slaughter).toBeChecked();
  await closeFilters.click();
  await page.getByRole('combobox', { name: 'Search across public release records' }).click();
  const focusedSearch = page.getByRole('region', { name: 'Search records', exact: true });
  await expect(focusedSearch.getByRole('button', { name: 'Remove filter: Slaughter' })).toHaveCount(0);
  await expect(focusedSearch.locator('[data-record-id]')).toHaveCount(20);
  await filters.click();
  await expect(panel.getByRole('button', { name: 'Remove filter: Slaughter' })).toBeVisible();
  const clear = page.locator('.public-results-heading:visible').getByRole('button', { name: 'Clear filters' });
  await expect(clear.locator('svg')).toBeVisible();
  const [clearBox, openHeadingBox] = await Promise.all([clear.boundingBox(), page.locator('.public-results-heading:visible').boundingBox()]);
  expect(clearBox!.x).toBeCloseTo(openHeadingBox!.x);
  const countries = panel.getByRole('group', { name: 'Country', exact: true }).locator('label');
  const [leftCountry, rightCountry] = await Promise.all([countries.nth(0).boundingBox(), countries.nth(1).boundingBox()]);
  expect(rightCountry!.x).toBeGreaterThan(leftCountry!.x);
  expect(rightCountry!.y).toBeCloseTo(leftCountry!.y);
  await clear.click();
  await expect(slaughter).not.toBeChecked();
  const french = panel.getByRole('checkbox', { name: /^Géorisques ICPE — Animal facilities/ });
  await expect(french).toBeVisible();
  await expect(panel.getByText(frenchSource, { exact: true })).toHaveCount(0);
  const frenchCount = french.locator('..').getByText('12,499', { exact: true });
  await expect(frenchCount).toHaveCSS('white-space', 'nowrap');
  await french.check();
  await expect.poll(() => calls.some(call => call.params.source_id === frenchSource)).toBe(true);
  await expect(panel.locator('summary').filter({ hasText: /^Source/ })).toContainText('Géorisques ICPE — Animal facilities');
});

for (const width of [390, 1440]) test(`a busy search retries the list before asking for map matches at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  const term = 'Synthetic facility 00';
  const { calls, municipalityCalls } = await install(page, term);
  await open(page);
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.fill(term);
  await query.press('Enter');
  await expect.poll(() => calls.filter(call => call.params.q === term).map(call => call.path)).toEqual([
    '/api/v2/locations',
    '/api/v2/locations',
    '/api/v2/map/matches',
    '/api/v2/map/matches',
  ]);
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(9);
  await expect(page.locator('.map-issue-bar [role="status"]')).not.toHaveAccessibleName('Search is busy. Retrying…');
  await expect.poll(() => municipalityCalls.filter(call => call.params.q === term).length).toBe(1);
  await expect(page.getByText(/Search unavailable|Matching map locations could not be loaded/)).toHaveCount(0);
});

test('text results are usable while the exact count is pending', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 812 });
  const { calls } = await install(page, undefined, 'deferred');
  let finishMatches!: () => void;
  const pending = new Promise<void>(resolve => { finishMatches = resolve; });
  await page.route(url => url.pathname === '/api/v2/map/matches', async route => {
    await pending;
    await route.fallback();
  });
  try {
    await open(page);
    const term = 'Synthetic facility';
    const query = page.getByRole('combobox', { name: 'Search across public release records' });
    const matchesRequested = page.waitForRequest(request =>
      new URL(request.url()).pathname === '/api/v2/map/matches');
    await query.fill(term);
    await query.press('Enter');
    await matchesRequested;
    const results = page.locator('#field-record-list');
    await expect(results.locator('[data-record-id]')).toHaveCount(20);
    await expect(page.getByText('Results: 20 records loaded', { exact: true })).toBeVisible();
    expect(calls.find(call => call.path === '/api/v2/locations' && call.params.q === term)?.params.defer_total).toBe('true');
    finishMatches();
    await expect(page.getByText('Results: 132 matching records', { exact: true })).toBeVisible();
    await expect(results.locator('[data-record-id]')).toHaveCount(20);
  } finally {
    finishMatches();
  }
});

for (const inlineMask of ['current', 'stale'] as const) test(`a mobile state search uses a ${inlineMask} inline mask only after release validation`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  // Scope-only searches retain the inline optimization. Text searches now
  // publish a first page before requesting the complete matching set.
  const term = 'California';
  const { calls } = await install(page, undefined, inlineMask);
  await open(page);
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.fill(term);
  await query.press('Enter');
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(20);
  await expect.poll(() => page.evaluate(async () => {
    const source = (window as any).__UEC_LOCAL_PREVIEW_MAP__?.getSource('locations');
    return source ? (await source.getData()).features.length : null;
  })).toBe(130);
  await expect.poll(() => calls.some(call => call.params.us_state === 'US-CA')).toBe(true);
  const searchCalls = calls.filter(call => call.params.us_state === 'US-CA');
  expect(searchCalls[0]?.params.include_map_matches).toBe('true');
  expect(searchCalls.map(call => call.path)).toEqual(inlineMask === 'current'
    ? ['/api/v2/locations'] : ['/api/v2/locations', '/api/v2/map/matches']);
});

for (const width of [320,390]) test(`keyboard animation keeps the map fixed at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:812});
  await install(page);
  await open(page);
  const query=page.getByRole('combobox',{name:'Search across public release records'});
  // Keep this geometry check independent of automatic text-search debounce.
  await query.focus();
  const phone=page.locator('.phone-search'),stage=page.locator('.map-stage'),canvas=page.locator('.maplibregl-canvas');
  await expect(phone).toBeVisible();
  await expect.poll(async ()=>(await canvas.boundingBox())?.height).toBe((await stage.boundingBox())!.height);
  const before=await stage.boundingBox(), originalHeight=await page.evaluate(()=>window.visualViewport!.height);
  const resize=async (height:number,top:number,restore=false)=>{
    await page.evaluate(async ({height,top,restore})=>{
      const viewport=window.visualViewport!;
      if(restore){Reflect.deleteProperty(viewport,'height');Reflect.deleteProperty(viewport,'offsetTop');}
      else {Object.defineProperty(viewport,'height',{configurable:true,value:height});Object.defineProperty(viewport,'offsetTop',{configurable:true,value:top});}
      viewport.dispatchEvent(new Event('resize'));viewport.dispatchEvent(new Event('scroll'));
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    },{height,top,restore});
    await expect(stage).toHaveCount(1);
    await expect.poll(()=>stage.boundingBox()).toEqual(before);
    await expect.poll(()=>canvas.boundingBox()).toEqual(before);
  };
  await resize(originalHeight-30,0);
  await resize(230,96);
  await expect.poll(()=>phone.boundingBox()).toMatchObject({y:96,height:230});
  await phone.getByRole('button',{name:'Close workspace'}).click();
  const icon=page.getByRole('button',{name:'Search map',exact:true});
  await expect(icon).toBeFocused();
  await expect(icon).toHaveCSS('outline-style','none');
  await expect(icon).toHaveCSS('box-shadow','none');
  await resize(originalHeight-30,0);
  await resize(originalHeight,0,true);
});

for (const action of ['name', 'icon', 'results sheet'] as const) test('mobile search opens full records and restores results via ' + action, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { calls } = await install(page);
  await page.route('**/health/live', route => route.fulfill({ json: { application_version: '2.0.0' } }));
  await page.route('**/api/community/contributions?**', route => route.fulfill({ json: { contributions: [], next_cursor: null, total_count: 0 } }));
  await page.goto('./#/map?release_id=' + release + '&list=open&country=US&category=slaughter&lat=38.8&lon=-94.45&z=8');
  const query = page.getByRole('combobox', { name: 'Search across public release records' });
  await query.fill('Synthetic facility');
  let results = page.locator('.phone-search-results');
  await expect.poll(() => calls.filter(call => call.path === '/api/v2/locations' && call.params.q === 'Synthetic facility').length).toBe(1);
  await expect(results.locator('[data-record-id]')).toHaveCount(20);
  await expect(results.locator('a.full-record')).toHaveCount(20);
  if (action === 'results sheet') {
    await query.press('Enter');
    results = page.locator('.list-content');
    await expect(results.locator('a.full-record')).toHaveCount(20);
  }
  await expect(results.getByRole('link', { name: /^Preview record:/ })).toHaveCount(0);
  await expect.poll(() => results.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
  await results.evaluate(node => { node.scrollTop = 400; });
  const row = results.locator('[data-record-id]').nth(15);
  const opener = row.locator(action === 'icon' ? '.full-record' : 'a.record-label');
  await opener.scrollIntoViewIfNeeded();
  const scrollTop = await results.evaluate(node => node.scrollTop);
  expect(scrollTop).toBeGreaterThan(0);
  const facilityId = await row.getAttribute('data-record-id');
  await page.waitForFunction(() => {
    const map = (window as unknown as { __UEC_LOCAL_PREVIEW_MAP__?: MapLibreMap }).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.getSource('locations') && map.isSourceLoaded('locations') && !map.isMoving();
  });
  const beforeHash = new URL(page.url()).hash;
  const listRequests = () => calls.filter(call => call.path === '/api/v2/locations').length;
  const feedRequests = () => calls.filter(call => call.path === '/api/v2/map/feed').length;
  const beforeRequests = listRequests();
  await opener.click();
  await expect(page).toHaveURL(new RegExp('#/records/' + facilityId));
  await expect(page.locator('.public-record > h1')).toBeVisible();
  await expect(page.locator('.map-record-panel')).toHaveCount(0);
  if (action === 'name') await page.goBack();
  else await page.getByRole('link', { name: 'Back to map', exact: true }).click();
  await expect(results).toBeVisible();
  await expect(query).toHaveValue('Synthetic facility');
  await expect.poll(() => results.evaluate(node => node.scrollTop)).toBeCloseTo(scrollTop, 0);
  expect(new URL(page.url()).hash).toBe(beforeHash);
  expect(listRequests()).toBe(beforeRequests);
  expect(feedRequests()).toBe(1);
  // The separate pin action still opens a summary with one full-record action.
  await row.getByRole('button', { name: /^Show on map:/ }).click();
  await expect(page.locator('.map-summary').getByRole('link', { name: 'Open full record', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in panel', exact: true })).toHaveCount(0);
  await expect(page.locator('.map-record-panel')).toHaveCount(0);
});
