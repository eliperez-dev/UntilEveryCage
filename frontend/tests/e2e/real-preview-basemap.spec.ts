import { test, expect } from '@playwright/test';
import { visibleBasemap } from '../helpers/visibleBasemap';

test('switching between Street and Satellite keeps the native projection', async ({ page }) => {
  test.skip(!process.env.UEC_REAL_PREVIEW_URL, 'Requires a populated local real preview');
  test.setTimeout(90_000);
  let feedRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/map/feed')) feedRequests++;
  });
  await page.goto('./#/map?z=8');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const mapStyle = page.getByRole('combobox', { name: 'Map layer behavior', exact: true });
  await expect(mapStyle).toHaveValue('automatic');
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.isStyleLoaded() && map.getLayer('clusters') && map.isSourceLoaded('locations');
  });
  const overlays = await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const style = map.getStyle();
    const layers = style.layers.map((layer: { id: string }) => layer.id);
    return ['clusters', 'aggregate-outer', 'approx-reference-points', 'source-coordinate-points'].map(id => layers.indexOf(id));
  });
  const raster = () => page.evaluate(visibleBasemap);
  expect((await raster()).tiles[0]).toContain('tile.openstreetmap.org');
  expect(overlays.every((index: number) => index >= 0)).toBe(true);
  await mapStyle.selectOption('satellite');
  await expect.poll(raster, { timeout: 35_000 }).toMatchObject({ tiles: [expect.stringContaining('World_Imagery')], pending: false });
  await mapStyle.selectOption('vector');
  await expect.poll(raster, { timeout: 35_000 }).toMatchObject({ tiles: [expect.stringContaining('tile.openstreetmap.org')], pending: false });
  expect(feedRequests).toBe(1);
});

test('unavailable satellite imagery leaves Street active', async ({ page }) => {
  test.skip(!process.env.UEC_REAL_PREVIEW_URL, 'Requires a populated local real preview');
  test.setTimeout(45_000);
  await page.route('**/World_Imagery/**', route => route.abort());
  await page.goto('./#/map?z=8');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const mapStyle = page.getByRole('combobox', { name: 'Map layer behavior', exact: true });
  await mapStyle.selectOption('satellite');
  await expect(page.getByRole('alert').filter({ hasText: 'Satellite imagery is unavailable' })).toBeVisible({ timeout: 30_000 });
  expect((await page.evaluate(visibleBasemap)).tiles[0]).toContain('tile.openstreetmap.org');
});
