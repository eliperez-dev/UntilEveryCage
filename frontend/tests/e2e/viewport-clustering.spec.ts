import { expect as baseExpect, test, type Page } from '@playwright/test';
import { installPublicPinFixture } from '../helpers/publicPinFixture';

// Software-rendered WebKit needs additional native placement time. Exact counts
// and the no-rebuild assertions remain the same across browsers.
const expect = baseExpect.configure({ timeout: 15000 });
test.setTimeout(90000);
test('fast zoom-out never reveals distant shared locations as unclustered pins', async ({ page }) => {
  await page.addInitScript(() => performance.setResourceTimingBufferSize(3000));
  await page.setViewportSize({ width: 1280, height: 844 });
  await installPublicPinFixture(page, 3200, 0, i => i < 200
    ? [5 + Math.floor(i / 2) % 20 * .005, 45 + Math.floor(i / 40) * .005]
    : [100 + Math.floor((i - 200) / 2) % 20 * .005, 30 + Math.floor((i - 200) / 40) * .005], 200);
  await page.evaluate(() => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    m.setTerrain(null); m.jumpTo({ center: [5, 45], zoom: 8, pitch: 0, bearing: 0 });
  });
  await expect.poll(async () => (await scene(page)).pins).toBe(100);
  expect(await page.evaluate(() => !!(window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('public-pin-stacks'))).toBe(false);
  await page.evaluate(async () => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/nativeClusterMotion.ts'))!.name;
    const { NativeClusterMotionController } = await import(url);
    const audit = { frames: 0, nativeDistant: 0, overlayDistant: 0 }; (window as any).__distantSharedAudit = audit;
    const draw = NativeClusterMotionController.prototype.drawNode;
    NativeClusterMotionController.prototype.drawNode = function (...args: any[]) {
      if (args[6] === 'icon' && args[1].properties.sharedPointKey && args[1].coordinates[0] > 60 && args[5] > .01) audit.overlayDistant++;
      return draw.apply(this, args);
    };
    m.on('render', () => {
      audit.frames++;
      audit.nativeDistant += m.queryRenderedFeatures({ layers: ['v1-source-pins', 'public-pin-stack-count'].filter(id => m.getLayer(id)) }).filter((f: any) => f.properties.sharedPointKey && f.geometry.coordinates[0] > 60
        && !m.getFeatureState({ source: f.source, id: f.id }).__uecClusterMotionHidden).length;
    });
    m.easeTo({ zoom: 2, duration: 250, easing: (t: number) => t });
  });
  await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving() && !document.querySelector('.native-cluster-motion')?.hasAttribute('data-phase'));
  await expect.poll(async () => (await scene(page)).clusters).toBeGreaterThan(0);
  const audit = await page.evaluate(() => (window as any).__distantSharedAudit);
  expect(audit.frames).toBeGreaterThan(2); expect(audit.nativeDistant).toBe(0); expect(audit.overlayDistant).toBe(0);
});
if (process.env.UEC_VIEWPORT_VIDEO === '1') test.use({ video: { mode: 'on', size: { width: 1280, height: 844 } } });
async function scene(page: Page) {
  return page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const features = map.queryRenderedFeatures({ layers: ['clusters', 'v1-source-pins'].filter(id => map.getLayer(id)) })
      .filter((f: any) => f.id === undefined || !map.getFeatureState({ source: f.source, id: f.id }).__uecClusterMotionHidden);
    return { clusters: features.filter((f: any) => f.properties.cluster).length,
      pins: new Set(features.filter((f: any) => !f.properties.cluster).map((f: any) => f.properties.key)).size,
      clusteredIndex: map.getSource('locations').getClusterOptions().cluster };
  });
}
async function install(page: Page, width = 1280, shared = false, spread = false) {
  await page.setViewportSize({ width, height: 844 });
  const requests = await installPublicPinFixture(page, 3200, 0, i => {
    if (i < 900) return shared ? [5, 45] : spread ? [3.5 + i % 30 * .1, 43.5 + Math.floor(i / 30) * .1]
      : [4.985 + i % 30 * .001, 44.985 + Math.floor(i / 30) * .001];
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
    return map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).some((f: any) => f.properties.count === 900);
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

test.describe('viewport motion continuity', () => {
  for (const shared of [false, true]) test(`sparse panning keeps the same pin scene without intermediate reclustering (${shared ? 'shared' : 'individual'})`, async ({ page }) => {
    await install(page, 1280, shared);
    await expect.poll(async () => (await scene(page)).pins).toBe(shared ? 1 : 900);
    await page.evaluate(async () => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__, actor = await map.getSource('locations').actorPromise;
      const send = actor.target.postMessage.bind(actor.target);
      (window as any).__viewportMotionAudit = { restores: 0, changes: 0, clusterFrames: 0, emptyPinFrames: 0 };
      actor.target.postMessage = (message: any, options: any) => {
        if (message.command === 'uec-native-viewport-v1' && message.request?.action === 'display') {
          (window as any).__viewportMotionAudit.changes++;
          if (message.request.ordinals === null) (window as any).__viewportMotionAudit.restores++;
        }
        return send(message, options);
      };
      map.on('render', () => {
        const visible = map.queryRenderedFeatures({ layers: ['clusters'] }).filter((f: any) => !map.getFeatureState({ source: f.source, id: f.id }).__uecClusterMotionHidden);
        if (visible.length) (window as any).__viewportMotionAudit.clusterFrames++;
        const pins = map.queryRenderedFeatures({ layers: ['v1-source-pins'] })
          .filter((f: any) => !map.getFeatureState({ source: f.source, id: f.id }).__uecClusterMotionHidden);
        if (!pins.length) (window as any).__viewportMotionAudit.emptyPinFrames++;
      });
      map.panTo([9, 45], { duration: 1800 });
    });
    await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving());
    await expect.poll(async () => (await scene(page)).pins).toBe(shared ? 1 : 900);
    const audit = await page.evaluate(() => (window as any).__viewportMotionAudit);
    expect(audit.restores, 'a sparse pan must never temporarily restore the clustered hierarchy').toBe(0);
    expect(audit.clusterFrames, 'no cluster may flash in place of pins while the viewport remains sparse').toBe(0);
    expect(audit.emptyPinFrames, 'the retained pins must remain painted throughout a sparse pan').toBe(0);
  });

  test('crossing the native zoom cutoff does not invent a viewport merge', async ({ page }) => {
    await install(page, 1280, false, true);
    await expect.poll(async () => (await scene(page)).pins).toBe(900);
    await page.evaluate(() => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      (window as any).__viewportCutoffAudit = { mergeFrames: 0, clusterFrames: 0 };
      map.on('render', () => {
        const audit = (window as any).__viewportCutoffAudit;
        if (document.querySelector('.native-cluster-motion')?.getAttribute('data-direction') === 'merge') audit.mergeFrames++;
        if (map.queryRenderedFeatures({ layers: ['clusters'] }).some((f: any) => !map.getFeatureState({ source: f.source, id: f.id }).__uecClusterMotionHidden)) audit.clusterFrames++;
      });
      map.easeTo({ zoom: 9.2, duration: 1400 });
    });
    await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving());
    await expect.poll(async () => (await scene(page)).pins).toBeGreaterThan(0);
    await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.easeTo({ zoom: 8.8, duration: 700 }));
    await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving());
    await expect.poll(async () => (await scene(page)).pins).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__viewportCutoffAudit)).toEqual({ mergeFrames: 0, clusterFrames: 0 });
  });

  test('a reversed zoom settles directly into sparse pins while panning continues', async ({ page }) => {
    await install(page);
    await expect.poll(async () => (await scene(page)).pins).toBe(900);
    await page.evaluate(() => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      map.easeTo({ zoom: 3.5, duration: 1100 });
      setTimeout(() => map.easeTo({ zoom: 8, center: [6, 45], duration: 900 }), 400);
    });
    await page.waitForFunction(() => !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isZooming());
    await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.panTo([6.4, 45], { duration: 10000 }));
    await expect.poll(async () => (await scene(page)).pins).toBe(900);
    await expect(page.locator('.native-cluster-motion')).not.toHaveAttribute('data-phase', 'holding');
    expect(await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving()), 'continued panning must not postpone the zoom handoff').toBe(true);
  });

  test('changing the zoom cutoff preserves an already sparse display', async ({ page }) => {
    await install(page, 1280, false, true);
    await expect.poll(async () => (await scene(page)).pins).toBe(900);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('slider', { name: 'Expand clusters at zoom', exact: true }).fill('10');
    await expect.poll(async () => (await scene(page)).pins).toBe(900);
    await page.waitForFunction(() => {
      const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      return m.getSource('locations').getClusterOptions().clusterMaxZoom === 9 && m.isSourceLoaded('locations');
    });
    await expect.poll(async () => (await scene(page)).pins).toBe(900);
    expect((await scene(page)).clusters).toBe(0);
  });
});
