import { expect, type Page } from '@playwright/test';
const point: [number, number] = [5, 45];
const id = (i: number) => `550e8400-e29b-41d4-a716-${i.toString(16).padStart(12, '0')}`;
const categories = ['slaughter', 'processing_and_preparation', 'research_and_animal_use'];
export async function installPublicPinFixture(page: Page, count: number, labelDelay = 0, coordinates: (index: number) => [number, number] = () => point, viewportThreshold = 0, center: [number, number] = point) {
  await page.addInitScript(value => localStorage.setItem('uec-map-display-settings', JSON.stringify({ defaultsVersion: 2, clusterViewportCount: value })), viewportThreshold);
  const release = `synthetic-overlap-${count}`;
  page.on('pageerror', error => console.log('Synthetic ring page error:', error.message));
  const state = { feeds: 0, privateRequests: 0, detailRequests: 0, onlyFirst: false };
  const meta = { profile: 'official', release_id: release, ruleset_version: 'synthetic-rules', release_created_at: '2026-01-01T00:00:00Z' };
  const rows = Array.from({ length: count }, (_, i) => {
    const [longitude, latitude] = coordinates(i);
    return { facility_id: id(i + 1), canonical_name: `Synthetic facility ${i + 1}`, country_code: 'BE', city: 'Synthetic city', category: categories[i % 3], taxonomy_display_category: categories[i % 3], taxonomy_primary_categories: [categories[i % 3]], publication_profile: 'official', factual_review_status: 'reviewed', privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null, publication_warning: null, display_precision: i % 2 ? 'approximate' : 'source_reported', latitude, longitude, first_observed_at: null, last_observed_at: null, observation_count: 1, lifecycle_status: 'status_unknown', source_type: 'official', source_rights_status: 'cleared', provenance_source: null, release_id: release, release_ruleset_version: 'synthetic-rules', provenance_source_id: 'synthetic-source', provenance_source_name: 'Synthetic source', provenance_source_url: 'https://example.test/source', provenance_retrieved_at: '2026-01-01T00:00:00Z' };
  });
  await page.route('https://**/*', route => route.abort());
  await page.route('**/api/private/**', route => { state.privateRequests++; return route.fulfill({ status: 404, json: {} }); });
  await page.route('**/api/v2/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const identity = { profile: 'official', release_id: release, manifest_sha256: 'b'.repeat(64), suppression_generation: 1 };
    if (path.includes('/private/') || path.includes('/reference')) { state.privateRequests++; return route.fulfill({ status: 404, json: {} }); }
    if (path === '/api/v2/releases/manifest') return route.fulfill({ json: { api_version: 'v2', data: { ...identity, manifest: {} } } });
    if (path === '/api/v2/map/feed') {
      state.feeds++;
      return route.fulfill({ json: { api_version: 'v2', data: { type: 'FeatureCollection', features: rows.map(row => ({ type: 'Feature', id: row.facility_id, geometry: { type: 'Point', coordinates: [row.longitude, row.latitude] }, properties: { facility_id: row.facility_id, source_id: 'synthetic-source', country_code: 'BE', category_key: row.category, category_keys: [row.category], precision: row.display_precision, weight: 1 } })) }, meta: { ...identity, feature_count: count, public_record_count: count, unmapped_count: 0, release_label: 'Synthetic release', dataset_version: 'synthetic' } } });
    }
    if (path === '/api/v2/locations') return route.fulfill({ json: { api_version: 'v2', data: state.onlyFirst ? rows.slice(0, 1) : rows, meta: { ...meta, coverage_note: 'Synthetic renderer checks.', next_cursor: null, total_count: state.onlyFirst ? 1 : count } } });
    const detail = rows.find(row => path === `/api/v2/locations/${row.facility_id}`);
    if (detail) {
      state.detailRequests++;
      if (labelDelay) await new Promise(resolve => setTimeout(resolve, labelDelay));
      return route.fulfill({ json: { api_version: 'v2', data: detail, meta } });
    }
    if (path === '/api/v2/map/matches') { const ids = (state.onlyFirst ? rows.slice(0, 1) : rows).map(row => row.facility_id); return route.fulfill({ json: { api_version: 'v2', data: { facility_ids: ids }, meta: { ...identity, total_count: ids.length, mapped_count: ids.length } } }); }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto(`./#/map?release_id=${release}&lat=${center[1]}&lon=${center[0]}&z=12`);
  await page.waitForFunction(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return m?.getLayer('v1-source-pins') && m.isSourceLoaded('locations') && !m.isMoving(); }, undefined, { timeout: 30000 }).catch(async error => { console.log('Synthetic map startup:', await page.locator('body').innerText(), await page.evaluate(() => ({ map: !!(window as any).__UEC_LOCAL_PREVIEW_MAP__, href: location.href }))); throw error; });
  await expect.poll(() => page.evaluate(() => { const m = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return m.queryRenderedFeatures({ layers: ['v1-source-pins'].filter(id => m.getLayer(id)) }).length; }), { timeout: 15000 }).toBeGreaterThan(0);
  return state;
}
