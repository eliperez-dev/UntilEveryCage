import { expect, test } from '@playwright/test';
import releaseManifest from '../fixtures/release-map/manifest.json' with { type: 'json' };
import { visibleBasemap } from '../helpers/visibleBasemap';

async function installWorldFixture(page: import('@playwright/test').Page) {
  const transparent = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    return canvas.toDataURL('image/png').split(',')[1]!;
  }), 'base64');
  await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ contentType: 'image/png', body: transparent }));
  await page.route('https://server.arcgisonline.com/**', route => route.fulfill({ contentType: 'image/png', body: transparent }));
  const elevation = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const context = canvas.getContext('2d')!; context.fillStyle = 'rgb(128,0,0)'; context.fillRect(0, 0, 512, 512);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }), 'base64');
  await page.route('https://tiles.mapterhorn.com/**', route => route.fulfill({ contentType: 'image/png', body: elevation }));
  await page.route(url => url.pathname === '/api/v2/releases/manifest', route => route.fulfill({ json: releaseManifest }));
  await page.route(url => url.pathname === '/api/v2/map/feed', route => route.fulfill({ json: {
    api_version: 'v2', data: { type: 'FeatureCollection', features: [] }, meta: {
      profile: 'official', release_id: 'synthetic-release-2026-09', manifest_sha256: 'a'.repeat(64), suppression_generation: 7,
      feature_count: 0, public_record_count: 0, unmapped_count: 0, release_label: 'Synthetic world test', dataset_version: 'synthetic-test',
    },
  } }));
  await page.route(url => url.pathname === '/api/v2/locations', route => route.fulfill({ json: { api_version: 'v2', data: [], meta: { profile: 'official', release_id: 'synthetic-release-2026-09', ruleset_version: 'rules-v1', coverage_note: 'Synthetic world test.', total_count: 0, next_cursor: null } } }));
}

for (const pitch of [0,55]) test(`satellite imagery stays backed by bounded local tiles through detailed ${pitch ? '3D' : '2D'} zoom`, async ({ page }, testInfo) => {
  // Linux software rendering took 43s and 20s for the first two 3D zooms.
  // Keep the continuous three-zoom functional journey; hosted performance is
  // checked separately. The 2D journey retains its existing deadline.
  test.setTimeout(pitch ? 180_000 : 90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  // The bundled fallback is real; external detail tiles are deterministic.
  // Live provider availability is checked in the hosted review instead.
  await installWorldFixture(page);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } }); });
  const ranges: string[] = [], whole: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/world-baseline/') && request.url().endsWith('.bin'))
      (request.headers().range ? ranges : whole).push(request.url());
  });
  await page.goto('./#/map?release_id=synthetic-release-2026-09&lat=48&lon=10&z=8');
  await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__?.isStyleLoaded());
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map layer behavior', exact: true }).selectOption('satellite');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  const raster = () => page.evaluate(visibleBasemap);
  await expect.poll(raster, { timeout: 30_000 }).toMatchObject({ tiles: [expect.stringContaining('World_Imagery')], pending: false, loaded: true });
  const { active: base } = await raster();
  // Each mode exercises all three zoom changes and the actual fallback. Keep
  // the 3D case's first flat-to-tilted transition, without charging both modes'
  // software-rendering work against one shared test deadline.
  for (const zoom of [9, 7, 10]) {
    await page.evaluate(({ zoom, pitch }) => (window as any).__UEC_LOCAL_PREVIEW_MAP__.easeTo({ zoom, pitch, duration: 450 }), { zoom, pitch });
    await page.waitForFunction(({ expectedPitch, base }) => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      return !map.isMoving() && map.isSourceLoaded(base) && map.isSourceLoaded('world-satellite')
        && (!expectedPitch || Boolean(map.getTerrain() && map.getSource('mapterhorn-terrain') && map.isSourceLoaded('mapterhorn-terrain')));
    }, { expectedPitch: pitch, base });
  }
  if (pitch) expect(await page.evaluate(() => Boolean((window as any).__UEC_LOCAL_PREVIEW_MAP__.getTerrain()))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`satellite-${pitch ? '3d' : '2d'}.png`) });
  // Remove detail only: the same high-zoom viewport must keep actual coarse
  // imagery, rather than revealing the flat Natural Earth backing.
  await page.evaluate(base => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.setPaintProperty(base, 'raster-opacity', 0);
    map.setPaintProperty('transport', 'raster-opacity', 0);
  }, base);
  await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.isSourceLoaded('world-satellite'));
  const fallback = await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__, style = map.getStyle();
    const layer = style.layers.find((layer: any) => layer.id === 'world-satellite');
    const manager = map.style.tileManagers['world-satellite'];
    return { maxzoom: style.sources['world-satellite'].maxzoom, layerMaxzoom: layer.maxzoom ?? null,
      opacity: map.getPaintProperty('world-satellite', 'raster-opacity'),
      overviewMaxzoom: style.sources['world-satellite-overview'].maxzoom,
      overviewOpacity: map.getPaintProperty('world-satellite-overview', 'raster-opacity'),
      adaptiveImagery: !map.getSource('world-satellite').calculateTileZoom && !map.getSource('base').calculateTileZoom,
      fixedFacilityZoom: Boolean(map.getSource('locations').calculateTileZoom),
      visible: layer.layout.visibility, tiles: manager.getRenderableIds().length,
      zooms: manager.getRenderableIds().map((id: string) => manager.getTileByID(id)?.tileID?.canonical?.z).filter((z: unknown) => typeof z === 'number') };
  });
  expect(fallback).toMatchObject({ maxzoom: 5, layerMaxzoom: null, visible: 'visible', opacity: 1,
    overviewMaxzoom: 0, overviewOpacity: 1, adaptiveImagery: true, fixedFacilityZoom: true });
  expect(fallback.tiles).toBeGreaterThan(0);
  expect(fallback.zooms.every((zoom: number) => zoom <= 5)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`satellite-fallback-${pitch ? '3d' : '2d'}.png`) });
  await page.evaluate(base => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.setPaintProperty(base, 'raster-opacity', 1); map.setPaintProperty('transport', 'raster-opacity', .72);
  }, base);
  expect(whole).toHaveLength(0);
  expect(ranges.length).toBeGreaterThan(0);
  expect(ranges.every(url => /-z[0-5]\./.test(url))).toBe(true);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#shared-tools-menu .debug-tools > summary').click();
  const debug = page.getByRole('complementary', { name: 'Debug menu', exact: true });
  await debug.locator('details.cache-controls > summary').click();
  if (pitch) {
    await expect(debug.locator('#debug-tile-fade')).toBeDisabled();
    await expect(debug.getByText('Unavailable with terrain', { exact: true })).toBeVisible();
  } else {
    await expect(debug.locator('#debug-tile-fade')).toBeEnabled();
    await expect(debug.getByText('Unavailable with terrain', { exact: true })).toBeHidden();
  }
});

test('real local world streets and satellite warm through z5 and survive a full reload', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await installWorldFixture(page);
  const wholeRequests: string[] = [];
  page.on('request', request => { if (request.url().includes('/world-baseline/') && request.url().endsWith('.bin') && !request.headers().range) wholeRequests.push(request.url()); });
  await page.goto('./#/map?release_id=synthetic-release-2026-09&lat=48&lon=10&z=4');
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.getLayer('world-streets-roads') ? map.queryRenderedFeatures({ layers: ['world-streets-roads'] }).length : 0;
  }), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.getLayer('world-streets-labels') ? map.queryRenderedFeatures({ layers: ['world-streets-labels'] }).length : 0;
  }), { timeout: 15_000 }).toBeGreaterThan(0);
  const cacheStats = () => page.evaluate(async () => {
    const cache = await caches.open('uec-world-baseline-v1'), keys = await cache.keys();
    const values = await Promise.all(keys.map(async key => (await cache.match(key))?.arrayBuffer()));
    return { entries: keys.length, bytes: values.reduce((sum, value) => sum + (value?.byteLength ?? 0), 0), local: keys.every(key => new URL(key.url).origin === location.origin) };
  });
  await expect.poll(cacheStats, { timeout: 30_000 }).toEqual({ entries: 12, bytes: 16899100, local: true });
  await page.screenshot({ path: testInfo.outputPath('world-streets.png') });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Map layer behavior', exact: true }).selectOption('satellite');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.getLayoutProperty('world-satellite', 'visibility') === 'visible' && map.getLayoutProperty('world-streets-roads', 'visibility') === 'none';
  })).toBe(true);
  await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__?.isStyleLoaded());
  await page.screenshot({ path: testInfo.outputPath('world-satellite.png') });
  wholeRequests.length = 0;
  await page.reload();
  await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__?.isStyleLoaded());
  await expect.poll(cacheStats).toEqual({ entries: 12, bytes: 16899100, local: true });
  expect(wholeRequests).toHaveLength(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#shared-tools-menu .debug-tools > summary').click();
  const debug = page.getByRole('complementary', { name: 'Debug menu', exact: true });
  await debug.locator('details.cache-controls > summary').click();
  await debug.locator('#debug-world-zoom').press('Home');
  await debug.locator('#debug-world-satellite-zoom').press('Home');
  await expect.poll(cacheStats).toEqual({ entries: 2, bytes: 72567, local: true });
  await debug.locator('#debug-world-budget').press('Home');
  await debug.locator('#debug-world-satellite-zoom').press('End');
  await debug.locator('#debug-world-zoom').press('End');
  await expect.poll(cacheStats, { timeout: 15_000 }).toEqual({ entries: 11, bytes: 7877453, local: true });
  await debug.getByLabel('Preload world map', { exact: true }).uncheck();
  await expect(debug.locator('#debug-world-zoom')).toBeDisabled();
  await debug.getByRole('button', { name: 'Clear world map cache', exact: true }).click();
  await expect.poll(cacheStats).toEqual({ entries: 0, bytes: 0, local: true });
  await debug.getByRole('button', { name: 'Reset cache controls', exact: true }).click();
  await expect.poll(cacheStats, { timeout: 15_000 }).toEqual({ entries: 12, bytes: 16899100, local: true });
});

test('world warm-up does not wait for unrelated raster requests', async ({ page }) => {
  await installWorldFixture(page);
  const pending: import('@playwright/test').Route[] = [];
  await page.route('https://tile.openstreetmap.org/**', route => { pending.push(route); });
  await page.route('https://server.arcgisonline.com/**', route => { pending.push(route); });
  try {
    await page.goto('./#/map?release_id=synthetic-release-2026-09&lat=48&lon=10&z=13');
    await page.waitForFunction(() => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      return map?.getLayer('clusters') && map.isSourceLoaded('locations');
    });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('#shared-tools-menu .debug-tools > summary').click();
    const debug = page.getByRole('complementary', { name: 'Debug menu', exact: true });
    await debug.locator('details.cache-controls > summary').click();
    await debug.locator('#debug-world-zoom').press('Home');
    await debug.locator('#debug-world-satellite-zoom').press('Home');
    await expect.poll(() => pending.length).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open('uec-world-baseline-v1');
      return (await cache.keys()).length;
    }), { timeout: 15_000 }).toBe(2);
    expect(await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.isSourceLoaded('base'))).toBe(false);
  } finally { await Promise.allSettled(pending.map(route => route.abort())); }
});

test('fresh mobile world warm-up caches streets through z4 and satellite through z5', async ({ page }) => {
  test.setTimeout(45_000);
  await page.setViewportSize({ width: 375, height: 844 });
  await installWorldFixture(page);
  const wholeRequests: string[] = [];
  page.on('request', request => { if (request.url().includes('/world-baseline/') && request.url().endsWith('.bin') && !request.headers().range) wholeRequests.push(request.url()); });
  await page.goto('./#/map?release_id=synthetic-release-2026-09&lat=48&lon=10&z=7');
  await expect.poll(() => page.evaluate(async () => {
    const cache = await caches.open('uec-world-baseline-v1'), keys = await cache.keys();
    const values = await Promise.all(keys.map(async key => (await cache.match(key))?.arrayBuffer()));
    return { entries: keys.length, bytes: values.reduce((sum, value) => sum + (value?.byteLength ?? 0), 0) };
  }), { timeout: 30_000 }).toEqual({ entries: 11, bytes: 7877453 });
  expect(wholeRequests).toHaveLength(11);
  expect(wholeRequests.filter(url => /-z5\./.test(url))).toHaveLength(1);
  expect(wholeRequests.find(url => /-z5\./.test(url))).toContain('satellite');
});

test('Save-Data skips background world downloads after the map becomes idle', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } }); });
  await installWorldFixture(page);
  const wholeRequests: string[] = [];
  page.on('request', request => { if (request.url().includes('/world-baseline/') && request.url().endsWith('.bin') && !request.headers().range) wholeRequests.push(request.url()); });
  await page.goto('./#/map?release_id=synthetic-release-2026-09&lat=48&lon=10&z=7');
  await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__?.isStyleLoaded());
  await page.evaluate(() => new Promise<void>(resolve => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.once('idle', () => requestIdleCallback(() => requestIdleCallback(() => resolve(), { timeout: 2000 }), { timeout: 2000 }));
    map.triggerRepaint();
  }));
  expect(wholeRequests).toHaveLength(0);
  expect(await page.evaluate(async () => (await (await caches.open('uec-world-baseline-v1')).keys()).length)).toBe(0);
});
