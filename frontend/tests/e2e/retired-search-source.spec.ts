import { expect, test } from '@playwright/test';

const release = 'synthetic-retired-source';
const identity = { profile: 'official', release_id: release, manifest_sha256: 'b'.repeat(64), suppression_generation: 1 };
const meta = { ...identity, ruleset_version: 'synthetic-rules', coverage_note: 'Synthetic source replacement checks.' };
const id = (index: number) => `550e8400-e29b-41d4-a716-${String(index + 1).padStart(12, '0')}`;
const point = (index: number): [number, number] => [5 + (index % 60 - 30) * .01, 45 + (Math.floor(index / 60) - 25) * .01];
const row = (index: number) => ({
  facility_id: id(index), canonical_name: `Synthetic search result ${index + 1}`, city: 'Synthetic city', country_code: 'BE',
  category: 'slaughter', taxonomy_display_category: 'slaughter', taxonomy_primary_categories: ['slaughter'],
  publication_profile: 'official', factual_review_status: 'reviewed', privacy_screening_status: 'passed',
  project_approval: 'approved', reviewer_role: null, publication_warning: null, display_precision: 'source_reported',
  longitude: point(index)[0], latitude: point(index)[1], first_observed_at: null, last_observed_at: null,
  observation_count: 1, lifecycle_status: 'status_unknown', source_type: 'official', source_rights_status: 'cleared',
  provenance_source: null, release_id: release, release_ruleset_version: 'synthetic-rules',
  provenance_source_id: 'synthetic-source', provenance_source_name: 'Synthetic source',
  provenance_source_url: 'https://example.test/source', provenance_retrieved_at: '2026-01-01T00:00:00Z',
});

test('a queued update from a retired source cannot erase search pins when showing the second result', async ({ page }) => {
  test.setTimeout(60_000);
  let feeds = 0;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://**/*', route => route.abort());
  await page.route('**/health/live', route => route.fulfill({ json: { status: 'ok' } }));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (!path.startsWith('/api/')) return route.fallback();
    const send = (data: unknown, status = 200) => route.fulfill({ status, json: data });
    if (path === '/api/v2/releases/manifest') return send({ api_version: 'v2', data: { ...identity, manifest: {} } });
    if (path === '/api/v2/map/feed') {
      feeds++;
      return send({ api_version: 'v2', data: { type: 'FeatureCollection', features: Array.from({ length: 3001 }, (_, index) => ({
        type: 'Feature', id: id(index), geometry: { type: 'Point', coordinates: point(index) }, properties: { facility_id: id(index),
          source_id: 'synthetic-source', country_code: 'BE', category_key: 'slaughter', category_keys: ['slaughter'], precision: 'source_reported', weight: 1 },
      })) }, meta: { ...identity, feature_count: 3001, public_record_count: 3001, unmapped_count: 0, release_label: 'Synthetic release', dataset_version: 'synthetic' } });
    }
    if (path === '/api/v2/locations') return send({ api_version: 'v2', data: Array.from({ length: 20 }, (_, index) => ({ ...row(index), ...(url.searchParams.has('q') ? { search_match: 'words' } : {}) })),
      meta: { ...meta, ...(url.searchParams.has('q') ? { search_mode: 'words', count_state: 'deferred' } : { total_count: 3001 }), next_cursor: 'synthetic-next' } });
    if (path === '/api/v2/map/matches') return send({ api_version: 'v2', data: { facility_ids: Array.from({ length: 99 }, (_, index) => id(index)) }, meta: { ...identity, search_mode: 'words', total_count: 99, mapped_count: 99 } });
    const index = Array.from({ length: 20 }, (_, i) => i).find(i => path === `/api/v2/locations/${id(i)}`);
    if (index !== undefined) return send({ api_version: 'v2', data: row(index), meta });
    return send({}, 404);
  });
  await page.goto(`./?lang=en#/map?release_id=${release}&lat=45&lon=5&z=5&list=open`);
  await page.waitForFunction(() => { const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return map?.getSource('locations') && map.isSourceLoaded('locations'); });
  await page.evaluate(() => {
    const probe = window as any, source = probe.__UEC_LOCAL_PREVIEW_MAP__.getSource('locations');
    const prepare = source._getLoadGeoJSONParameters;
    const gate = new Promise<void>(resolve => { probe.__releaseRetiredUpdate = resolve; });
    source._getLoadGeoJSONParameters = async function(...args: unknown[]) { await gate; return prepare.apply(this, args); };
    probe.__retiredSource = source;
    probe.__retiredUpdate = source.setData({ type: 'FeatureCollection', features: [] });
  });
  const input = page.getByRole('combobox', { name: 'Search across public release records' });
  await input.fill('Synthetic'); await input.press('Enter');
  await expect(page.getByText('Results: 99 matching records', { exact: true }).first()).toBeVisible();
  await page.waitForFunction(() => {
    const probe = window as any, map = probe.__UEC_LOCAL_PREVIEW_MAP__;
    return probe.__retiredSource._removed && map.getSource('locations') !== probe.__retiredSource && map.isSourceLoaded('locations');
  });
  await page.evaluate(async () => {
    const probe = window as any;
    // A replacement may reuse the same native worker; make that scheduling
    // deterministic while retaining actual MapLibre data dispatch and tiles.
    probe.__retiredSource.actorPromise = probe.__UEC_LOCAL_PREVIEW_MAP__.getSource('locations').actorPromise;
    probe.__releaseRetiredUpdate();
    await probe.__retiredUpdate;
  });
  await page.locator('#field-record-list [data-record-id]').nth(1).getByRole('button', { name: /Show on map:/ }).click();
  await expect.poll(() => page.evaluate(expected => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return map.queryRenderedFeatures({ layers: ['v1-source-pins'] }).some((feature: any) => feature.properties.facility_id === expected);
  }, id(1)), { timeout: 15_000 }).toBe(true);
  expect(feeds).toBe(1);
  expect(errors).toEqual([]);
});
