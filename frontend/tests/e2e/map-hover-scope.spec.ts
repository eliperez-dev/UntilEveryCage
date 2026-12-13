import { expect, test, type Page } from '@playwright/test';

// Renderer tests use only synthetic public HTTP projections. The native map
// handle exists in development and is absent from production bundles.
const release = 'synthetic-hover-scope';
const id = '550e8400-e29b-41d4-a716-446655440000';
const point: [number, number] = [5, 45];
async function install(page: Page, precision = 'source_reported', filters = '', category = 'slaughter') {
  const state = { details: 0, pendingDetail: undefined as Promise<void> | undefined, feeds: 0 };
  const meta = { profile: 'official', release_id: release, ruleset_version: 'synthetic-rules', release_created_at: '2026-01-01T00:00:00Z' };
  const row = { facility_id: id, canonical_name: 'Synthetic <img src=x onerror=alert(1)> facility', country_code: 'BE', city: 'Synthetic city', category, taxonomy_display_category: category, taxonomy_primary_categories: [category], publication_profile: 'official', factual_review_status: 'reviewed', privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null, publication_warning: null, display_precision: precision, latitude: point[1], longitude: point[0], first_observed_at: null, last_observed_at: null, observation_count: 1, lifecycle_status: 'status_unknown', source_type: 'official', source_rights_status: 'cleared', provenance_source: null, release_id: release, release_ruleset_version: 'synthetic-rules', provenance_source_id: 'synthetic-source', provenance_source_name: 'Synthetic source', provenance_source_url: 'https://example.test/source', provenance_retrieved_at: '2026-01-01T00:00:00Z' };
  await page.route('https://**/*', route => route.abort());
  await page.route('**/api/v2/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const identity = { profile: 'official', release_id: release, manifest_sha256: 'a'.repeat(64), suppression_generation: 1 };
    if (path === '/api/v2/releases/manifest') return route.fulfill({ json: { api_version: 'v2', data: { ...identity, manifest: {} } } });
    if (path === '/api/v2/map/feed') { state.feeds++; return route.fulfill({ json: { api_version: 'v2', data: { type: 'FeatureCollection', features: [{ type: 'Feature', id, geometry: { type: 'Point', coordinates: point }, properties: { facility_id: id, source_id: 'synthetic-source', country_code: 'BE', category_key: category, category_keys: [category], precision, weight: 1 } }] }, meta: { ...identity, feature_count: 1, public_record_count: 1, unmapped_count: 0, release_label: 'Synthetic release', dataset_version: 'synthetic' } } }); }
    // Simulate a public pin outside the already loaded result page.
    if (path === '/api/v2/locations') return route.fulfill({ json: { api_version: 'v2', data: [{ ...row, facility_id: '550e8400-e29b-41d4-a716-446655440001', canonical_name: 'Another synthetic result' }], meta: { ...meta, coverage_note: 'Synthetic renderer checks.', next_cursor: null, total_count: 2 } } });
    if (path === `/api/v2/locations/${id}`) {
      state.details++; expect(url.searchParams.get('release_id')).toBe(release);
      await state.pendingDetail;
      return route.fulfill({ json: { api_version: 'v2', data: row, meta } });
    }
    if (path === '/api/v2/map/matches') return route.fulfill({ json: { api_version: 'v2', data: { facility_ids: [id] }, meta: { ...identity, total_count: 1, mapped_count: 1 } } });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto(`./#/map?release_id=${release}&lat=45&lon=5&z=12${filters}`);
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.getLayer('v1-source-pins') && map.isSourceLoaded('locations') && !map.isMoving();
  });
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.queryRenderedFeatures({ layers: ['v1-source-pins', 'approx-reference-pins', 'approx-reference-points'] }).length > 0;
  });
  return state;
}
async function pointAtPin(page: Page, verticalOffset = 14) {
  const pixel = await page.evaluate(coordinates => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__, p = map.project(coordinates), box = map.getCanvas().getBoundingClientRect();
    return { x: p.x + box.x, y: p.y + box.y };
  }, point);
  await page.mouse.move(pixel.x, pixel.y - verticalOffset);
  return { ...pixel, y: pixel.y - verticalOffset };
}

for (const width of [390, 1440]) test(`selected pin leaves room for its complete popup at ${width}px and after resize`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await install(page);
  const pin = await pointAtPin(page);
  await page.mouse.click(pin.x, pin.y);
  const popup = page.locator('.map-summary');
  await expect(popup).toBeVisible();
  const placement = () => page.evaluate(coordinates => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__, point = map.project(coordinates);
    const popup = document.querySelector('.map-summary')!.getBoundingClientRect();
    const toolbar = document.querySelector('.map-toolbar')!.getBoundingClientRect();
    const content = document.querySelector('.map-summary-content')!;
    return { moving: map.isMoving(), belowCenter: point.y - map.getCanvas().clientHeight / 2,
      headroom: popup.top - toolbar.bottom, clipped: content.scrollHeight - content.clientHeight, zoom: map.getZoom() };
  }, point);
  await expect.poll(placement).toMatchObject({ moving: false, clipped: 0, zoom: 12 });
  expect((await placement()).belowCenter).toBeGreaterThan(60);
  expect((await placement()).headroom).toBeGreaterThanOrEqual(8);
  await page.setViewportSize({ width, height: 740 });
  await expect.poll(placement).toMatchObject({ moving: false, clipped: 0, zoom: 12 });
  expect((await placement()).headroom).toBeGreaterThanOrEqual(8);
  const canvas = await page.locator('.maplibregl-canvas').boundingBox();
  await page.mouse.move(canvas!.x + canvas!.width * .85, canvas!.y + canvas!.height * .85);
  await page.mouse.down(); await page.mouse.move(canvas!.x + canvas!.width * .65, canvas!.y + canvas!.height * .85, { steps: 8 }); await page.mouse.up();
  await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving());
  const center = await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getCenter().toArray());
  await page.setViewportSize({ width, height: 800 });
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getCenter().toArray())).toEqual(center);
});

test('pointer movement leaves the map quiet and a cold approximate click opens the vetted summary', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await install(page, 'approximate');
  const pixel = await pointAtPin(page);
  await page.waitForTimeout(300);
  expect(state.details).toBe(0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.locator('.pin-hover-halo')).toHaveCount(0);

  let finishDetail!: () => void;
  state.pendingDetail = new Promise(resolve => { finishDetail = resolve; });
  const summary = page.locator('.map-summary');
  await page.mouse.click(pixel.x, pixel.y);
  await expect.poll(() => state.details).toBeGreaterThan(0);
  await expect(summary).toHaveCount(0);
  finishDetail();
  await expect(summary.locator('strong')).toHaveText('Synthetic <img src=x onerror=alert(1)> facility');
  await expect(summary.locator('img')).toHaveCount(0);
  await expect(summary.locator('.summary-locality')).toHaveText('Synthetic city, Belgium');
  await expect(summary.locator('.summary-category')).toHaveText('Slaughter');
  await expect(summary.locator('.popup-description')).toHaveText('Slaughterhouses are places where animals are killed for meat.');
  await expect(summary.getByRole('link', { name: 'Open full record' })).toBeVisible();
});
test('pin-size tuning changes art without changing the source', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await install(page);
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty('v1-source-pins', 'icon-size'))).toBe(0.45);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#shared-tools-menu .debug-tools > summary').click();
  await page.getByText('Map tuning', { exact: true }).click();
  const slider = page.locator('#pin-scale'); await expect(slider).toHaveValue('0.9');
  await page.evaluate(() => {
    const source = (window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('locations');
    (window as any).__syntheticSourceChanges = 0;
    for (const method of ['setData', 'setClusterOptions']) { const original = source[method].bind(source); source[method] = (...args: any[]) => { (window as any).__syntheticSourceChanges++; return original(...args); }; }
  });
  await slider.fill('1.2');
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty('v1-source-pins', 'icon-size'))).toBe(0.6);
  expect(await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty('v1-source-shadows', 'icon-size'))).toBe(1.2);
  expect(await page.evaluate(() => (window as any).__syntheticSourceChanges)).toBe(0); expect(state.feeds).toBe(1);
});

for (const precision of ['source_reported', 'approximate', 'city']) test(`ordinary display controls keep ${precision} pins selectable and sync with debug/reset`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await install(page, precision, '&category=slaughter&country=BE');
  const camera = await page.evaluate(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return [m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()]; });
  const beforeHash = new URL(page.url()).hash;
  await page.evaluate(() => {
    const source = (window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('locations');
    (window as any).__syntheticDisplayChanges = { data: 0, clusters: 0 };
    for (const [method, key] of [['setData', 'data'], ['setClusterOptions', 'clusters']]) { const original = source[method].bind(source); source[method] = (...args: any[]) => { (window as any).__syntheticDisplayChanges[key]++; return original(...args); }; }
  });
  const more = page.getByRole('button', { name: 'Settings', exact: true }); await more.click();
  await expect(page.locator('#map-clustering-choice')).toHaveValue('auto');
  await expect(page.getByRole('slider', { name: 'Icon size', exact: true })).toHaveValue('0.9');
  await page.getByRole('slider', { name: 'Icon size', exact: true }).fill('1.2');
  const layer = 'v1-source-pins';
  await expect.poll(() => page.evaluate(target => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty(target, 'icon-size'), layer)).toBe(0.6);
  expect(await page.evaluate(() => (window as any).__syntheticDisplayChanges)).toEqual({ data: 0, clusters: 0 });
  expect(await page.evaluate(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return [m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()]; })).toEqual(camera);
  expect(new URL(page.url()).hash).toBe(beforeHash); expect(state.feeds).toBe(1);
  await more.click(); const pixel = await pointAtPin(page, 0);
  await page.mouse.click(pixel.x, pixel.y); await expect.poll(() => new URL(page.url()).hash).toContain(`selected=${id}`);
  await more.click(); await page.locator('#map-clustering-choice').selectOption('off');
  // Automatic mode already disables clustering for this singleton.
  expect(await page.evaluate(() => (window as any).__syntheticDisplayChanges.clusters)).toBe(0);
  await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving());
  const resetCamera = await page.evaluate(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return [m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()]; });
  await page.locator('#shared-tools-menu .debug-tools > summary').click(); await page.getByText('Map tuning', { exact: true }).click();
  await expect(page.locator('#cluster-mode')).toHaveValue('off'); await expect(page.locator('#pin-scale')).toHaveValue('1.2');
  await page.getByRole('button', { name: 'Reset temporary settings', exact: true }).click();
  await expect(page.locator('#cluster-mode')).toHaveValue('auto'); await expect(page.locator('#pin-scale')).toHaveValue('0.9');
  await page.getByRole('button', { name: 'Close debug menu', exact: true }).click();
  await expect(page.locator('#map-clustering-choice')).toHaveValue('auto');
  await expect(page.getByRole('slider', { name: 'Icon size', exact: true })).toHaveValue('0.9');
  expect(await page.evaluate(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return [m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()]; })).toEqual(resetCamera);
  expect(new URL(page.url()).hash).toContain('category=slaughter'); expect(new URL(page.url()).hash).toContain('country=BE'); expect(state.feeds).toBe(1);
});

for (const precision of ['source_reported','approximate','city']) test(`Processing keeps graphite artwork in ${precision} pins`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width:1440, height:900 });
    await install(page, precision, '', 'processing_and_preparation');
    await expect.poll(() => page.evaluate(() => {
      const map=(window as any).__UEC_LOCAL_PREVIEW_MAP__;
      return map.queryRenderedFeatures({ layers:['v1-source-pins','approx-reference-pins','approx-reference-points'] })
        .some((feature:any)=>map.style.getLayer(feature.layer.id).layout.get('icon-image').evaluate(feature).name==='v1-pin-graphite');
    })).toBe(true);
    if (precision==='source_reported') await page.screenshot({path:testInfo.outputPath('processing-graphite-pin.png')});
});
