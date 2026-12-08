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
    const query = params.q?.toLowerCase();
    const filtered = rows.filter(row => (!query || row.facility_id === query || row.canonical_name.toLowerCase().includes(query)) &&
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
}

test('the floating record stays open across search and filters and supports move and resize', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await install(page);
  await page.goto(`./#/map?release_id=${release}&lat=39.25&lon=-94.45&z=8`);
  const toolbar = page.locator('.map-toolbar');
  const results = page.locator('aside.results');
  const close = toolbar.getByRole('button', { name: /Close search|Close workspace/ });
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toHaveCount(0);
  await expect(close).toHaveCount(0);
  const island = toolbar.locator('.search-island');
  const collapsedWidth = (await island.boundingBox())!.width;
  expect(collapsedWidth).toBeLessThanOrEqual(368);
  await expect(island).toHaveCSS('border-top-left-radius', '999px');
  await expect(toolbar.getByRole('combobox')).toHaveAttribute('placeholder', 'Name, place, or ID');
  await toolbar.getByRole('button', { name: 'Search map', exact: true }).click();
  expect((await island.boundingBox())!.width).toBeCloseTo(collapsedWidth);
  await expect(island).not.toHaveCSS('border-top-left-radius', '0px');
  await expect(close).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Filters', exact: true })).toHaveCount(0);
  await expect(results).toContainText('Results: 132 matching records');
  await expect(results.getByText('Search Results', { exact: true })).toHaveCount(0);
  await expect(results.getByRole('figure')).toHaveCount(0);
  await expect(results.getByRole('button', { name: 'Resize search panel' })).toHaveCount(0);
  const inputBox = (await island.boundingBox())!;
  const resultsBox = (await results.boundingBox())!;
  expect(resultsBox.x).toBeCloseTo(inputBox.x);
  expect(resultsBox.width).toBeCloseTo(inputBox.width);
  expect(resultsBox.y).toBeGreaterThan(inputBox.y + inputBox.height);
  await expect(results).not.toHaveCSS('border-top-left-radius', '0px');
  const filterButton = results.getByRole('button', { name: 'Filters', exact: true });
  await expect(filterButton.locator('svg')).toBeVisible();
  await results.getByRole('link', { name: 'Preview record: Synthetic facility 001' }).click();
  const record = page.locator('.map-record-panel');
  const heading = record.getByRole('heading', { name: 'Synthetic facility 001', exact: true });
  const canvas = page.locator('.map-stage');
  await expect(heading).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  await filterButton.click();
  const filters = page.locator('#public-map-filters');
  await expect(filters).toBeVisible();
  const clearFilters = results.getByRole('button', { name: 'Clear filters', exact: true });
  const backToResults = results.getByRole('button', { name: 'Back to results', exact: true });
  const clearBox = (await clearFilters.boundingBox())!;
  const backBox = (await backToResults.boundingBox())!;
  expect(clearBox.x).toBeLessThan(backBox.x);
  expect(clearBox.y).toBeCloseTo(backBox.y);
  await expect(results.getByText(/matching records/)).toHaveCount(0);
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
  await expect(results).toContainText('22 matching records');
  await page.goBack();
  await expect(results).toContainText('132 matching records');
  await close.click();
  await expect(close).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Filters/ })).toHaveCount(0);
  await expect(heading).toBeVisible();

  const paper = record.locator('.paper-surface');
  const originalFrame = (await record.boundingBox())!;
  const nav = record.getByRole('navigation');
  const documentScroll = record.locator('.map-record-scroll');
  const paperWidth = (await paper.boundingBox())!.width;
  expect(paperWidth).toBeCloseTo(await documentScroll.evaluate(node => node.clientWidth));
  expect(originalFrame.height).toBeCloseTo(canvasBox!.height - 24, 0);
  await expect(paper.locator('footer.record-id')).toContainText(rows[0]!.facility_id);
  await expect(nav.getByRole('button', { name: 'Close Record' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Move record window' })).toBeVisible();
  await expect(nav.getByRole('button', { name: /Zoom in|Zoom out/ })).toHaveCount(0);

  async function dragEdge(edge: string, dx: number, dy: number) {
    const box = (await record.locator(`[data-resize-edge="${edge}"]`).boundingBox())!;
    const { x, y } = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    return (await record.boundingBox())!;
  }
  const shortened = await dragEdge('s', 0, -180);
  expect(shortened.height).toBeCloseTo(originalFrame.height - 180, 0);
  const movedTop = await dragEdge('n', 0, 34);
  expect(movedTop.y).toBeCloseTo(shortened.y + 34, 0);
  expect(movedTop.y + movedTop.height).toBeCloseTo(shortened.y + shortened.height, 0);
  const movedLeft = await dragEdge('w', -60, 0);
  expect(movedLeft.x).toBeCloseTo(movedTop.x - 60, 0);
  expect(movedLeft.x + movedLeft.width).toBeCloseTo(movedTop.x + movedTop.width, 0);
  const movedRight = await dragEdge('e', -32, 0);
  expect(movedRight.width).toBeCloseTo(movedLeft.width - 32, 0);
  expect(movedRight.x).toBeCloseTo(movedLeft.x, 0);
  const move = record.getByRole('button', { name: 'Move record window', exact: true });
  await heading.scrollIntoViewIfNeeded();
  const titleBox = (await heading.boundingBox())!;
  const pointer = { x: titleBox.x + titleBox.width / 2, y: titleBox.y + titleBox.height / 2 };
  await page.mouse.move(pointer.x, pointer.y);
  await page.mouse.down();
  await page.mouse.move(pointer.x - movedRight.x + 12, pointer.y + 100, { steps: 8 });
  await page.mouse.up();
  const moved = (await record.boundingBox())!;
  expect(moved.x).toBeLessThan(originalFrame.x - 100);
  expect(moved.y).toBeGreaterThan(inputBox.y + inputBox.height);
  await move.focus();
  await page.keyboard.press('ArrowUp');
  const raised = (await record.boundingBox())!;
  expect(raised.y).toBeLessThan(moved.y);
  expect(raised.y).toBeGreaterThanOrEqual(inputBox.y + inputBox.height);

  const resize = record.getByLabel('Resize record window', { exact: true });
  await resize.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await record.boundingBox())!.width).toBeGreaterThan(moved.width);
  const beforeResize = (await record.boundingBox())!;
  const resizeBox = (await resize.boundingBox())!;
  const corner = { x: resizeBox.x + resizeBox.width / 2, y: resizeBox.y + resizeBox.height / 2 };
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x + 175, corner.y - 75, { steps: 6 });
  await page.mouse.up();
  const resized = (await record.boundingBox())!;
  expect(resized.width).toBeGreaterThan(beforeResize.width + 80);
  expect(resized.height).toBeLessThan(beforeResize.height);
  expect(await canvas.boundingBox()).toEqual(canvasBox);

  await record.getByRole('button', { name: 'Close Record', exact: true }).click();
  await expect(record).toHaveCount(0);
  await expect(results).toBeHidden();

  await toolbar.getByRole('button', { name: 'Search map', exact: true }).click();
  await results.getByRole('link', { name: 'Preview record: Synthetic facility 001' }).click();
  await expect(heading).toBeVisible();
  expect(await record.boundingBox()).toEqual(resized);
});

test('the masthead stays centered where it fits and leaves focused search on top in portrait', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await install(page);
  await open(page);
  const banner = page.getByRole('banner');
  const navigation = banner.getByRole('navigation', { name: 'Primary' });
  const brand = banner.getByRole('link', { name: 'Until Every Cage is Empty home' });
  const nav = (await navigation.boundingBox())!;
  const wordmark = (await brand.boundingBox())!;
  expect(nav.x + nav.width / 2).toBeCloseTo(640, 0);
  expect(nav.y + nav.height / 2).toBeCloseTo(wordmark.y + wordmark.height / 2, 0);

  await page.setViewportSize({ width: 574, height: 690 });
  await expect.poll(async () => (await navigation.boundingBox())!.y).toBeGreaterThan((await brand.boundingBox())!.y);
  const field = page.getByRole('combobox', { name: 'Search across public release records' });
  await field.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('autocomplete', 'off');
  await expect(field).toHaveAttribute('type', 'text');
  await expect(field).toHaveAttribute('inputmode', 'search');
  await expect.poll(() => field.evaluate(node => {
    const box = node.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node;
  })).toBe(true);
});

test('map search sends a pasted record ID to both results and pin matching', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const calls = await install(page);
  await open(page);
  const input = page.getByRole('combobox', { name: 'Search across public release records' });
  const recordId = rows[8]!.facility_id.toUpperCase();
  await input.fill(recordId);
  await input.press('Enter');
  const results = page.locator('aside.results');
  await expect(results).toContainText('1 matching record');
  await expect(results.getByRole('link', { name: 'Preview record: Synthetic facility 009', exact: true })).toBeVisible();
  await expect.poll(() => calls.filter(call => call.params.q === recordId).map(call => call.path).sort())
    .toEqual(['/api/v2/locations', '/api/v2/map/matches']);
});

test('browser Back and Forward restore committed searches without exposing their text', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await install(page);
  await page.goto(`./#/map?release_id=${release}&list=open&lat=39.25&lon=-94.45&z=8`);
  const input = page.getByRole('combobox', { name: 'Search across public release records' });
  const results = page.locator('aside.results');
  for (const [query, first] of [['Synthetic facility 00', 'Synthetic facility 001'], ['Synthetic facility 01', 'Synthetic facility 010']]) {
    await input.fill(query);
    await input.press('Enter');
    await expect(results.getByRole('link', { name: `Preview record: ${first}`, exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => JSON.stringify([location.href, history.state]))).not.toMatch(/synthetic(?:%20| )facility/i);
  await page.goBack();
  await expect(input).toHaveValue('Synthetic facility 00');
  await expect(results.getByRole('link', { name: 'Preview record: Synthetic facility 001', exact: true })).toBeVisible();
  await page.goForward();
  await expect(input).toHaveValue('Synthetic facility 01');
  await expect(results.getByRole('link', { name: 'Preview record: Synthetic facility 010', exact: true })).toBeVisible();
});

for (const width of [390, 1440]) test(`plain search results and record browsing preserve the filtered results at ${width}px`, async ({ page }) => {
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
  const row = (name: string) => results.getByRole('listitem').filter({ has: page.getByRole('link', { name: `Preview record: ${name}`, exact: true }) });
  const eligible = row('Synthetic facility 009');
  await expect(eligible).toBeVisible({ timeout: 15_000 });
  await expect(row('Synthetic facility 005')).toContainText('Storage');
  await expect(row('Synthetic facility 011')).toContainText('Other premises');
  await expect(results.getByRole('figure')).toHaveCount(0);
  const camera = await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return [map.getCenter().toArray(), map.getZoom()];
  });
  const position = () => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return { coordinates: map.getCenter().toArray().map((value: number) => Number(value.toFixed(3))), zoom: map.getZoom(), moving: map.isMoving() };
  });
  const expectedPosition = (index: number) => ({ coordinates: [rows[index]!.longitude, rows[index]!.latitude].map(value => Number(value!.toFixed(3))), zoom: rows[index]!.display_precision === 'approximate' ? 13 : 16, moving: false });
  const open = eligible.getByRole('link', { name: 'Preview record: Synthetic facility 009', exact: true });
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
    await page.locator('.map-toolbar').hover();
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
  const viewerToolbar = panel.getByRole('navigation');
  await expect(viewerToolbar.getByRole('link', { name: 'Previous', exact: true })).toBeVisible();
  await expect(viewerToolbar.getByRole('link', { name: 'Next', exact: true })).toBeVisible();
  expect((await viewerToolbar.boundingBox())!.height).toBeLessThanOrEqual(46);
  const copy = viewerToolbar.getByRole('button', { name: 'Copy link', exact: true });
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
    expect(searchBox.x).toBeGreaterThan(0);
    expect(panelBox.x).toBeGreaterThanOrEqual(searchBox.x + searchBox.width - 2);
    expect(panelBox.x + panelBox.width).toBeLessThan(width);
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
  await panel.getByRole('button', { name: 'Close Record', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect.poll(() => results.evaluate((node, start) => Math.abs(node.scrollTop - start), scrollTop)).toBeLessThanOrEqual(2);

  await open.click();
  await panel.getByRole('link', { name: 'Open full page', exact: true }).click();
  await expect(page).toHaveURL(/#\/records\//);
  await expect(page.getByRole('heading', { name: 'Synthetic facility 009', exact: true })).toBeVisible();
  await expect(input).toHaveCount(0);
  const fullPaper = page.locator('.public-record.paper-surface');
  await expect(fullPaper.locator('footer.record-id')).toContainText(rows[8]!.facility_id);
  await expect(page.getByRole('navigation', { name: 'Record navigation' }).getByRole('button', { name: /Zoom in|Zoom out/ })).toHaveCount(0);
  expect(decodeURIComponent(page.url())).not.toContain('Synthetic facility 0');
  await page.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic facility 010', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to map', exact: true }).click();
  await expect(results).toBeVisible();
  await expect(page).toHaveURL(/country=US/);
  if (width === 1440) await expect(input).toHaveValue('Synthetic facility 0');
  await expect.poll(() => results.evaluate((node, start) => Math.abs(node.scrollTop - start), scrollTop)).toBeLessThanOrEqual(2);

  if (width === 390) {
    await input.click();
    const phoneSearch = page.locator('.phone-search');
    const phoneOpener = phoneSearch.getByRole('link', { name: 'Preview record: Synthetic facility 009', exact: true });
    await phoneOpener.click();
    await expect(panel.getByRole('heading', { name: 'Synthetic facility 009', exact: true })).toBeVisible();
    await expect(panel.getByText('Open full page', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pin legend', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(page.getByRole('button', { name: 'Pin legend', exact: true })).toBeVisible();
    await pin.click();
  } else {
    await open.click();
    await expect(panel).toBeVisible();
    await pin.click();
  }
  await expect(page.locator('.map-summary').getByText('Synthetic facility 009', { exact: true })).toBeVisible();
  await expect(popup).toHaveCSS('font-size', '14px');
  await expect(panel).toHaveCount(0);
  await expect(results).toBeVisible();
  const searchBox = (await page.locator('aside.results').boundingBox())!;
  const popupBox = (await popup.boundingBox())!;
  if (width === 390) {
    expect(popupBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
    await expect(popup).toHaveClass(/map-summary-below/);
  } else {
    expect(popupBox.x).toBeGreaterThanOrEqual(searchBox.x + searchBox.width);
  }
  if (width === 1440) await expect.poll(position).toEqual(expectedPosition(8));
  else await expect.poll(async () => (await position()).zoom).toBe(16);
  await expect(page).toHaveURL(new RegExp(`selected=${rows[8]!.facility_id}`));

  await row('Synthetic facility 010').getByRole('link', { name: 'Preview record: Synthetic facility 010', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 010', exact: true })).toBeVisible();
  await expect(popup).toHaveCount(0);
  await expect(page).not.toHaveURL(/selected=/);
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
    await page.getByRole('link', { name: 'Preview record: Synthetic facility 001', exact: true }).click();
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
  await page.setViewportSize({ width: 390, height: 844 });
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
  await expect(next).toBeVisible();
  const back = (await navigation.getByRole('link', { name: 'Back to map', exact: true }).boundingBox())!;
  const copy = (await navigation.getByRole('button', { name: 'Copy link', exact: true }).boundingBox())!;
  expect(copy.y).toBe(back.y);
  expect(copy.width).toBeCloseTo(back.width);
  expect((await next.boundingBox())!.x).toBe(back.x);
  for (const index of [2, 3, 4, 5, 6, 7]) {
    await next.click();
    await expect(page.getByRole('heading', { name: rows[index]!.canonical_name, exact: true })).toBeVisible();
  }
  const previous = navigation.getByRole('link', { name: 'Previous', exact: true });
  const previousBox = (await previous.boundingBox())!;
  const nextBox = (await next.boundingBox())!;
  expect(previousBox.x).toBe(back.x);
  expect(nextBox.x).toBe(copy.x);
  expect(previousBox.y).toBe(nextBox.y);
  for (const index of [6, 5, 4]) {
    await previous.click();
    await expect(page.getByRole('heading', { name: rows[index]!.canonical_name, exact: true })).toBeVisible();
  }
  const saved = await page.evaluate(release => JSON.parse(localStorage.getItem(`uec-detached-record-history:${release}`) ?? '[]'), release);
  expect(saved).toEqual([0, 2, 3, 4, 5, 6, 7].map(index => rows[index]!.facility_id));
  calls.length = 0;
  await page.reload();
  await expect.poll(() => {
    // An in-flight prefetch from before reload may still arrive first.
    const requests = details();
    const firstRecord = requests.indexOf(path(4));
    return firstRecord < 0 ? [] : requests.slice(firstRecord);
  }).toEqual([4, 5, 3, 6, 2, 7, 0].map(path));
  expect(list()).toHaveLength(0);
  await previous.click();
  await expect(page.getByRole('heading', { name: rows[3]!.canonical_name, exact: true })).toBeVisible();
  await next.click();
  await expect(page.getByRole('heading', { name: rows[4]!.canonical_name, exact: true })).toBeVisible();
  expect(details().filter(url => url === path(3) || url === path(4))).toEqual([path(4), path(3)]);
  await expect(navigation.getByRole('link', { name: 'Back to map', exact: true })).toBeVisible();
});

for (const width of [390, 1440]) test(`Next loads a further results page at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const calls = await install(page, 20);
  await page.goto(`./#/map?release_id=${release}&list=open&lat=39.25&lon=-94.45&z=8`);
  if (width === 390) await page.getByRole('combobox', { name: 'Search across public release records' }).click();
  await page.getByRole('link', { name: 'Preview record: Synthetic facility 020', exact: true }).click();
  const panel = page.locator('.map-record-panel');
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 020', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 021', exact: true })).toBeVisible();
  expect(calls.filter(call => call.path === '/api/v2/locations' && call.params.cursor).map(call => call.params.cursor)).toEqual(['synthetic-page-two']);
  await panel.getByRole('link', { name: 'Previous', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 020', exact: true })).toBeVisible();
  await panel.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 021', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Close Record', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Preview record: Synthetic facility 021', exact: true })).toBeVisible();
});

for (const [width, height] of [[480, 360], [640, 400], [641, 400]] as const) test(`a short landscape map keeps search and the pin summary side by side at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await install(page);
  await page.goto(`./#/map?release_id=${release}&list=open&category=slaughter&lat=39.25&lon=-94.45&z=8`);
  const results = page.locator('aside.results');
  const pin = results.getByRole('button', { name: 'Show on map: Synthetic facility 001', exact: true });
  await pin.click();
  const summary = page.locator('.map-summary');
  await expect(summary.getByRole('link', { name: 'Open full record', exact: true })).toBeInViewport();
  const popupBox = (await summary.boundingBox())!;
  const mapBox = (await page.locator('.map-stage').boundingBox())!;
  expect(popupBox.y).toBeGreaterThanOrEqual(mapBox.y);
  const searchBox = (await page.locator('.search-island').boundingBox())!;
  expect(popupBox.x).toBeGreaterThanOrEqual(searchBox.x + searchBox.width);
  await expect(pin).toBeInViewport();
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
  await expect(popup.locator('.summary-title')).toHaveText(target.canonical_name);
  await expect(popup.getByRole('link', { name: 'Open full record', exact: true })).toHaveAttribute('href', new RegExp(target.facility_id));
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
  await expect(page.locator('.map-issue-bar').filter({hasText:'Search unavailable'})).toBeVisible();
  expect(await page.locator('[data-record-id]').count()).toBe(0);
  await canvas.evaluate(node=>(window as any).__retainedFailureCanvas=node);
  const originalBox=await canvas.boundingBox();
  const camera=()=>page.evaluate(()=>{const map=(window as any).__UEC_LOCAL_PREVIEW_MAP__,center=map.getCenter();return[center.lat,center.lng,map.getZoom(),map.getPitch(),map.getBearing()];});
  const originalCamera=await camera();
  await page.getByRole('button',{name:'Close workspace',exact:true}).click();
  const recovery=page.locator('.map-issue-bar').filter({hasText:'Search unavailable'});await expect(recovery).toBeVisible();
  await expect(recovery.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
  failList=false;await recovery.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(recovery).toHaveCount(0);
  await page.getByRole('button', { name: 'Search map', exact: true }).click();
  await expect(page.locator('aside.results')).toContainText('22 matching records');
  expect(await canvas.evaluate(node=>node===(window as any).__retainedFailureCanvas)).toBe(true);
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
  await open(page);
  await page.getByRole('button', { name: 'Search map', exact: true }).click();
  await expect(page.locator('aside.results')).toContainText('132 matching records');
  retired = true;
  const input = page.locator('#field-search');
  await input.fill('Synthetic');
  await input.press('Enter');
  await expect(page.getByRole('status', { name: 'The selected dataset could not be verified. Please retry.' })).toBeVisible();
  await expect(page.locator('.retained-map-content')).toBeHidden();
  await expect(page.locator('.maplibregl-canvas')).toBeHidden();
});

test('public exact destinations offer external maps while approximate records do not', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await install(page);
  await open(page);
  await page.getByRole('button', { name: 'Search map', exact: true }).click();
  const panel = page.locator('.map-record-panel');
  const maps = panel.getByRole('link', { name: 'Get directions', exact: true });
  await page.getByRole('link', { name: 'Preview record: Synthetic facility 001', exact: true }).click();
  await panel.getByRole('tab', { name: 'Location', exact: true }).click();
  await expect(maps).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=39.2%2C-94.5');
  await expect(maps).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(maps).toHaveAttribute('referrerpolicy', 'no-referrer');
  await panel.getByRole('link', { name: 'Next', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Synthetic facility 002', exact: true })).toBeVisible();
  await expect(maps).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test('desktop city suggestions use one localized list', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('uec-language', 'de'));
  const calls = await install(page);
  await open(page);
  await page.locator('#field-search').fill('San Diego');
  const suggestions = page.getByRole('listbox', { name: 'Suchvorschläge' });
  await suggestions.getByRole('option', { name: /^San Diego, California, United States Stadt$/ }).click();
  await expect.poll(() => calls.filter(call => call.params.q === 'San Diego').map(call => call.path).sort())
    .toEqual(['/api/v2/locations', '/api/v2/map/matches']);
  await expect(suggestions).toHaveCount(0);
  await expect(page.locator('.place-suggestions')).toHaveCount(0);
});

test.describe('public mobile touch navigation', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The touch viewport uses Chromium mobile emulation.');
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });
  test('the floating search fits through rotation and retains selection and the map canvas', async ({ page }) => {
    await install(page);
    await open(page);
    const header = page.getByRole('banner');
    const brand = header.getByRole('link', { name: 'Until Every Cage is Empty home', exact: true });
    await expect(brand).toHaveText('Until Every Cage is Empty');
    expect((await header.boundingBox())!.height).toBeLessThan(80);
    const canvas = page.locator('.maplibregl-canvas');
    await canvas.evaluate(node => { (window as any).__touchOriginalCanvas = node; });
    await page.getByRole('button', { name: 'Search map', exact: true }).tap();
    const results = page.locator('aside.results');
    await results.getByRole('button', { name: 'Show on map: Synthetic facility 001', exact: true }).tap();
    await expect(page.locator('.map-summary')).toContainText('Synthetic facility 001');
    await expect(results).toBeVisible();
    for (const [width, height] of [[568, 320], [320, 568]]) {
      await page.setViewportSize({ width: width!, height: height! });
      await expect(results).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`selected=${rows[0]!.facility_id}`));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await canvas.evaluate(node => node === (window as any).__touchOriginalCanvas)).toBe(true);
    }
  });
});
