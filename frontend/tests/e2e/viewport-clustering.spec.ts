import { expect as baseExpect, test, type Page } from '@playwright/test';
import { installPublicPinFixture } from '../helpers/publicPinFixture';

// Software-rendered WebKit needs additional native placement time. Exact counts
// and the no-rebuild assertions remain the same across browsers.
const expect = baseExpect.configure({ timeout: 15000 });
test.setTimeout(90000);
async function scene(page: Page) {
  return page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const features = map.queryRenderedFeatures({ layers: ['clusters', 'v1-source-pins', 'approx-reference-pins', 'public-pin-stack-count'].filter(id => map.getLayer(id)) })
      .filter((f: any) => f.id === undefined || !map.getFeatureState({ source: f.source, id: f.id }).__uecClusterMotionHidden);
    return { clusters: features.filter((f: any) => f.properties.cluster).length,
      pins: new Set(features.filter((f: any) => !f.properties.cluster).map((f: any) => f.properties.key)).size,
      clusteredIndex: map.getSource('locations').getClusterOptions().cluster };
  });
}
async function install(page: Page, width = 1280, shared = false) {
  await page.setViewportSize({ width, height: 844 });
  const requests = await installPublicPinFixture(page, 3200, 0, i => {
    if (i < 900) return shared ? [5, 45] : [4.985 + i % 30 * .001, 44.985 + Math.floor(i / 30) * .001];
    if (i < 2300) return [24.98 + i % 35 * .001, 44.98 + Math.floor((i - 900) / 35) * .001];
    return [100 + i % 30 * .001, 30 + Math.floor(i / 30) * .001];
  }, 1000);
  await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.setTerrain(null);
    const source = map.getSource('locations'), data = source.setData.bind(source), options = source.setClusterOptions.bind(source);
    (window as any).__viewportSourceWrites = { data: 0, options: 0 };
    source.setData = (...args: unknown[]) => { (window as any).__viewportSourceWrites.data++; return data(...args); };
    source.setClusterOptions = (...args: unknown[]) => { (window as any).__viewportSourceWrites.options++; return options(...args); };
    map.jumpTo({ center: [5, 45], zoom: 6, pitch: 0, bearing: 0 });
  });
  return requests;
}

for (const width of [1280, 390]) test(`automatic viewport expansion preserves the complete index on ${width}px`, async ({ page }) => {
  const requests = await install(page, width);
  await expect.poll(async () => (await scene(page)).pins).toBe(900);
  expect(await scene(page)).toMatchObject({ clusters: 0, clusteredIndex: true });
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.panTo([25, 45], { duration: 400 }));
  await expect.poll(async () => (await scene(page)).clusters).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.panTo([5, 45], { duration: 400 }));
  await expect.poll(async () => (await scene(page)).pins).toBe(900);
  expect(await page.evaluate(() => (window as any).__viewportSourceWrites)).toEqual({ data: 0, options: 0 });
  expect(requests.feeds).toBe(1);
});

test('viewport settings persist and forced clustering wins over the viewport rule', async ({ page }) => {
  await install(page);
  await expect.poll(async () => (await scene(page)).pins).toBe(900);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const viewport = page.getByRole('slider', { name: 'Pins in current view', exact: true });
  await expect(viewport).toHaveValue('1000');
  await viewport.fill('500');
  await expect.poll(async () => (await scene(page)).clusters).toBeGreaterThan(0);
  await viewport.fill('1000');
  await expect.poll(async () => (await scene(page)).pins).toBe(900);
  await page.getByLabel('Clustering', { exact: true }).selectOption('on');
  await expect(viewport).toBeDisabled();
  await expect.poll(async () => (await scene(page)).clusters).toBeGreaterThan(0);
  await page.getByLabel('Clustering', { exact: true }).selectOption('auto');
  await expect.poll(async () => (await scene(page)).pins).toBe(900);
  await viewport.fill('0');
  await expect.poll(async () => (await scene(page)).clusters).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('uec-map-display-settings')!).clusterViewportCount)).toBe(0);
});

test('a shared-location badge remains one pin below the zoom cutoff and remains clickable', async ({ page }) => {
  await install(page, 390, true);
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.queryRenderedFeatures({ layers: ['public-pin-stack-count'] }).some((f: any) => f.properties.count === 900);
  })).toBe(true);
  await expect.poll(() => scene(page)).toMatchObject({ clusters: 0, pins: 1, clusteredIndex: true });
  await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__, point = map.project([5, 45]);
    map.fire('click', { point: { x: point.x, y: point.y - 13 }, lngLat: map.getCenter(), originalEvent: new MouseEvent('click') });
  });
  await expect(page.locator('.public-overlap-panel')).toBeVisible();
});

test('new filter membership replaces a viewport scene without retaining old pins', async ({ page }) => {
  const state = await install(page);
  await expect.poll(async () => (await scene(page)).pins).toBe(900);
  state.onlyFirst = true;
  await page.getByRole('combobox', { name: 'Search across public release records' }).fill('Synthetic facility 1');
  await expect.poll(async () => (await scene(page)).clusteredIndex).toBe(false);
  await expect.poll(async () => (await scene(page)).pins).toBe(1);
});
