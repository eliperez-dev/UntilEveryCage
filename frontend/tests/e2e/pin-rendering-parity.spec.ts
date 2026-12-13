import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { installPublicPinFixture } from '../helpers/publicPinFixture';

test.setTimeout(90000);
async function setup(page: Page, pitch = 0, bearing = 0, width = 1000) {
  await page.addInitScript(() => performance.setResourceTimingBufferSize(3000));
  await page.setViewportSize({ width, height: 800 });
  await installPublicPinFixture(page, 3200, 0, i => i < 4 ? [5, 45] : i < 32 ? [5 + i % 8 * .004, 45 + Math.floor(i / 8) * .004] : [100 + i % 100 * .001, 30 + Math.floor(i / 100) * .001]);
  await page.evaluate(pitch => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    m.setTerrain(null); m.jumpTo({ center: [5, 45], zoom: 8, pitch, bearing: 0 });
    for (const layer of m.getStyle().layers) {
      if (layer.type === 'background') m.setPaintProperty(layer.id, 'background-color', '#f4f4f4');
      else if (layer.type !== 'custom' && !['locations', 'public-pin-stacks'].includes(layer.source)) m.setLayoutProperty(layer.id, 'visibility', 'none');
    }
  }, pitch);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Expand clusters at zoom', exact: true }).fill('4');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.waitForFunction(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return m.getSource('locations').getClusterOptions().clusterMaxZoom === 3 && m.isSourceLoaded('locations') && !m.isMoving(); });
  await page.evaluate(({ pitch, bearing }) => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ center: [5, 45.2], pitch, bearing }), { pitch, bearing });
  await page.waitForFunction(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return m.isSourceLoaded('locations') && !m.isMoving(); });
  await expect(page.locator('.native-cluster-motion')).not.toHaveAttribute('data-phase', /holding|moving/, { timeout: 15000 });
  await page.waitForFunction(() => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return m.queryRenderedFeatures({ layers: ['v1-source-pins', 'approx-reference-pins', 'public-pin-stack-count'] }).length >= 20;
  });
  await paint(page);
}
async function paint(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.once('render', () => { map.once('render', () => resolve()); map.triggerRepaint(); }); map.triggerRepaint();
  }));
  await page.waitForTimeout(200);
}
async function capture(page: Page) {
  const clip = await page.evaluate(() => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__, p = m.project([5, 45]), r = m.getCanvas().getBoundingClientRect();
    return { x: Math.round(r.x + p.x - 60), y: Math.round(r.y + p.y - 100), width: 140, height: 140 };
  });
  return page.screenshot({ clip, scale: 'css' });
}
async function difference(page: Page, a: Buffer, b: Buffer, allowEdgeSampling = false) {
  return page.evaluate(async ({ a, b, allowEdgeSampling }) => {
    const pixels = async (encoded: string) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + encoded; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, img.width, img.height).data;
    };
    const x = await pixels(a), y = await pixels(b); let different = 0;
    const delta = (i: number, j: number) => Math.max(...[0, 1, 2].map(c => Math.abs(x[i + c]! - y[j + c]!)));
    for (let i = 0; i < x.length; i += 4) if (delta(i, i) > 12) {
      // Canvas2D and WebGL sample the same raster edges differently. Permit
      // one physical pixel of edge sampling, never a different pin interior.
      let edge = false;
      if (allowEdgeSampling) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + (dy * 140 + dx) * 4;
        if (j >= 0 && j < y.length && delta(i, j) <= 20) edge = true;
      }
      if (!edge) different++;
    }
    return different;
  }, { a: a.toString('base64'), b: b.toString('base64'), allowEdgeSampling });
}

test('viewport expansion preserves the native pin pixels and tie order', async ({ page }, info) => {
  await setup(page);
  const before = await capture(page);
  const order = () => page.evaluate(() => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return m.queryRenderedFeatures({ layers: ['v1-source-pins'] }).map((f: any) => f.properties.key);
  });
  const beforeOrder = await order();
  expect(beforeOrder.length).toBeGreaterThan(8);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Pins in current view', exact: true }).fill('1000');
  await page.getByRole('slider', { name: 'Expand clusters at zoom', exact: true }).fill('9');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return m.getSource('locations').getClusterOptions().clusterMaxZoom === 8 && m.isSourceLoaded('locations') && !m.queryRenderedFeatures({ layers: ['clusters'] }).length;
  })).toBe(true);
  await expect(page.locator('.native-cluster-motion')).not.toHaveAttribute('data-phase', /holding|moving/);
  await page.waitForTimeout(500);
  const after = await capture(page);
  await writeFile(info.outputPath('native.png'), before); await writeFile(info.outputPath('comparison.png'), after);
  await info.attach('native', { body: before, contentType: 'image/png' });
  await info.attach('viewport', { body: after, contentType: 'image/png' });
  expect(await order()).toEqual(beforeOrder);
  expect(await difference(page, before, after)).toBe(0);
});

for (const [pitch, bearing] of [[0, 0], [55, 40]]) test(`a held pin matches native stacking, artwork and scale at pitch ${pitch}`, async ({ page }, info) => {
  await setup(page, pitch, bearing, pitch ? 1000 : 390);
  expect(await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getPitch())).toBeCloseTo(pitch);
  const before = await capture(page);
  await page.evaluate(async () => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const url = performance.getEntriesByType('resource').filter(e => e.name.includes('/nativeClusterMotion.ts')).at(-1)?.name ?? '/v2-preview/src/design-lab/components/nativeClusterMotion.ts';
    const { NativeClusterMotionController } = await import(url);
    const start = NativeClusterMotionController.prototype.onZoomStart;
    NativeClusterMotionController.prototype.onZoomStart = function (...args: any[]) { (window as any).__pinParityController = this; return start.apply(this, args); };
    m.fire('zoomstart');
    const c = (window as any).__pinParityController;
    c.cancel(true); const scene = c.capture();
    const pins = [...scene.values()].filter((n: any) => n.layer === 'v1-source-pins') as any[];
    const pin = [...pins].reverse().find(n => n.properties.category_key !== pins[0].properties.category_key)!;
    c.presentNodes = scene; c.options.duration = () => 1e9; c.unmask = () => {};
    c.motion = { direction: 'split', pairs: [{ parent: pin, child: pin }], parents: [], appearing: [], participantKeys: new Set([pin.key]), startedAt: performance.now() - 1e9 };
    c.mask(new Set([pin.key]), false); c.draw();
    m.triggerRepaint();
  });
  await page.waitForTimeout(300);
  const after = await capture(page);
  await writeFile(info.outputPath('native.png'), before); await writeFile(info.outputPath('comparison.png'), after);
  await info.attach('native', { body: before, contentType: 'image/png' });
  await info.attach('held', { body: after, contentType: 'image/png' });
  expect(await difference(page, before, after, true)).toBeLessThanOrEqual(20);
  // Prove this fixture detects the former always-on-top overlay ordering.
  await page.evaluate(() => {
    const c = (window as any).__pinParityController;
    c.composited.clear(); c.prepareComposite = () => true; c.applyMask(); c.draw();
    (window as any).__UEC_LOCAL_PREVIEW_MAP__.triggerRepaint();
  });
  await paint(page);
  expect(await difference(page, before, await capture(page), true)).toBeGreaterThan(50);
  await page.evaluate(() => {
    const c = (window as any).__pinParityController;
    delete c.unmask; c.unmask(true);
    (window as any).__UEC_LOCAL_PREVIEW_MAP__.triggerRepaint();
  });
  await expect(page.locator('.native-cluster-motion')).not.toHaveAttribute('data-phase', /holding|moving/);
  await paint(page);
  expect(await difference(page, before, await capture(page))).toBe(0);
});
