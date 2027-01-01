import { expect, test, type Page } from '@playwright/test';

// Synthetic projections only: the selected pin is outside the loaded search page.
const release = 'synthetic-pin-side-preview';
const id = '550e8400-e29b-41d4-a716-446655440000';
const otherId = '550e8400-e29b-41d4-a716-446655440001';
const point: [number, number] = [5, 45];
async function install(page: Page) {
  const state = { feeds: 0 };
  const meta = { profile: 'official', release_id: release, ruleset_version: 'synthetic-rules', release_created_at: '2026-01-01T00:00:00Z' };
  const identity = { profile: 'official', release_id: release, manifest_sha256: 'a'.repeat(64), suppression_generation: 1 };
  const row = {
    facility_id: id, canonical_name: 'Synthetic pin facility', country_code: 'BE', city: 'Synthetic city', category: 'slaughter',
    taxonomy_display_category: 'slaughter', taxonomy_primary_categories: ['slaughter'], publication_profile: 'official',
    factual_review_status: 'reviewed', privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null,
    publication_warning: null, display_precision: 'source_reported', latitude: 45, longitude: 5,
    first_observed_at: null, last_observed_at: null, observation_count: 1, lifecycle_status: 'status_unknown',
    source_type: 'official', source_rights_status: 'cleared', provenance_source: null, release_id: release,
    release_ruleset_version: 'synthetic-rules', provenance_source_id: 'synthetic-source', provenance_source_name: 'Synthetic source',
    provenance_source_url: 'https://example.test/source', provenance_retrieved_at: '2026-01-01T00:00:00Z',
  };
  await page.route('https://**/*', route => route.abort());
  await page.route('**/health/live', route => route.fulfill({ json: { status: 'ok' } }));
  await page.route('**/api/community/contributions?**', route => route.fulfill({ json: { contributions: [], next_cursor: null, total_count: 0 } }));
  await page.route('**/api/v2/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path === '/api/v2/releases/manifest') return route.fulfill({ json: { api_version: 'v2', data: { ...identity, manifest: {} } } });
    if (path === '/api/v2/map/feed') {
      state.feeds++;
      return route.fulfill({ json: { api_version: 'v2', data: { type: 'FeatureCollection', features: [{ type: 'Feature', id,
        geometry: { type: 'Point', coordinates: point }, properties: { facility_id: id, source_id: 'synthetic-source',
          country_code: 'BE', category_key: 'slaughter', category_keys: ['slaughter'], precision: 'source_reported', weight: 1 } }] },
        meta: { ...identity, feature_count: 1, public_record_count: 2, unmapped_count: 1, release_label: 'Synthetic release', dataset_version: 'synthetic' } } });
    }
    if (path === '/api/v2/locations') return route.fulfill({ json: { api_version: 'v2',
      data: [{ ...row, facility_id: otherId, canonical_name: 'Another synthetic result', display_precision: 'unmapped', latitude: null, longitude: null }],
      meta: { ...meta, coverage_note: 'Synthetic browser checks.', next_cursor: 'synthetic-next', total_count: 2 } } });
    if (path === `/api/v2/locations/${id}`) {
      expect(url.searchParams.get('release_id')).toBe(release);
      return route.fulfill({ json: { api_version: 'v2', data: row, meta } });
    }
    if (path === '/api/v2/graph/connections') return route.fulfill({ json: { api_version: 'v2-graph-v1', data: [], meta: { ...meta, limit: 20, page_max: 100, next_cursor: null, public_projection: true } } });
    return route.fulfill({ status: 404, json: {} });
  });
  return state;
}

async function clickPin(page: Page) {
  await page.waitForFunction(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map?.getLayer('v1-source-pins') && map.isSourceLoaded('locations') && !map.isMoving()
      && map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).length > 0;
  });
  const pixel = await page.evaluate(coordinates => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__, p = map.project(coordinates), box = map.getCanvas().getBoundingClientRect();
    return { x: p.x + box.x, y: p.y + box.y - 14 };
  }, point);
  await page.mouse.click(pixel.x, pixel.y);
}

for (const width of [1440, 390]) test(`pin offers ${width === 390 ? 'only the full page on mobile' : 'the floating record on desktop'} at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const state = await install(page);
  await page.goto(`./?lang=en#/map?release_id=${release}&lat=45&lon=5&z=12&list=closed`);
  await clickPin(page);
  const summary = page.locator('.map-summary');
  await expect(summary.locator('strong')).toHaveText('Synthetic pin facility');
  const full = summary.getByRole('link', { name: 'Open full record', exact: true });
  const side = summary.getByRole('link', { name: 'Open in panel', exact: true });
  if (width === 390) {
    await expect(side).toHaveCount(0);
    await expect(summary.locator('.summary-record-actions a')).toHaveCount(1);
    await full.click();
    await expect(page).toHaveURL(new RegExp(`#/records/${id}`));
    await expect(page.locator('.public-record > h1')).toHaveText('Synthetic pin facility');
    await expect(page.locator('.map-record-panel')).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to map', exact: true }).click();
    await expect(summary.locator('strong')).toHaveText('Synthetic pin facility');
    await expect(side).toHaveCount(0);
    expect(state.feeds).toBe(1);
    expect(errors).toEqual([]);
    return;
  }
  await expect(side).toBeVisible();
  await expect(side).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(full).toHaveCSS('background-color', 'rgb(38, 36, 33)');
  // Read both boxes in one frame while the summary settles above the pin.
  const boxes = await summary.evaluate(el => {
    const [full, side] = [...el.querySelectorAll('.summary-record-link')].map(link => link.getBoundingClientRect());
    return { aligned: Math.abs(full.y + full.height / 2 - side.y - side.height / 2),
      smaller: side.height <= full.height, inline: side.x > full.right };
  });
  expect(boxes.aligned).toBeLessThan(1);
  expect(boxes.smaller).toBe(true);
  expect(boxes.inline).toBe(true);
  expect(await summary.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(side).toHaveAttribute('href', new RegExp(`records/${id}.*release_id=${release}`));
  expect(await summary.evaluate(el => {
    const links = [...el.querySelectorAll('.summary-record-link')];
    return links[0].getAttribute('href') === links[1].getAttribute('href');
  })).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('inline-pin-actions.png') });
  await side.click();
  const viewer = page.getByRole('region', { name: 'Facility record', exact: true });
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.public-record > h1')).toHaveText('Synthetic pin facility');
  await expect(summary).toHaveCount(0);
  expect(new URL(page.url()).hash).toContain('#/map?');
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('list')).not.toBe('open');
  await expect(page.locator('#field-record-list')).toBeHidden();
  await expect(viewer.getByRole('link', { name: 'Open full page', exact: true })).toHaveAttribute('href', new RegExp(`records/${id}.*release_id=${release}`));
  // This pin must not pick up pagination from an unrelated result page.
  await expect(viewer.getByRole('link', { name: /^(Previous|Next)$/ })).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await viewer.getByRole('button', { name: 'Close Record', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('list')).not.toBe('open');
  expect(state.feeds).toBe(1);
  await clickPin(page);
  await summary.getByRole('link', { name: 'Open full record', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/records/${id}`));
  await expect(page.locator('.public-record > h1')).toHaveText('Synthetic pin facility');
  expect(errors).toEqual([]);
});
