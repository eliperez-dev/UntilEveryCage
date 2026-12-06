import { expect, test, type Page } from '@playwright/test';

const release = 'synthetic-area-discovery';
const stamp = '2026-10-18T00:00:00Z';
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
  taxonomy_display_category:categories[index % 6], taxonomy_primary_categories:[categories[index % 6]],
  taxonomy_leaf_activities:index === 4 ? [{ key:'logistics_and_storage', label:'Storage' }] : [], taxonomy_assignments:[],
}));

async function install(page:Page, pageSize = 100) {
  await page.route('https://**/*', route => process.env.UEC_AREA_CAPTURE_DIR && /^https:\/\/(?:tile\.openstreetmap\.org|server\.arcgisonline\.com)\//.test(route.request().url()) ? route.continue() : route.abort());
  const identity = {profile:'official',release_id:release,manifest_sha256:'a'.repeat(64),suppression_generation:1};
  const meta = {profile:'official',release_id:release,ruleset_version:'synthetic-rules',release_created_at:stamp};
  const calls:{path:string;method:string;params:Record<string,string>}[] = [];
  await page.route('**/api/v2/**', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const params = Object.fromEntries(url.searchParams);
    calls.push({path,method:request.method(),params});
    const filtered = rows.filter(row => (!params.q || row.canonical_name.toLowerCase().includes(String(params.q).toLowerCase())) &&
      (!params.category_keys || String(params.category_keys).split(',').includes(row.category!)) &&
      (!params.display_precision || String(params.display_precision).split(',').includes(row.display_precision)) &&
      (!params.min_lon || (row.longitude !== null && row.latitude !== null && row.longitude >= Number(params.min_lon) && row.longitude <= Number(params.max_lon) && row.latitude >= Number(params.min_lat) && row.latitude <= Number(params.max_lat))) &&
      (!params.radius_km || row.latitude !== null));
    let body:unknown;
    if(path === '/api/v2/releases/manifest') body = {api_version:'v2',data:{...identity,manifest:{}}};
    else if(path === '/api/v2/locations') {
      const start = params.cursor === 'synthetic-page-two' ? pageSize : params.cursor
        ? filtered.filter(row => row.facility_id <= params.cursor!).length
        : Number(params.offset ?? 0);
      body = {api_version:'v2',data:filtered.slice(start, start + Math.min(Number(params.limit ?? pageSize), pageSize)),meta:{...meta,total_count:filtered.length,next_cursor:filtered.length > pageSize && !params.cursor ? 'synthetic-page-two' : null,coverage_note:'Synthetic interface checks.'}};
    }
    else if(path.startsWith('/api/v2/locations/')) body = {api_version:'v2',data:rows.find(row => row.facility_id === path.split('/').pop()),meta};
    else if(path === '/api/v2/map/feed') body = {api_version:'v2',data:{type:'FeatureCollection',features:rows.filter(row => row.latitude !== null).map(row => ({type:'Feature',id:row.facility_id,geometry:{type:'Point',coordinates:[row.longitude,row.latitude]},properties:{facility_id:row.facility_id,source_id:row.provenance_source_id,category_key:row.category,category_keys:[row.category],precision:row.display_precision,weight:1}}))},meta:{...identity,feature_count:130,public_record_count:132,unmapped_count:2,release_label:'Synthetic area fixture',dataset_version:'synthetic'}};
    else if(path === '/api/v2/map/matches') body = {api_version:'v2',data:{facility_ids:filtered.filter(row => row.latitude !== null).map(row => row.facility_id)},meta:{...identity,total_count:filtered.length,mapped_count:filtered.filter(row => row.latitude !== null).length}};
    else if(path === '/api/v2/discovery/facets') body = {api_version:'v2',dimensions:{country_code:[{value:'US',count:132}],source_id:[{value:'synthetic-source-0',label:'Example register A',count:66},{value:'synthetic-source-1',label:'Example register B',count:66}]},meta:{...meta,filters:{},coverage_scope:'Synthetic checks',count_semantics:'Matching synthetic records'}};
    else if(path.startsWith('/api/v2/graph/')) body = {api_version:'v2-graph-v1',data:[],meta:{...meta,limit:20,page_max:100,next_cursor:null,public_projection:true}};
    else return route.fulfill({status:404,json:{}});
    return route.fulfill({json:body});
  });
  return calls;
}
async function open(page:Page) {
  await page.goto(`./#/map?release_id=${release}&list=closed&lat=39.25&lon=-94.45&z=8`);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({timeout:15_000});
  await expect(page.locator('.map-navigation .dimension-button')).toBeEnabled();
}

test('filters replace desktop search results while the facility panel stays open and resizable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await install(page);
  await page.goto(`./#/map?release_id=${release}&lat=39.25&lon=-94.45&z=8`);
  const toolbar = page.locator('.map-toolbar');
  const results = page.locator('aside.results');
  const close = toolbar.getByRole('button', { name: /Close search|Close workspace/ });
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveCount(0);
  await expect(close).toHaveCount(0);
  const collapsedWidth = (await toolbar.boundingBox())!.width;
  expect(collapsedWidth).toBeLessThanOrEqual(368);
  await expect(toolbar).toHaveCSS('border-top-left-radius', '999px');
  await expect(toolbar.getByRole('combobox')).toHaveAttribute('placeholder', 'Search names, cities, or categories');
  await toolbar.getByRole('button', { name: 'Search map', exact: true }).click();
  expect((await toolbar.boundingBox())!.width).toBeGreaterThan(collapsedWidth);
  await expect(toolbar).toHaveCSS('border-top-left-radius', '0px');
  await expect(close).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Filters', exact: true })).toHaveCount(0);
  await expect(results).toContainText(/Search Results:?\s*132 matching records/);
  const image = results.getByRole('figure', { name: 'Satellite location preview' }).first();
  const thumbWidth = (await image.boundingBox())!.width;
  const tileGridWidth = (await image.locator('.satellite-tiles').boundingBox())!.width;
  const rail = results.getByRole('button', { name: 'Resize search panel' });
  await rail.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await results.boundingBox())!.width).toBeGreaterThan(1000);
  expect((await image.boundingBox())!.width).toBeCloseTo(thumbWidth);
  expect((await image.locator('.satellite-tiles').boundingBox())!.width).toBeCloseTo(tileGridWidth);
  await page.keyboard.press('Home');
  const filterButton = results.getByRole('button', { name: 'Filters', exact: true });
  await expect(filterButton.locator('svg')).toBeVisible();
  await results.getByRole('link', { name: 'Open full record: Synthetic facility 001' }).click();
  const record = page.locator('.map-record-panel');
  const heading = record.getByRole('heading', { name: 'Synthetic facility 001', exact: true });
  const canvas = page.locator('.map-stage');
  await expect(heading).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  const startWidth = (await record.boundingBox())!.width;
  const resize = record.getByRole('separator', { name: 'Resize facility panel' });
  await resize.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await record.boundingBox())!.width).toBeLessThan(startWidth);
  const narrowWidth = (await record.boundingBox())!.width;
  const grip = (await resize.boundingBox())!;
  const gripX = grip.x + grip.width / 2;
  const gripY = grip.y + grip.height / 2;
  await page.mouse.move(gripX, gripY);
  await page.mouse.down();
  await page.mouse.move(gripX - 25, gripY);
  await page.mouse.up();
  await expect.poll(async () => (await record.boundingBox())!.width).toBeGreaterThan(narrowWidth);
  await resize.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await record.boundingBox())!.width).toBeGreaterThan(1000);
  const railResize = results.getByRole('button', { name: 'Resize search panel' });
  await railResize.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await results.boundingBox())!.width).toBeGreaterThan(850);
  await resize.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await record.boundingBox())!.width).toBeGreaterThan(1000);
  expect((await record.getByRole('navigation').boundingBox())!.height).toBeCloseTo((await toolbar.boundingBox())!.height - 2, 0);
  expect(await canvas.boundingBox()).toEqual(canvasBox);

  await filterButton.click();
  const filters = page.locator('#public-map-filters');
  await expect(filters).toBeVisible();
  const searchBox = (await results.boundingBox())!;
  const filterBox = (await filters.boundingBox())!;
  expect(filterBox.x).toBeGreaterThanOrEqual(searchBox.x);
  expect(filterBox.x + filterBox.width).toBeLessThanOrEqual(searchBox.x + searchBox.width + 1);
  await expect(results.locator('.list-content')).toBeHidden();
  await expect(heading).toBeVisible();
  await filters.getByRole('checkbox', { name: 'Slaughter', exact: true }).check();
  await expect(heading).toBeVisible();
  const closeFilters = results.getByRole('button', { name: 'Back to results', exact: true });
  await closeFilters.click();
  await expect(filters).toBeHidden();
  await expect(results.locator('.list-content')).toBeVisible();
  await expect(heading).toBeVisible();
  await results.getByRole('button', { name: /^Filters/ }).click();
  await page.keyboard.press('Escape');
  await expect(filters).toBeHidden();
  await expect(heading).toBeVisible();
  await results.getByRole('button', { name: 'Undo last search or filter change', exact: true }).click();
  await expect(results).toContainText('132 matching records');
  await close.click();
  await expect(close).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Filters/ })).toHaveCount(0);
});

for (const width of [390, 1440]) test(`satellite preview and record browsing preserve the filtered results at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { document.documentElement.dataset.copiedRecord = value; } } });
  });
  const calls = await install(page);
  const tile = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#385445';
    context.fillRect(0, 0, 16, 16);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }), 'base64');
  await page.route('**/World_Imagery/MapServer/tile/17/**', route => route.fulfill({ body: tile, contentType: 'image/png' }));
  await page.route('https://tile.openstreetmap.org/13/**', route => route.fulfill({ body: tile, contentType: 'image/png' }));
  await page.goto(`./#/map?release_id=${release}&list=open&country=US&lat=39.25&lon=-94.45&z=8`);
  const input = page.getByRole('combobox', { name: 'Search across public release records' });
  if (width === 1440) {
    await input.fill('Synthetic facility 0');
    await input.press('Enter');
    await expect(page.locator('aside.results')).toContainText('99 matching records');
  }
  const results = page.locator('.list-content');
  const row = (name: string) => results.getByRole('listitem').filter({ has: page.getByRole('link', { name: `Open full record: ${name}`, exact: true }) });
  const eligible = row('Synthetic facility 009');
  const image = eligible.getByRole('figure', { name: 'Satellite location preview' });
  await expect(image).toBeVisible();
  await expect(row('Synthetic facility 005')).toContainText('Storage');
  await expect(row('Synthetic facility 011')).toContainText('Other premises');
  await expect(results.getByRole('button', { name: /satellite preview|Preview satellite image/i })).toHaveCount(0);
  const streets = row('Synthetic facility 010').getByRole('figure', { name: 'Approximate road map preview' });
  await expect(streets.locator('.satellite-area')).toBeVisible();
  await expect(streets.locator('img[loading="lazy"]').first()).toHaveAttribute('src', /tile\.openstreetmap\.org\/13\//);
  await expect(image.locator('.satellite-area')).toHaveCount(0);
  const camera = await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return [map.getCenter().toArray(), map.getZoom()];
  });
  const position = () => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return { coordinates: map.getCenter().toArray().map((value: number) => Number(value.toFixed(3))), zoom: map.getZoom(), moving: map.isMoving() };
  });
  const expectedPosition = (index: number) => ({ coordinates: [rows[index]!.longitude, rows[index]!.latitude].map(value => Number(value!.toFixed(3))), zoom: rows[index]!.display_precision === 'approximate' ? 13 : 16, moving: false });
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.locator('img.satellite-tile').first().evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  await expect(image.locator('img[loading="lazy"]')).toHaveCount(9);
  await expect(image.locator('.satellite-pin')).toHaveCSS('width', '20px');
  const open = eligible.getByRole('link', { name: 'Open full record: Synthetic facility 009', exact: true });
  const pin = eligible.getByRole('button', { name: 'Show on map: Synthetic facility 009', exact: true });
  const [pinBox, arrowBox] = await Promise.all([pin.boundingBox(), open.boundingBox()]);
  expect(pinBox!.x).toBeLessThan(arrowBox!.x);
  await open.evaluate(node => node.scrollIntoView({ block: 'center' }));
  expect(pinBox!.width).toBeCloseTo(arrowBox!.width);
  expect(pinBox!.height).toBeCloseTo(arrowBox!.height);
  const name = eligible.getByText('Synthetic facility 009', { exact: true });
  if (width === 1440) {
    const resultHeader = eligible.locator('.record-row');
    const resting = await resultHeader.evaluate(node => getComputedStyle(node).backgroundColor);
    await name.hover();
    await expect(resultHeader).not.toHaveCSS('background-color', resting);
    const highlighted = await resultHeader.evaluate(node => getComputedStyle(node).backgroundColor);
    await pin.hover();
    await expect(resultHeader).toHaveCSS('background-color', highlighted);
    await image.hover();
    await expect(resultHeader).toHaveCSS('background-color', resting);
  }
  await name.click();
  await expect(page.locator('.map-record-panel, .map-summary')).toHaveCount(0);
  await open.evaluate(node => node.scrollIntoView({ block: 'center' }));
  const scrollTop = await results.evaluate(node => node.scrollTop);
  expect(await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return [map.getCenter().toArray(), map.getZoom()];
  })).toEqual(camera);
  await open.click();
  const panel = page.locator('.map-record-panel');
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 009', exact: true })).toBeVisible();
  await expect(panel.locator('.location-preview .satellite-pin')).toHaveCSS('width', '28px');
  const fullPage = panel.getByRole('link', { name: 'Open full page', exact: true });
  const shareUrl = new URL((await fullPage.getAttribute('href'))!, page.url()).href;
  const copy = panel.getByRole('navigation').getByRole('button', { name: 'Copy link', exact: true });
  await expect(copy).toHaveCSS('background-color', await fullPage.evaluate(node => getComputedStyle(node).backgroundColor));
  await copy.click();
  await expect(page.locator('html')).toHaveAttribute('data-copied-record', shareUrl);
  const recordId = panel.locator('.record-id');
  await expect(recordId).toContainText(rows[8]!.facility_id);
  await expect(recordId).toHaveCSS('white-space', 'nowrap');
  expect(await recordId.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(page).toHaveURL(/#\/map\?/);
  if (width === 1440) {
    await expect(results).toBeVisible();
    const panelBox = (await panel.boundingBox())!;
    const searchBox = (await page.locator('aside.results').boundingBox())!;
    expect(searchBox.x).toBeCloseTo(0, 0);
    expect(panelBox.x).toBeGreaterThanOrEqual(searchBox.x + searchBox.width - 2);
    expect(panelBox.x + panelBox.width).toBeCloseTo(width, 0);
  }
  await expect.poll(position).toEqual(expectedPosition(8));
  const popup = page.locator('.map-summary');
  await expect(popup).toHaveCount(0);
  const detailRequests = (index: number) => calls.filter(call => call.path === `/api/v2/locations/${rows[index]!.facility_id}`).length;
  await expect.poll(() => [detailRequests(7), detailRequests(9)]).toEqual([1, 1]);
  const order = [8, 9, 7, 10, 6, 11, 5].map(index => `/api/v2/locations/${rows[index]!.facility_id}`);
  await expect.poll(() => calls.filter(call => call.path.startsWith('/api/v2/locations/')).map(call => call.path)).toEqual(order);
  await panel.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 010', exact: true })).toBeVisible();
  await expect.poll(position).toEqual(expectedPosition(9));
  await expect(popup).toHaveCount(0);
  expect(detailRequests(9)).toBe(1);
  if (width === 1440) {
    await expect(row('Synthetic facility 010')).toBeInViewport();
    expect(Math.abs((await row('Synthetic facility 010').boundingBox())!.y - (await results.boundingBox())!.y)).toBeLessThan(2);
  }
  await panel.getByRole('link', { name: 'Previous', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 009', exact: true })).toBeVisible();
  await expect.poll(position).toEqual(expectedPosition(8));
  await expect(popup).toHaveCount(0);
  expect(detailRequests(8)).toBe(1);
  if (width === 1440) expect(Math.abs((await eligible.boundingBox())!.y - (await results.boundingBox())!.y)).toBeLessThan(2);
  await panel.getByRole('link', { name: 'Back to results', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect.poll(() => results.evaluate((node, start) => Math.abs(node.scrollTop - start), scrollTop)).toBeLessThanOrEqual(2);

  await open.click();
  await panel.getByRole('link', { name: 'Open full page', exact: true }).click();
  await expect(page).toHaveURL(/#\/records\//);
  await expect(page.getByRole('heading', { name: 'Synthetic facility 009', exact: true })).toBeVisible();
  await expect(input).toHaveCount(0);
  expect(decodeURIComponent(page.url())).not.toContain('Synthetic facility 0');
  await page.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic facility 010', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to results', exact: true }).click();
  await expect(results).toBeVisible();
  await expect(page).toHaveURL(/country=US/);
  if (width === 1440) await expect(input).toHaveValue('Synthetic facility 0');
  await expect.poll(() => results.evaluate((node, start) => Math.abs(node.scrollTop - start), scrollTop)).toBeLessThanOrEqual(2);

  if (width === 390) {
    await input.click();
    const phoneSearch = page.locator('.phone-search');
    const phoneOpener = phoneSearch.getByRole('link', { name: 'Open full record: Synthetic facility 009', exact: true });
    await phoneOpener.click();
    await expect(panel.getByRole('heading', { name: 'Synthetic facility 009', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(phoneOpener).toBeFocused();
    await phoneSearch.getByRole('button', { name: 'Show on map: Synthetic facility 009', exact: true }).click();
  } else {
    await open.click();
    await expect(panel).toBeVisible();
    await panel.getByRole('link', { name: 'Open in Map', exact: true }).click();
  }
  await expect(page.locator('.map-summary').getByText('Synthetic facility 009', { exact: true })).toBeVisible();
  await expect(popup).toHaveCSS('font-size', '14px');
  await expect(panel).toHaveCount(0);
  await expect.poll(position).toEqual(expectedPosition(8));
  await expect(page).toHaveURL(new RegExp(`selected=${rows[8]!.facility_id}`));
});

test('record steps wait for imagery and reuse the decoded tiles when returning', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await install(page, 20);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/F2sAAAAASUVORK5CYII=', 'base64');
  let held = false;
  let releaseTile!: () => void;
  const gate = new Promise<void>(resolve => { releaseTile = resolve; });
  await page.route('**/World_Imagery/**', route => route.fulfill({ contentType: 'image/png', body: png }));
  await page.route('https://tile.openstreetmap.org/13/**', async route => {
    held = true;
    await gate;
    await route.fulfill({ contentType: 'image/png', body: png }).catch(() => {});
  });
  try {
    await page.goto(`./#/map?release_id=${release}&list=open`);
    await page.getByRole('link', { name: 'Open full record: Synthetic facility 001', exact: true }).click();
    const panel = page.locator('.map-record-panel');
    const tiles = panel.locator('.prepared-tile img');
    await expect(tiles).toHaveCount(9);
    await tiles.first().evaluate(node => { (node as HTMLElement).dataset.reusedTile = 'yes'; });
    await panel.getByRole('link', { name: 'Next', exact: true }).click();
    await expect.poll(() => held).toBe(true);
    await expect(panel.getByRole('heading', { name: 'Synthetic facility 001', exact: true })).toBeVisible();
    await expect(panel.locator('.public-record')).toHaveAttribute('aria-busy', 'true');
    releaseTile();
    await expect(panel.getByRole('heading', { name: 'Synthetic facility 002', exact: true })).toBeVisible();
    await expect(tiles).toHaveCount(9);
    await panel.getByRole('link', { name: 'Previous', exact: true }).click();
    await expect(panel.getByRole('heading', { name: 'Synthetic facility 001', exact: true })).toBeVisible();
    await expect(tiles.first()).toHaveAttribute('data-reused-tile', 'yes');
  } finally { releaseTile(); }
});

test('detached records use a fast random cursor and retain Previous and Next across reloads', async ({ page }) => {
  const calls = await install(page, 20);
  await page.addInitScript(cursor => { crypto.randomUUID = () => cursor as ReturnType<Crypto['randomUUID']>; }, rows[1]!.facility_id);
  await page.goto(`./#/records/${rows[0]!.facility_id}?profile=official&release_id=${release}`);
  const navigation = page.getByRole('navigation', { name: 'Record navigation' });
  await expect(navigation.getByRole('link', { name: 'Back to map', exact: true })).toBeVisible();
  const details = () => calls.filter(call => call.path.startsWith('/api/v2/locations/')).map(call => call.path);
  const list = () => calls.filter(call => call.path === '/api/v2/locations');
  const path = (index: number) => `/api/v2/locations/${rows[index]!.facility_id}`;
  await expect.poll(details).toEqual([0, 2, 3, 4].map(path));
  expect(list().map(call => call.params)).toEqual([{ profile: 'official', cursor: rows[1]!.facility_id, limit: '8', release_id: release }]);
  const next = navigation.getByRole('button', { name: 'Next (Random Record)', exact: true });
  for (const index of [2, 3, 4, 5, 6, 7]) {
    await next.click();
    await expect(page.getByRole('heading', { name: rows[index]!.canonical_name, exact: true })).toBeVisible();
  }
  const previous = navigation.getByRole('link', { name: 'Previous', exact: true });
  for (const index of [6, 5, 4]) {
    await previous.click();
    await expect(page.getByRole('heading', { name: rows[index]!.canonical_name, exact: true })).toBeVisible();
  }
  const saved = await page.evaluate(release => JSON.parse(localStorage.getItem(`uec-detached-record-history:${release}`) ?? '[]'), release);
  expect(saved).toEqual([0, 2, 3, 4, 5, 6, 7].map(index => rows[index]!.facility_id));
  calls.length = 0;
  await page.reload();
  await expect.poll(details).toEqual([4, 5, 3, 6, 2, 7, 0].map(path));
  expect(list()).toHaveLength(0);
  await previous.click();
  await expect(page.getByRole('heading', { name: rows[3]!.canonical_name, exact: true })).toBeVisible();
  await next.click();
  await expect(page.getByRole('heading', { name: rows[4]!.canonical_name, exact: true })).toBeVisible();
  expect(details().filter(url => url === path(3) || url === path(4))).toEqual([path(4), path(3)]);
  await expect(navigation.getByRole('link', { name: 'Back to results', exact: true })).toHaveCount(0);
});

for (const width of [390, 1440]) test(`Next loads a further results page at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const calls = await install(page, 20);
  await page.goto(`./#/map?release_id=${release}&list=open&lat=39.25&lon=-94.45&z=8`);
  if (width === 390) await page.getByRole('combobox', { name: 'Search across public release records' }).click();
  await page.getByRole('link', { name: 'Open full record: Synthetic facility 020', exact: true }).click();
  const panel = page.locator('.map-record-panel');
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 020', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 021', exact: true })).toBeVisible();
  expect(calls.filter(call => call.path === '/api/v2/locations' && call.params.cursor).map(call => call.params.cursor)).toEqual(['synthetic-page-two']);
  await panel.getByRole('link', { name: 'Previous', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 020', exact: true })).toBeVisible();
  await panel.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 021', exact: true })).toBeVisible();
  await panel.getByRole('link', { name: 'Back to results', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open full record: Synthetic facility 021', exact: true })).toBeVisible();
});

test('a direct approximate pin animates and only shows its popup above the visible pin', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await install(page);
  await page.goto(`./#/map?release_id=${release}&list=closed&lat=39.29&lon=-94.495&z=14`);
  const target = rows[9]!;
  const layers = ['approx-reference-pins', 'approx-reference-points'];
  await page.waitForFunction(({ id, layers }) => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.getLayer(layers[0]) && map.queryRenderedFeatures({ layers }).some((feature: any) => feature.properties.key === id);
  }, { id: target.facility_id, layers });
  const point = await page.evaluate(({ longitude, latitude }) => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const project = map.project([longitude, latitude]);
    const canvas = map.getCanvas().getBoundingClientRect();
    const easeTo = map.easeTo.bind(map);
    map.easeTo = (options: { duration?: number }) => {
      if (options.duration === 380) document.documentElement.dataset.pinAnimated = 'true';
      return easeTo(options);
    };
    return { x: canvas.left + project.x, y: canvas.top + project.y - 8 };
  }, { longitude: target.longitude, latitude: target.latitude });
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.map-summary strong')).toHaveText(target.canonical_name);
  await expect(page.locator('html')).toHaveAttribute('data-pin-animated', 'true');
  await expect.poll(() => page.evaluate(async latitude => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const data = await map.getSource('approximate-reference-area')?.getData();
    const north = data?.features[0]?.geometry.coordinates[0]?.[0]?.[1];
    return typeof north === 'number' ? Math.round((north - latitude!) * 111_195) : 0;
  }, target.latitude)).toBe(750);
  expect(await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getZoom())).toBe(14);
  const popup = page.locator('.map-summary');
  await expect(popup.getByRole('button', { name: 'Close record detail' })).toHaveCSS('width', '48px');
  await expect(popup).toHaveCSS('font-family', 'system-ui, sans-serif');
  await expect(popup.locator('.summary-category')).toHaveCSS('font-weight', '700');
  await expect(popup.getByRole('link', { name: 'View full record', exact: true })).toHaveText(target.canonical_name);
  await expect(popup.locator('.popup-description')).toBeVisible();
  const pinY = await page.evaluate(({ longitude, latitude }) => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.getCanvas().getBoundingClientRect().top + map.project([longitude, latitude]).y;
  }, target);
  const popupBox = (await popup.boundingBox())!;
  expect(pinY - popupBox.y - popupBox.height).toBeGreaterThanOrEqual(43);
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ center: [-97, 41] }));
  await expect(popup).toHaveCount(0);
});

for(const width of [390,1280])test(`a failed first search retains the map and retries without resetting it at ${width}px`,async({page})=>{
  const runtimeErrors:Error[]=[];page.on('pageerror',error=>runtimeErrors.push(error));
  await page.setViewportSize({width,height:844});await install(page);let failList=true;
  await page.route('**/api/v2/locations?**',route=>failList?route.fulfill({status:502,json:{}}):route.fallback());
  await page.goto(`./#/map?release_id=${release}&list=open&category=slaughter&lat=39.25&lon=-94.45&z=8`);
  const canvas=page.locator('.maplibregl-canvas');await expect(canvas).toBeVisible();
  await expect(page.locator('.search-error').filter({hasText:'Search unavailable'})).toBeVisible();
  expect(await page.locator('[data-record-id]').count()).toBe(0);
  await canvas.evaluate(node=>(window as any).__retainedFailureCanvas=node);
  const originalBox=await canvas.boundingBox();
  const camera=()=>page.evaluate(()=>{const map=(window as any).__UEC_LOCAL_PREVIEW_MAP__,center=map.getCenter();return[center.lat,center.lng,map.getZoom(),map.getPitch(),map.getBearing()];});
  const originalCamera=await camera();
  if(width<641){const handle=page.locator('.mobile-sheet-handle');await handle.focus();await page.keyboard.press('Home');}
  else await page.getByRole('button',{name:'Close workspace',exact:true}).click();
  const recovery=page.locator('.search-recovery');await expect(recovery).toBeVisible();
  await expect(recovery.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
  failList=false;await recovery.getByRole('button',{name:'Retry',exact:true}).click();
  await expect.poll(()=>page.locator('[data-record-id]').count()).toBe(22);
  await expect(recovery).toHaveCount(0);expect(await canvas.evaluate(node=>node===(window as any).__retainedFailureCanvas)).toBe(true);
  expect(await canvas.boundingBox()).toEqual(originalBox);
  expect(await camera()).toEqual(originalCamera);
  expect(new URL(page.url()).hash).toContain('category=slaughter');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(runtimeErrors).toHaveLength(0);
});

test('an unavailable release still hides the retained map instead of treating it as a retryable transport error',async({page})=>{
  await page.setViewportSize({width:390,height:844});await install(page);let retired=false;
  await page.route('**/api/v2/releases/manifest?**',route=>retired?route.fulfill({status:404,json:{}}):route.fallback());
  await page.route('**/api/v2/locations?**',route=>retired?route.fulfill({status:404,json:{}}):route.fallback());
  await open(page);await expect.poll(()=>page.locator('[data-record-id]').count()).toBe(100);
  retired=true;await page.getByRole('button',{name:'Search this area',exact:true}).click();
  await expect(page.locator('.resume-status')).toContainText('The public release could not be checked.');
  await expect(page.locator('.retained-map-content')).toBeHidden();
  await expect(page.locator('.maplibregl-canvas')).toBeHidden();
});

test('area overview uses the complete mapped set, category narrows both views, and update preserves query', async ({page}) => {
  await page.setViewportSize({width:1440,height:900}); const calls = await install(page); await open(page);
  const canvas = await page.locator('.map-stage').boundingBox();
  await page.getByRole('button',{name:'Search this area',exact:true}).click();
  await expect(page.locator('.results')).toBeVisible();
  const summary = page.locator('.area-summary'); await expect(summary.locator('.area-total strong')).toHaveText('130');
  await expect(page.locator('[data-record-id]')).toHaveCount(100);
  await expect(summary.locator('.area-details')).not.toHaveAttribute('open','');
  const first = page.locator('[data-record-id]').first();
  await expect(first).toBeInViewport(); expect((await first.boundingBox())!.height).toBeGreaterThan(44);
  expect((await page.locator('.record-list').boundingBox())!.height).toBeGreaterThan(1000);
  await expect(page.locator('.csv-download')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Fit results',exact:true})).toHaveCount(0);
  if(process.env.UEC_AREA_CAPTURE_DIR) {
    await expect.poll(() => page.evaluate(() => { const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return map?.getLayer('v1-source-pins') ? map.queryRenderedFeatures({layers:['v1-source-pins','approx-reference-pins','approx-reference-points']}).length : 0; }), {timeout:15_000}).toBeGreaterThan(0);
    await page.screenshot({path:`${process.env.UEC_AREA_CAPTURE_DIR}/area-desktop.png`});
  }
  await summary.locator('.area-details > summary').click(); await expect(summary.getByRole('button',{name:'Processing: 22',exact:true})).toBeVisible();
  await expect(summary.locator('.area-evidence')).toContainText('2 sources');
  await expect(summary.locator('dd')).toHaveText(['65','65']);
  await summary.getByRole('button',{name:'Processing: 22',exact:true}).click();
  await expect(summary.locator('.area-total strong')).toHaveText('22'); await expect(page.locator('[data-record-id]')).toHaveCount(22);
  await expect.poll(() => calls.filter(call => call.path === '/api/v2/map/matches').at(-1)?.params.category_keys).toBe('processing_and_preparation');
  await page.locator('#field-search').fill('Synthetic');
  await expect(summary.locator('.area-total strong')).toHaveText('22');
  const clear=page.getByRole('button',{name:'Clear map area',exact:true});await expect(clear).toHaveCSS('background-color','rgb(244, 242, 236)');await expect(clear).toHaveCSS('color','rgb(20, 20, 20)');
  await expect(page.locator('.scope-chip')).toHaveText('This map area×');await expect(page.getByRole('button',{name:'Explore full map',exact:true})).toHaveCount(0);
  await clear.click();await expect(page.locator('.results')).toBeVisible();await expect(summary).toHaveCount(0);await expect(page.locator('#field-search')).toHaveValue('Synthetic');await expect(page.locator('.filter-chips')).toContainText('Processing');
  await page.getByRole('button',{name:'Search this area',exact:true}).click();await expect(summary).toHaveCount(1);await page.locator('.filters > summary').click();await expect(page.locator('.scope-filter').getByRole('checkbox',{name:'This map area',exact:true})).toBeChecked();
  await page.locator('.scope-filter').getByRole('checkbox',{name:'This map area',exact:true}).focus();await page.keyboard.press('Space');await expect(summary).toHaveCount(0);await expect(page.locator('.scope-filter')).toHaveCount(0);await expect(page.locator('.filter-sheet')).toBeVisible();await expect(page.locator('.filters > summary')).toBeFocused();await page.getByRole('button',{name:'Show results',exact:true}).click();
  expect(await page.locator('.map-stage').boundingBox()).toEqual(canvas);
});

test('public exact destinations offer external maps while approximate records do not', async ({page}) => {
  await page.setViewportSize({width:390,height:844}); await install(page); await open(page);
  const handle = page.locator('.mobile-sheet-handle'); await handle.click(); await handle.focus(); await page.keyboard.press('End');
  await page.locator('[data-record-id]').nth(0).locator('.show-on-map').click(); await expect(handle).toHaveAttribute('data-sheet-state','expanded');
  const maps = page.getByRole('link',{name:'Open in maps',exact:true});
  await expect(maps).toHaveAttribute('href','https://www.google.com/maps/search/?api=1&query=39.2%2C-94.5');
  await expect(maps).toHaveAttribute('rel','noopener noreferrer'); await expect(maps).toHaveAttribute('referrerpolicy','no-referrer');
  if(process.env.UEC_AREA_CAPTURE_DIR) await page.screenshot({path:`${process.env.UEC_AREA_CAPTURE_DIR}/maps-mobile.png`});
  await page.locator('.back-to-results').click();
  await page.locator('[data-record-id]').nth(1).locator('.show-on-map').click(); await expect(maps).toHaveCount(0); await expect(page.getByRole('button',{name:'Show on map',exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test('pending and failed matching never leave a previous ready overview visible', async ({page}) => {
  await page.setViewportSize({width:1440,height:900}); await install(page); await open(page);
  await page.getByRole('button',{name:'Search this area',exact:true}).click(); await page.locator('#field-search').click();
  const summary = page.locator('.area-summary'); await expect(summary.locator('.area-total strong')).toHaveText('130');
  let fail: (() => void) | undefined;
  await page.route('**/api/v2/map/matches?**', async route => { await new Promise<void>(resolve => { fail = resolve; }); await route.fulfill({status:503,json:{error:{message:'Synthetic matching failure'}}}); });
  await page.locator('#field-search').fill('Synthetic facility 0');
  await expect(summary.getByText('Counting records…',{exact:true})).toBeVisible(); await expect(summary.locator('.area-total')).toHaveCount(0);
  await expect.poll(() => Boolean(fail)).toBe(true); fail!();
  await expect(summary.getByText('Area summary unavailable.',{exact:true})).toBeVisible(); await expect(summary.locator('.area-total')).toHaveCount(0);
});

for (const width of [320,390,1440]) test(`Places has a bounded unfilled chevron and usable expandable rows in German at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:900}); await page.addInitScript(() => localStorage.setItem('uec-language','de'));
  await install(page); await open(page);
  if(width <= 640) { await page.locator('.mobile-sheet-handle').click(); await page.locator('.mobile-sheet-handle').focus(); await page.keyboard.press('End'); }
  await page.locator('#field-search').fill('San');
  const places = page.locator('.place-suggestions'), expand = places.locator('.places-expand');
  await expect(expand).toBeVisible(); await expect(expand).toHaveAttribute('aria-expanded','false');
  const svg = (await expand.locator('svg').boundingBox())!, button = (await expand.boundingBox())!;
  expect(svg.width).toBe(16); expect(svg.height).toBe(16); expect(button.width).toBe(44); expect(button.height).toBe(44);
  expect(await expand.locator('svg').evaluate(node => getComputedStyle(node).fill)).toBe('none');
  await expect(places.locator('li:visible')).toHaveCount(1);
  await expand.click(); await expect(expand).toHaveAttribute('aria-expanded','true'); await expect(places.locator('li:visible')).toHaveCount(5);
  await expect(places.locator('li:visible').first().getByRole('button')).toHaveCount(2);
  const nearby = places.locator('li:visible').first().locator('.nearby-search');
  await expect(nearby.locator('.nearby-label')).toBeVisible();
  await expect(nearby).toContainText('In der Nähe suchen');
  await expect(nearby).toContainText('16 Meilen');
  expect((await nearby.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await nearby.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expand.click(); await expect(expand).toHaveAttribute('aria-expanded','false'); await expect(places.locator('li:visible')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  if(process.env.UEC_AREA_CAPTURE_DIR) await page.screenshot({path:`${process.env.UEC_AREA_CAPTURE_DIR}/places-${width}.png`});
});

for (const width of [320,1440]) test(`place nearby action keeps its displayed distance when applied at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:900});
  const calls = await install(page); await open(page);
  if(width <= 640) { await page.locator('.mobile-sheet-handle').click(); await page.locator('.mobile-sheet-handle').focus(); await page.keyboard.press('End'); }
  await page.locator('#field-search').fill('San');
  const places = page.locator('.place-suggestions');
  const picker = places.locator('.radius-choice select');
  await expect(picker.locator('option:checked')).toHaveText('16 miles');
  await expect(places.locator('.nearby-search').first().locator('.nearby-distance')).toHaveText('16 miles');
  await picker.selectOption('50');
  await expect(picker.locator('option:checked')).toHaveText('31 miles');
  const nearby = places.locator('.nearby-search').first();
  await expect(nearby.locator('.nearby-label')).toBeVisible();
  await expect(nearby.locator('.nearby-label')).toHaveText('Search nearby');
  await expect(nearby.locator('.nearby-distance')).toHaveText('31 miles');
  await expect(nearby).toHaveAttribute('aria-label', /Search nearby: .+, 31 miles/);
  await nearby.click();
  if(width <= 640) await expect(page.locator('.mobile-scope-toggle')).toContainText('31 miles');
  else await expect(page.locator('.scope-radius')).toHaveText('31 mile radius');
  await expect(page.locator('#field-search')).toHaveValue('');
  await expect.poll(() => calls.filter(call => call.path === '/api/v2/locations').at(-1)?.params.radius_km).toBe('50');
  expect(calls.filter(call => call.path === '/api/v2/locations').at(-1)?.params.q).toBeUndefined();
  await expect(page.locator(width <= 640 ? '.mobile-clear-scope' : '.scope-chip')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

for(const [width,height] of [[320,568],[390,844],[1280,620]]) test(`scoped search opens readable rows and paginates through the outer scroll at ${width}×${height}`,async({page})=>{
  await page.setViewportSize({width:width!,height:height!});await install(page);await open(page);
  await page.getByRole('button',{name:'Search this area',exact:true}).click();await expect(page.locator('.results')).toBeVisible();
  const handle=page.locator('.mobile-sheet-handle');if(width!<641) await expect(handle).toHaveAttribute('data-sheet-state','middle');
  const first=page.locator('[data-record-id]').first();await expect(first).toBeInViewport();
  const body=await page.locator('.list-content').boundingBox(),name=await first.locator('strong').boundingBox();
  expect(name!.y).toBeLessThan(body!.y+body!.height);expect((await first.boundingBox())!.height).toBeGreaterThan(44);
  expect(await page.locator('[data-record-id]').evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().height>=44))).toBe(true);
  await expect(page.locator('.activity-summary')).toHaveCount(0);
  expect((await page.locator(width!<641 ? '.mobile-search-context' : '.area-summary').boundingBox())!.height).toBeLessThan(150);
  if(process.env.UEC_AREA_CAPTURE_DIR)await page.screenshot({path:`${process.env.UEC_AREA_CAPTURE_DIR}/compact-${width}-${height}.png`});
  await page.locator('.load-more').scrollIntoViewIfNeeded();await page.locator('.load-more').click();await expect(page.locator('[data-record-id]')).toHaveCount(130);
  await page.locator('[data-record-id]').last().scrollIntoViewIfNeeded();await expect(page.locator('[data-record-id]').last()).toBeInViewport();
  expect(await page.locator('.list-content').evaluate(node=>node.scrollHeight>node.clientHeight)).toBe(true);
  expect(await page.locator(width!<641 ? '.mobile-record-list' : '.record-list').evaluate(node=>getComputedStyle(node).overflow)).toBe('visible');
  if(width!<641){await handle.focus();await page.keyboard.press('End');await page.locator('#field-search').fill('Synthetic');await page.locator('#field-search').press('Enter');await expect(handle).toHaveAttribute('data-sheet-state','expanded');await handle.focus();await page.keyboard.press('Home');await handle.click();await expect(handle).toHaveAttribute('data-sheet-state','middle');await page.getByRole('button',{name:'Clear map area',exact:true}).click();await expect(handle).toHaveAttribute('data-sheet-state','middle');await handle.focus();await page.keyboard.press('Home');await page.getByRole('button',{name:'Search this area',exact:true}).click();await expect(handle).toHaveAttribute('data-sheet-state','middle');}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});

test.describe('public mobile touch navigation', () => {
  test.skip(({browserName}) => browserName !== 'chromium', 'Touch drag fidelity uses Chromium input events.');
  test.use({ hasTouch: true, isMobile: true });
  for (const [width,height] of [[320,568],[390,844]]) test(`touch sheet keeps selection and map canvas through drag and rotation at ${width}px`, async ({page}) => {
    await page.setViewportSize({width:width!,height:height!}); await install(page); await open(page);
    const handle = page.locator('.mobile-sheet-handle'), canvas = page.locator('.maplibregl-canvas');
    const originalBox = await canvas.boundingBox();
    await canvas.evaluate(node => { (window as any).__touchOriginalCanvas = node; });
    await handle.tap(); await expect(handle).toHaveAttribute('data-sheet-state','middle');
    const session = await page.context().newCDPSession(page);
    async function drag(toY: number) {
      const box = (await handle.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let step=1;step<=8;step++) {
        await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(toY-y)*step/8}]});
        await page.waitForTimeout(20);
      }
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await drag(135); await expect(handle).toHaveAttribute('data-sheet-state','expanded');
    const record = page.locator('[data-record-id]').first(), id = await record.getAttribute('data-record-id');
    await record.locator('.show-on-map').tap(); await expect(handle).toHaveAttribute('data-sheet-state','expanded');
    expect(page.url()).toContain(`selected=${id}`);
    await drag(height!-12); await expect(handle).toHaveAttribute('data-sheet-state','collapsed');
    await expect(page.locator('.dossier')).toBeHidden();
    await handle.tap(); await expect(handle).toHaveAttribute('data-sheet-state','middle');
    await expect(page.locator('.dossier')).toBeVisible();
    expect(await canvas.evaluate(node => node === (window as any).__touchOriginalCanvas)).toBe(true);
    expect(await canvas.boundingBox()).toEqual(originalBox);
    await page.setViewportSize({width:844,height:390});
    await expect(handle).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({width:width!,height:height!});
    await expect(handle).toHaveAttribute('data-sheet-state','middle');
    expect(page.url()).toContain(`selected=${id}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await session.detach();
  });
});
