import { expect, test, type Page } from '@playwright/test';
import { installPublicPinFixture as install } from '../helpers/publicPinFixture';

const point: [number, number] = [5, 45];
const id = (i: number) => `550e8400-e29b-41d4-a716-${i.toString(16).padStart(12, '0')}`;
async function clickPoint(page: Page, verticalOffset = 13, coordinates: [number, number] = point) {
  const p = await page.evaluate(({ coordinates, verticalOffset }) => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__, p = m.project(coordinates), r = m.getCanvas().getBoundingClientRect(); return { x: r.x + p.x, y: r.y + p.y - verticalOffset }; }, { coordinates, verticalOffset });
  await page.mouse.click(p.x, p.y);
}
async function camera(page: Page) { return page.evaluate(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return [m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()]; }); }

const overlap = (page: Page) => page.locator('.public-overlap-panel');
const members = (page: Page) => page.locator('.overlap-member');
const marker = (page: Page) => page.locator('.overlap-keyboard-marker');

for (const sharedInFront of [false, true]) test(`shared and individual pins follow the same depth order (shared in front: ${sharedInFront})`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const back: [number, number] = [5, 45], front: [number, number] = [5, 44.99915];
  await install(page, 3, 0, i => i < 2 ? sharedInFront ? front : back : sharedInFront ? back : front);
  await expect(marker(page)).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.queryRenderedFeatures({ layers: ['v1-source-pins'] }).length)).toBe(2);
  const clip = await page.evaluate(coordinates => {
    const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__, p = m.project(coordinates), r = m.getCanvas().getBoundingClientRect();
    return { x: Math.round(r.x + p.x - 2), y: Math.round(r.y + p.y - 23), width: 4, height: 4 };
  }, front);
  const both = await page.screenshot({ clip, scale: 'css' });
  await page.evaluate(key => (window as any).__UEC_LOCAL_PREVIEW_MAP__.setFilter('v1-source-pins', ['==', ['get', 'key'], key]), sharedInFront ? id(1) : id(3));
  await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.queryRenderedFeatures({ layers: ['v1-source-pins'] }).length === 1);
  expect((await page.screenshot({ clip, scale: 'css' })).equals(both)).toBe(true);
});

async function waitForMarker(page: Page, count: number) {
  await expect.poll(() => page.evaluate(expected => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.hasImage('v1-pin-shared-point-' + expected)
      && map.getLayer('v1-source-pins')
      && map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).some((feature: any) => feature.properties.count === expected);
  }, count)).toBe(true);
  await expect(marker(page)).toHaveCount(1);
  const originalPins = await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.queryRenderedFeatures({ layers: ['v1-source-pins', 'v1-source-shadows', 'approx-reference-pins', 'approx-reference-shadows', 'source-coordinate-points'] }).filter((f: any) => !f.properties.sharedPointKey).length;
  });
  expect(originalPins).toBe(0);
}

for (const width of [1440, 390]) test("a foreground pin covers the rear count at " + width + "px", async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await install(page, 4, 0, i => [point[0], point[1] - Math.floor(i / 2) * 0.00085]);
  await expect(marker(page)).toHaveCount(2);
  const clip = await page.evaluate(coordinates => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const canvas = map.getCanvas().getBoundingClientRect();
    const rear = map.project(coordinates);
    return { x: Math.round(canvas.left + rear.x) - 2, y: Math.round(canvas.top + rear.y - 22) - 2, width: 4, height: 4 };
  }, point);

  // The rear count lands inside the solid head of the marker in front.
  const occluded = await page.screenshot({ clip, scale: 'css' });
  await page.evaluate(front => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.setFilter('v1-source-pins', ['==', ['get', 'key'], front]);
  }, id(3));
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return [...new Set(map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).map((feature: any) => feature.properties.key))];
  })).toEqual([id(3)]);
  const frontOnly = await page.screenshot({ clip, scale: 'css' });
  expect(occluded.equals(frontOnly)).toBe(true);
});

for (const mobile of [false, true]) test(`overlap marker opens its records with a fixed camera on ${mobile ? 'phone' : 'desktop'}`, async ({ page }, info) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  const state = await install(page, 8);
  await waitForMarker(page, 8);
  const before = await camera(page);
  await clickPoint(page);
  await expect(overlap(page)).toBeVisible();
  await expect(overlap(page).getByRole('heading')).toContainText('8');
  await expect(members(page)).toHaveCount(8);
  await expect(members(page).nth(1)).toContainText('Synthetic facility 2');
  await expect(members(page).first()).toBeFocused();
  await expect(overlap(page)).toHaveCSS('background-color', 'rgb(28, 28, 28)');
  await expect(overlap(page)).toHaveCSS('color-scheme', 'dark');
  const frame = (await overlap(page).boundingBox())!;
  const canvas = (await page.locator('.maplibregl-canvas').boundingBox())!;
  if (mobile) {
    expect(frame.width).toBeCloseTo(canvas.width, 0);
    expect(frame.y + frame.height).toBeCloseTo(canvas.y + canvas.height, 0);
  } else {
    const pin = (await marker(page).boundingBox())!;
    expect(frame.x).toBeGreaterThan(pin.x + pin.width / 2);
    expect(frame.width).toBeLessThanOrEqual(304);
  }
  expect(await camera(page)).toEqual(before);
  await page.screenshot({ path: info.outputPath(mobile ? 'overlap-phone.png' : 'overlap-desktop.png') });
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.panBy([72, -36], { duration: 0 }));
  await expect(overlap(page)).toBeVisible();
  await expect(members(page).nth(1)).toContainText('Synthetic facility 2');
  if (!mobile) expect((await overlap(page).boundingBox())!.x).not.toBeCloseTo(frame.x, 0);
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ zoom: 13 }));
  await expect(overlap(page)).toBeVisible();
  await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.panBy([map.getCanvas().clientWidth * 2, 0], { duration: 0 });
  });
  await expect(overlap(page)).toBeHidden();
  await page.evaluate(center => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ center, zoom: 12 }), point);
  await expect(overlap(page)).toBeVisible();
  await expect(members(page)).toHaveCount(8);
  await members(page).nth(1).click();
  await expect(overlap(page)).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toContain(`#/records/${id(2)}`);
  await expect(page.getByRole('heading', { name: 'Synthetic facility 2', exact: true })).toBeVisible();
  await expect(page.locator('.map-summary')).toHaveCount(0);
  const back = page.getByRole('link', { name: 'Back to map' });
  await expect(back).toHaveAttribute('href', new RegExp(`overlap=${id(1)}`));
  await back.click();
  await expect(overlap(page)).toBeVisible();
  expect(await camera(page)).toEqual(before);
  expect(state.feeds).toBe(1);
  expect(state.privateRequests).toBe(0);
});

for (const count of [214, 614]) test(`${count} records stay keyboard reachable without rebuilding the map source`, async ({ page }) => {
  await page.setViewportSize(count === 614 ? { width: 320, height: 568 } : { width: 1440, height: 900 });
  const state = await install(page, count);
  await waitForMarker(page, count);
  const before = await camera(page);
  await marker(page).press('Enter');
  await expect(overlap(page)).toBeVisible();
  await page.evaluate(() => {
    const source = (window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('locations');
    const original = source.setData.bind(source);
    (window as any).__overlapSourceWrites = 0;
    source.setData = (...args: any[]) => { (window as any).__overlapSourceWrites++; return original(...args); };
  });
  await expect(members(page)).toHaveCount(count);
  await members(page).first().press('End');
  const last = members(page).last();
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await last.press('ArrowUp');
  await expect(members(page).nth(count - 2)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(members(page).first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(overlap(page)).toHaveCount(0);
  await expect(marker(page)).toBeFocused();
  expect(await camera(page)).toEqual(before);
  expect(await page.evaluate(() => (window as any).__overlapSourceWrites)).toBe(0);
  expect(state.feeds).toBe(1);
  expect(state.privateRequests).toBe(0);
  expect(state.detailRequests).toBeLessThan(30);
});

test('nearby pins at distinct coordinates stay separate', async ({ page }) => {
  await install(page, 2, 0, i => [point[0] + i * 0.00001, point[1]]);
  await expect(marker(page)).toHaveCount(0);
  await clickPoint(page);
  await expect(overlap(page)).toHaveCount(0);
  await expect(page.locator('.map-summary')).toBeVisible();
});

for (const width of [390, 1440]) test(`single record popups fit above below-center pins at ${width}px and after resizing`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const state = await install(page, 1);
  await clickPoint(page);
  await expect.poll(() => new URL(page.url()).hash).toContain(`selected=${id(1)}`);
  await expect(overlap(page)).toHaveCount(0);
  await expect(page.locator('.map-summary')).toBeVisible();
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
  expect(state.feeds).toBe(1);
});

test('shared locations keep the teal pin and shadow below the clustering cutoff', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await install(page, 18);
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty('v1-source-pins', 'icon-size'))).toBeCloseTo(.46);
  const more = page.getByRole('button', { name: 'Settings', exact: true });
  await more.click();
  await page.locator('#map-clustering-choice').selectOption('on');
  await more.click();
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ zoom: 4 }));
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.queryRenderedFeatures({ layers: ['v1-source-pins'] }).length)).toBeGreaterThan(0);
  await expect(marker(page)).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.queryRenderedFeatures({layers:['v1-source-pins']}).every((f: any) => Boolean(f.properties.sharedPointKey));
  })).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.queryRenderedFeatures({layers:['v1-source-shadows']}).length)).toBeGreaterThan(0);
  const before = await camera(page);
  await clickPoint(page, 22);
  await expect(members(page)).toHaveCount(18);
  expect(await camera(page)).toEqual(before);
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.panBy([72, -36], { duration: 0 }));
  await expect(overlap(page)).toBeVisible();
  await expect(members(page)).toHaveCount(18);
});

for (const center of [[-118, 34], [145, -35]] as [number, number][]) test(`shared-location pin counts match their five members before and after cache restore at ${center[0]}`, async ({ page }) => {
  await install(page, 5, 0, () => center, 0, center);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#map-clustering-choice').selectOption('on');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  for (const restored of [false, true]) {
    if (restored) await page.reload();
    for (const zoom of [12, 4]) {
      await page.waitForFunction(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__?.isStyleLoaded());
      await page.evaluate(zoom => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ zoom }), zoom);
      await expect.poll(() => page.evaluate(() => {
        const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
        return map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).map((feature: any) => Number(feature.properties.representedCount ?? feature.properties.count));
      })).toEqual([5]);
      await clickPoint(page, 22, center);
      await expect(members(page)).toHaveCount(5);
      await expect(page.getByRole('heading', { name: '5 facilities at this location', exact: true })).toBeVisible();
      await overlap(page).getByRole('button', { name: 'Close overlapping records' }).click();
    }
  }
});

test('new query membership clears the old overlap and count', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await install(page, 81);
  await waitForMarker(page, 81);
  await clickPoint(page);
  await expect(overlap(page)).toBeVisible();
  state.onlyFirst = true;
  await page.locator('#field-search').fill('only first');
  await page.locator('#field-search').press('Enter');
  await expect(overlap(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('locations').getData().then((d: any) => d.features.length))).toBe(1);
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.queryRenderedFeatures({ layers: ['v1-source-pins'] }).filter((f: any) => f.properties.sharedPointKey).length)).toBe(0);
  await expect(marker(page)).toHaveCount(0);
  expect(state.privateRequests).toBe(0);
});


test('different shared locations form a geographic bubble that expands instead of opening records', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await install(page, 4, 0, i => [5 + Math.floor(i / 2) * .1, 45]);
  await page.evaluate(() => {
    const map=(window as any).__UEC_LOCAL_PREVIEW_MAP__, source=map.getSource('locations');
    const probe=(window as any).__expansionProbe={requests:0,result:null,clicks:0,hits:0};
    const original=source.getClusterExpansionZoom.bind(source);
    source.getClusterExpansionZoom=async (...args:any[])=>{probe.requests++;const zoom=await original(...args);probe.result=zoom;return zoom;};
    map.on('click',(event:any)=>{probe.clicks++;probe.hits=map.queryRenderedFeatures(event.point,{layers:['clusters']}).length;});
  });
  const settings = page.getByRole('button', {name:'Settings',exact:true});
  await settings.click();
  await page.locator('#map-clustering-choice').selectOption('on');
  await settings.click();
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({zoom:4}));
  await expect.poll(() => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.queryRenderedFeatures({layers:['clusters']}).map((f:any) => f.properties.sharedPointKey);
  })).toEqual(['']);
  await expect(marker(page)).toHaveCount(0);
  await page.waitForFunction(() => { const map=(window as any).__UEC_LOCAL_PREVIEW_MAP__; return !map.isMoving() && map.isSourceLoaded('locations') && map.areTilesLoaded(); });
  // Source readiness precedes the final symbol placement after changing
  // clustering and zoom. Click the settled geographic bubble.
  await page.evaluate(async () => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const settled = map.once('idle');
    map.triggerRepaint();
    await settled;
  });
  const zoomBefore = (await camera(page))[1];
  const position = await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const feature = map.queryRenderedFeatures({layers:['clusters']})[0];
    const p = map.project(feature.geometry.coordinates), rect = map.getCanvas().getBoundingClientRect();
    return {x:p.x+rect.left,y:p.y+rect.top};
  });
  await page.mouse.click(position.x,position.y);
  await expect.poll(() => page.evaluate(() => (window as any).__expansionProbe.requests)).toBe(1);
  await expect.poll(async () => (await camera(page))[1]).toBeGreaterThan(zoomBefore).catch(async error => {
    console.log('Synthetic expansion diagnostics',await page.evaluate(position=>({probe:(window as any).__expansionProbe,
      moving:(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving(),
      elements:document.elementsFromPoint(position.x,position.y).slice(0,5).map(e=>e.className)}),position));
    throw error;
  });
  await expect(overlap(page)).toHaveCount(0);
});

for (const width of [1280, 390]) test('shared-location pins join the settled cluster batch at ' + width + 'px', async ({ page }) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
  const state = await install(page, 3200, 0, i => i < 8 ? point
    : i < 20 ? [5.02 + (i - 8) * .002, 45.008] : [100 + i % 80 * .01, 25 + Math.floor(i / 80) * .01]);
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.isSourceLoaded('locations') && map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).some((f: any) => f.properties.count === 8);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ zoom: 8 }));
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return !map.isMoving() && map.isSourceLoaded('locations') && map.queryRenderedFeatures({ layers: ['clusters'] }).length;
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/nativeClusterMotion.ts'))!.name;
    const { NativeClusterMotionController } = await import(url);
    const original = NativeClusterMotionController.prototype.drawNode;
    NativeClusterMotionController.prototype.drawNode = function (...args: any[]) {
      if (args[1].layer === 'v1-source-pins' && args[5] > .01) (window as any).__stackBatch.blueFrames++;
      return original.apply(this, args);
    };
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.on('render', () => {
      const sample = (window as any).__stackBatch;
      if (!sample) return;
      const canvas = document.querySelector('.native-cluster-motion')!;
      if (canvas.hasAttribute('data-direction') && !sample.started) sample.started = performance.now();
      if (!map.isMoving() && sample.ended && performance.now() - sample.ended >= 140 && !canvas.hasAttribute('data-direction')) return;
      for (const feature of map.queryRenderedFeatures({ layers: [sample.target] })) {
        sample.checks++;
        const opacity = map.style.getLayer(feature.layer.id).paint.get('icon-opacity').evaluate(feature,
          map.getFeatureState({ source: feature.source, id: feature.id }));
        if (opacity > .01) sample.early++;
      }
    });
  });
  for (const zoom of [10, 8]) {
    await page.evaluate(zoom => {
      const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
      const sample = { target: zoom === 10 ? 'v1-source-pins' : 'clusters', checks: 0, early: 0, blueFrames: 0, ended: 0, started: 0 };
      (window as any).__stackBatch = sample;
      map.once('moveend', () => { sample.ended = performance.now(); });
      map.easeTo({ zoom, duration: 650 });
    }, zoom);
    await page.waitForFunction(() => {
      const sample = (window as any).__stackBatch;
      return sample.started && !(window as any).__UEC_LOCAL_PREVIEW_MAP__.isMoving()
        && !document.querySelector('.native-cluster-motion')?.hasAttribute('data-phase');
    });
    const sample = await page.evaluate(() => (window as any).__stackBatch);
    expect(sample.checks).toBeGreaterThan(0); expect(sample.early).toBe(0);
    expect(sample.blueFrames).toBeGreaterThan(0);
    expect(sample.started - sample.ended).toBeGreaterThanOrEqual(140);
  }
  expect(state.feeds).toBe(1);
  expect(await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.getSource('locations').serialize().promoteId;
  })).toBe('key');
});

test('shared-location pins also participate in an intermediate three-level checkpoint', async ({ page }) => {
  test.setTimeout(60000);
  await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
  await install(page, 3200, 0, i => i < 8 ? point
    : i < 20 ? [5.02 + (i - 8) * .002, 45.008] : [100 + i % 80 * .01, 25 + Math.floor(i / 80) * .01]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.jumpTo({ zoom: 8 }));
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return !map.isMoving() && map.isSourceLoaded('locations') && map.isSourceLoaded('locations');
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(async () => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/nativeClusterMotion.ts'))!.name;
    const { NativeClusterMotionController } = await import(url);
    const sample = { blueCheckpoint: false, ended: false };
    (window as any).__sharedCheckpoint = sample;
    const report = NativeClusterMotionController.prototype.report;
    NativeClusterMotionController.prototype.report = function (state: string) {
      if (state === 'playing' && this.targetZoom === 11 && map.isZooming()
        && this.motion.pairs.some((pair: any) => pair.child.layer === 'v1-source-pins' && pair.child.properties.count === 8)) sample.blueCheckpoint = true;
      return report.call(this, state);
    };
    map.once('zoomend', () => { sample.ended = true; });
    map.easeTo({ zoom: 12.5, duration: 1600, easing: (t: number) => t });
  });
  await page.waitForFunction(() => (window as any).__sharedCheckpoint.ended && !document.querySelector('.native-cluster-motion')?.hasAttribute('data-phase'));
  expect(await page.evaluate(() => (window as any).__sharedCheckpoint.blueCheckpoint)).toBe(true);
});
