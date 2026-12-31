import { expect, test, type Page } from '@playwright/test';

const release = 'synthetic-progressive-search';
const identity = { profile: 'official', release_id: release, manifest_sha256: 'a'.repeat(64), suppression_generation: 7 };
const stamp = '2026-01-01T00:00:00Z';
const meta = { profile: 'official', release_id: release, ruleset_version: 'synthetic-rules', release_created_at: stamp };
const id = (index: number) => `550e8400-e29b-41d4-a716-${String(index).padStart(12, '0')}`;
const row = (index: number, name = `Synthetic Northbrank ${index}`) => ({ facility_id: id(index), canonical_name: name, city: 'Synthetic city', country_code: 'US', category: 'processing_and_preparation', taxonomy_display_category: 'processing_and_preparation', taxonomy_primary_categories: ['processing_and_preparation'], source_type: 'official', publication_profile: 'official', factual_review_status: 'reviewed', privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null, publication_warning: null, display_precision: 'unmapped', latitude: null, longitude: null, first_observed_at: null, last_observed_at: stamp, observation_count: 1, lifecycle_status: 'active_observed', provenance_source_id: 'synthetic-source', provenance_source: null, provenance_source_name: 'Synthetic register', provenance_source_url: 'https://example.test/register', provenance_retrieved_at: stamp, source_rights_status: 'cleared', release_id: release, release_ruleset_version: 'synthetic-rules' });
const strong = { ...row(1, 'Synthetic Northbank Poultry'), search_match: 'words',
  search_match_detail: { kind: 'alternate_name', value: 'Northbank' } };
const expanded = [strong, ...Array.from({ length: 26 }, (_, index) => ({ ...row(index + 2), search_match: 'similar' }))];
function gate() { let release!: () => void; const promise = new Promise<void>(resolve => release = resolve); return { promise, release }; }

async function install(page: Page, options: { fuzzy?: ReturnType<typeof gate>; matching?: ReturnType<typeof gate>; failFuzzy?: boolean; mismatch?: boolean; staleIdentity?: boolean; failMap?: boolean; timeoutMap?: boolean; timeoutFuzzy?: boolean; timeoutWords?: boolean; emptyStrong?: boolean; delayAlpha?: ReturnType<typeof gate> } = {}) {
  const calls: { path: string; params: Record<string, string> }[] = [];
  await page.route('https://**/*', route => route.abort());
  await page.route('**/health/live', route => route.fulfill({ json: { status: 'ok' } }));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), params = Object.fromEntries(url.searchParams), path = url.pathname;
    if (!path.startsWith('/api/')) return route.fallback();
    calls.push({ path, params });
    const send = async (body: unknown, status = 200) => { try { await route.fulfill({ status, json: body }); } catch { /* Expected when a superseded request is cancelled. */ } };
    if (path === '/api/v2/releases/manifest') return send({ api_version: 'v2', data: { ...identity, manifest: {} } });
    if (path === '/api/v2/map/feed') return send({ api_version: 'v2', data: { type: 'FeatureCollection', features: [] }, meta: { ...identity, feature_count: 0, public_record_count: 27, unmapped_count: 27, release_label: 'Synthetic release', dataset_version: 'synthetic' } });
    if (path === '/api/v2/discovery/facets') return send({ api_version: 'v2', dimensions: { country_code: [{ value: 'US', count: 27 }], source_id: [{ value: 'synthetic-source', label: 'Synthetic register', count: 27 }] }, meta: { ...meta, coverage_scope: 'Synthetic checks', count_semantics: 'Synthetic records', filters: {} } });
    if (path === '/api/v2/locations') {
      if (!params.q) return send({ api_version: 'v2', data: [row(90, 'Synthetic initial result')], meta: { ...meta, total_count: 1, next_cursor: null, coverage_note: 'Synthetic fixture.' } });
      if (params.q === 'alpha' && options.delayAlpha) await options.delayAlpha.promise;
      if (params.q === 'bravo123') return send({ api_version: 'v2', data: [{ ...row(80, 'Synthetic Bravo123'), search_match: 'exact' }], meta: { ...meta, ...identity, search_mode: params.search_mode, count_state: 'deferred', next_cursor: null, coverage_note: 'Synthetic fixture.' } });
      if (options.timeoutWords && params.q === 'northbank') return send({error:{code:'search_timed_out'}},503);
      if (params.search_mode === 'fuzzy') {
        if (options.fuzzy) await options.fuzzy.promise;
        if (options.timeoutFuzzy) return send({error:{code:'search_timed_out'}},503);
        if (options.failFuzzy) return send({ error: { code: 'synthetic_failure' } }, 500);
        const candidates = options.emptyStrong
          ? expanded.map(record => ({ ...record, search_match: 'similar', search_match_detail: undefined }))
          : expanded;
        const data = params.cursor ? candidates.slice(20) : candidates.slice(0, 20);
        return send({ api_version: 'v2', data: options.mismatch ? [{ ...row(99, 'Synthetic unrelated result'), search_match: 'similar' }, ...data.slice(1)] : data,
          meta: { ...meta, ...identity, suppression_generation: options.staleIdentity ? 6 : identity.suppression_generation, search_mode: 'fuzzy', count_state: 'deferred', next_cursor: params.cursor ? null : 'opaque-ranked-next', coverage_note: 'Synthetic fixture.' } });
      }
      return send({ api_version: 'v2', data: options.emptyStrong ? [] : [strong], meta: { ...meta, ...identity, search_mode: 'words', count_state: 'deferred', next_cursor: null, coverage_note: 'Synthetic fixture.' } });
    }
    if (path === '/api/v2/map/matches') {
      if (options.matching) await options.matching.promise;
      if (options.timeoutMap && params.q === 'northbank') return send({error:{code:'search_timed_out'}},503);
      if (options.failMap) return send({}, 500);
      return send({ api_version: 'v2', data: { facility_ids: [] }, meta: { ...identity, ...(params.search_mode ? { search_mode: params.search_mode } : {}), total_count: params.search_mode === 'fuzzy' ? 27 : 1, mapped_count: 0 } });
    }
    return send({}, 404);
  });
  return calls;
}

async function open(page: Page) {
  await page.goto(`./?lang=en#/map?release_id=${release}&country=US&lat=38&lon=-96&z=4&list=open`);
  const input = page.getByRole('combobox', { name: 'Search across public release records' });
  await expect(input).toBeVisible({ timeout: 15_000 });
  return input;
}

for (const width of [390, 1280]) test(`strong results appear before expansion and complete map counts at ${width}px`, async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width, height: 812 });
  const fuzzy = gate(), matching = gate(), calls = await install(page, { fuzzy, matching });
  const input = await open(page);
  await input.fill('northbank'); await input.press('Enter');
  const list = page.locator('#field-record-list');
  await expect(list.locator('[data-record-id]')).toHaveCount(1);
  await expect(list.getByText('Synthetic Northbank Poultry', { exact: true })).toBeVisible();
  await expect(list.locator('.match-detail')).toHaveText('Also known as · Northbank');
  await expect(list.locator('.match-detail mark')).toHaveText('Northbank');
  await expect(list.locator('.row-copy strong mark')).toHaveCount(0);
  await expect(page.getByText('1 shown · searching for similar matches…', { exact: true }).first()).toBeVisible();
  expect(calls.filter(call => call.path === '/api/v2/map/matches' && call.params.q)).toHaveLength(0);
  expect(calls.find(call => call.params.search_mode === 'words')?.params.include_total).toBe('false');
  expect(calls.filter(call => call.params.q).every(call => call.params.country_code === 'US')).toBe(true);
  if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({ path: info.outputPath(`strong-${width}.png`) });
  fuzzy.release();
  await expect(list.locator('[data-record-id]')).toHaveCount(20);
  expect(await list.locator('[data-record-id]').first().getAttribute('data-record-id')).toBe(strong.facility_id);
  await expect(list.getByText('Similar match', { exact: true })).toHaveCount(19);
  await expect(page.getByText('20 shown · counting matches…', { exact: true }).first()).toBeVisible();
  await expect.poll(() => calls.filter(call => call.path === '/api/v2/map/matches' && call.params.q).length).toBe(1);
  expect(calls.find(call => call.path === '/api/v2/map/matches' && call.params.q)?.params.search_mode).toBe('fuzzy');
  matching.release();
  await expect(page.getByText('Results: 27 matching records', { exact: true }).first()).toBeVisible();
  if (process.env.UEC_CAPTURE_UI === 'true') await page.screenshot({ path: info.outputPath(`expanded-${width}.png`) });
  await list.getByRole('button', { name: 'Load more (20 of 27)', exact: true }).press('Enter');
  await expect(list.locator('[data-record-id]')).toHaveCount(27);
  expect(await list.locator('[data-record-id]').first().getAttribute('data-record-id')).toBe(strong.facility_id);
  expect(calls.some(call => call.params.cursor === 'opaque-ranked-next' && call.params.search_mode === 'fuzzy')).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const issue of ['failure', 'prefix mismatch', 'identity mismatch'] as const) test(`an expansion ${issue} retains the verified strong cohort`, async ({ page }) => {
  const options = { failFuzzy: issue === 'failure', mismatch: issue === 'prefix mismatch', staleIdentity: issue === 'identity mismatch' };
  await install(page, options);
  const input = await open(page); await input.fill('northbank'); await input.press('Enter');
  const list = page.locator('#field-record-list');
  await expect(list.locator('[data-record-id]')).toHaveCount(1);
  await expect(page.getByText('Similar matches are unavailable.', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Synthetic unrelated result', { exact: true })).toHaveCount(0);
  await expect(list.getByText('Synthetic Northbank Poultry', { exact: true })).toBeVisible();
  if (issue === 'failure') {
    options.failFuzzy = false;
    await page.getByText('Similar matches are unavailable.', { exact: true }).locator('..').getByRole('button', { name: 'Retry', exact: true }).press('Enter');
    await expect(list.locator('[data-record-id]')).toHaveCount(20);
    await expect(page.getByText('Similar matches are unavailable.', { exact: true })).toHaveCount(0);
  }
});

test('failed complete map matching leaves the ranked list usable', async ({ page }) => {
  await install(page, { failMap: true });
  const input = await open(page); await input.fill('northbank'); await input.press('Enter');
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(20);
  const failure = page.locator('.map-issue-bar[data-map-status="error"]');
  await expect(failure.getByRole('status')).toHaveAccessibleName('Map locations could not be loaded. Please retry.');
  await expect(failure.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(page.getByText('Matching map locations could not be loaded. Try again.', { exact: true })).toHaveCount(0);
  await expect(page.locator('.map-status[role="alert"], .search-recovery')).toHaveCount(0);
  await expect(page.locator('#field-record-list').getByRole('link', { name: 'Preview record: Synthetic Northbank Poultry', exact: true })).toBeVisible();
});

test('a superseded words response cannot replace the newer query', async ({ page }) => {
  const alpha = gate(), calls = await install(page, { delayAlpha: alpha });
  const input = await open(page); await input.fill('alpha'); await input.press('Enter');
  await expect.poll(() => calls.some(call => call.params.q === 'alpha')).toBe(true);
  await input.fill('bravo123'); await input.press('Enter');
  await expect(page.locator('#field-record-list').getByText('Synthetic Bravo123', { exact: true })).toBeVisible();
  alpha.release();
  await expect(page.locator('#field-record-list').getByText('Synthetic Northbank Poultry', { exact: true })).toHaveCount(0);
  expect(calls.some(call => call.params.q === 'bravo123' && call.params.search_mode === 'fuzzy')).toBe(false);
});

test('a superseded expansion cannot append results to a newer query', async ({ page }) => {
  const fuzzy = gate(), calls = await install(page, { fuzzy });
  const input = await open(page); await input.fill('northbank'); await input.press('Enter');
  await expect.poll(() => calls.some(call => call.params.search_mode === 'fuzzy')).toBe(true);
  await input.fill('bravo123'); await input.press('Enter');
  await expect(page.locator('#field-record-list').getByText('Synthetic Bravo123', { exact: true })).toBeVisible();
  fuzzy.release();
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(1);
  await expect(page.locator('#field-record-list').getByText('Similar match', { exact: true })).toHaveCount(0);
});

test('an empty strong page remains searching until approximate matches finish', async ({ page }) => {
  const fuzzy = gate(); await install(page, { fuzzy, emptyStrong: true });
  const input = await open(page); await input.fill('northbnak'); await input.press('Enter');
  await expect(page.getByText('0 shown · searching for similar matches…', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('No records match this search and these filters.', { exact: true })).toHaveCount(0);
  fuzzy.release();
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(20);
  await expect(page.locator('#field-record-list').getByText('Similar match', { exact: true })).toHaveCount(20);
});

test('composition is not submitted until it ends and ordinary typing uses the short debounce', async ({ page }) => {
  const calls = await install(page);
  const input = await open(page); await input.focus();
  await input.dispatchEvent('compositionstart'); await input.fill('northbank');
  await page.waitForTimeout(600);
  expect(calls.filter(call => call.params.q)).toHaveLength(0);
  await input.dispatchEvent('compositionend');
  await expect.poll(() => calls.some(call => call.params.q === 'northbank'), { timeout: 3000 }).toBe(true);
});

for (const phase of ['matching','refinement','words'] as const) test(`a ${phase} timeout preserves verified results without a narrowing warning`,async({page})=>{
  const calls=await install(page,{timeoutMap:phase==='matching',timeoutFuzzy:phase==='refinement',timeoutWords:phase==='words'});
  const input=await open(page);await input.fill('northbank');
  const timeoutResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.status() === 503 && url.searchParams.get('q') === 'northbank'
      && (phase === 'matching' ? url.pathname === '/api/v2/map/matches'
        : url.pathname === '/api/v2/locations' && url.searchParams.get('search_mode') === (phase === 'words' ? 'words' : 'fuzzy'));
  });
  await input.press('Enter');
  await (await timeoutResponse).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const warning=page.locator('.map-issue-bar');
  await expect(page.locator('#field-record-list [data-record-id]')).toHaveCount(phase==='matching'?20:1);
  await expect(warning.filter({hasText:'Narrow the search'})).toHaveCount(0);
  await expect(warning.getByRole('status', {name:'Search timed out. Try more specific words or add filters.',exact:true})).toHaveCount(0);
  await expect(page.getByText('Similar matches are unavailable.',{exact:true})).toHaveCount(0);
  await expect(page.getByText('No records match this search and these filters.',{exact:true})).toHaveCount(0);
  expect(calls.filter(call=>phase==='matching'?call.path==='/api/v2/map/matches'&&call.params.q==='northbank':call.path==='/api/v2/locations'&&call.params.q==='northbank'&&call.params.search_mode===(phase==='words'?'words':'fuzzy'))).toHaveLength(1);
  await input.fill('bravo123');await input.press('Enter');
  await expect(warning.filter({hasText:'Narrow the search'})).toHaveCount(0);
  await expect(page.locator('#field-record-list').getByText('Synthetic Bravo123',{exact:true})).toBeVisible();
});
