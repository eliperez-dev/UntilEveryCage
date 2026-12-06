import { expect, test, type Page } from '@playwright/test';
import { LANDING_SUMMARY_CACHE_KEY } from '../../src/app/landingSummaryCache';

function gate() {
  let release!: () => void;
  return { promise: new Promise<void>(resolve => { release = resolve; }), release: () => release() };
}
async function install(page: Page) {
  const releaseId = 'synthetic-landing-cache';
  const state = { generation: 1, status: 200, completeCountries: true, countryRequests: 0, exampleRequests: 0, manifestGate: null as ReturnType<typeof gate> | null,
    facetsGate: null as ReturnType<typeof gate> | null, countryGate: null as ReturnType<typeof gate> | null, requests: [] as string[] };
  await page.route('https://**/*', route => route.abort());
  await page.route('**/api/v2/**', async route => {
    const url = new URL(route.request().url()), precision = url.searchParams.get('display_precision');
    if (url.pathname === '/api/v2/locations' && precision === 'source_reported' && url.searchParams.get('limit') === '32') {
      state.exampleRequests++;
      return route.fulfill({ json: { api_version: 'v2', data: [], meta: { profile: 'official', release_id: releaseId,
        ruleset_version: 'synthetic-rules', coverage_note: 'No synthetic example for this summary check.', total_count: 0, next_cursor: null } } });
    }
    state.requests.push(url.pathname);
    if (url.pathname === '/api/v2/releases/manifest') {
      await state.manifestGate?.promise;
      return route.fulfill({ status: state.status, json: state.status === 200 ? { api_version: 'v2', data: {
        profile: 'official', release_id: releaseId, manifest: {}, manifest_sha256: 'a'.repeat(64), suppression_generation: state.generation,
      } } : {} }).catch(() => {});
    }
    if (url.pathname === '/api/v2/discovery/facets') {
      expect(url.searchParams.get('release_id') ?? releaseId).toBe(releaseId);
      if (precision) { state.countryRequests++; await state.countryGate?.promise; } else await state.facetsGate?.promise;
      if(state.status!==200)return route.fulfill({status:state.status,json:{}});
      const dimensions = precision ? {
        display_precision: [{ value: precision, count: precision === 'source_reported' ? 5 : 2 }],
        country_code: precision === 'source_reported' ? [{ value: 'DK', count: 4 }, { value: 'US', count: 1 }] : [{ value: 'DK', count: 2 }],
      } : {
        display_precision: [{ value: 'source_reported', count: 5 }, { value: 'approximate', count: 2 }, { value: 'city', count: 3 }, { value: 'unmapped', count: 1 }],
        source_id: [{ value: 'synthetic-a', count: 7 }, { value: 'synthetic-b', count: 4 }],
        ...(state.completeCountries ? {mapped_country_code:[{value:'DK',count:6},{value:'US',count:1}]} : {}),
      };
      return route.fulfill({ json: { api_version: 'v2', meta: { profile: 'official', release_id: releaseId, ruleset_version: 'synthetic-rules',
        manifest_sha256:'a'.repeat(64),suppression_generation:state.generation,
        release_created_at: '2026-01-01T00:00:00Z', coverage_scope: 'Synthetic public aggregate', count_semantics: 'Synthetic records',
        filters: precision ? { display_precision: precision } : {} }, dimensions } }).catch(() => {});
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return state;
}
const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), LANDING_SUMMARY_CACHE_KEY);
const facetsRequests = (state: Awaited<ReturnType<typeof install>>) => state.requests.filter(path => path.endsWith('/facets')).length;

test('cold landing gets every total from the cached global snapshot without waiting on precision queries', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const state=await install(page);state.completeCountries=true;state.countryGate=gate();
  try {
    await page.goto('./');
    await expect(page.locator('.release-totals dd')).toHaveText(['11','7','2','2']);
    expect(facetsRequests(state)).toBe(1);expect(state.countryRequests).toBe(0);
    await expect.poll(()=>stored(page)).not.toBeNull();
    expect(state.requests.filter(path=>path.endsWith('/manifest'))).toHaveLength(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  } finally {state.countryGate.release();}
});

test('landing waits for one authoritative response on both first load and refresh', async ({ page }) => {
  const state = await install(page);
  await page.goto('./');
  await expect(page.locator('.release-totals dd')).toHaveText(['11', '7', '2', '2']);
  await expect.poll(() => stored(page)).not.toBeNull();
  const before = facetsRequests(state), requestsBefore = state.requests.length;
  state.facetsGate = gate();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Loading release totals…', { exact: true })).toBeVisible();
  await expect(page.locator('.release-totals')).toHaveCount(0);
  await expect.poll(() => state.requests.length).toBe(requestsBefore + 1);
  expect(facetsRequests(state)).toBe(before + 1);
  state.facetsGate.release();
  await expect(page.locator('.release-totals dd')).toHaveText(['11', '7', '2', '2']);
  expect(facetsRequests(state)).toBe(before + 1);
  expect(state.requests.every(path => path === '/api/v2/discovery/facets')).toBe(true);
  await expect.poll(() => state.exampleRequests).toBe(2);
});

test('landing invalidates changed restrictions before new facets and clears unavailable cached releases', async ({ page }) => {
  const state = await install(page);
  await page.goto('./');
  await expect(page.locator('.release-totals dd')).toHaveText(['11', '7', '2', '2']);
  await expect.poll(() => stored(page)).not.toBeNull();
  const before = facetsRequests(state);
  state.generation = 2; state.facetsGate = gate();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => facetsRequests(state)).toBe(before + 1);
  await expect(page.getByText('Loading release totals…', { exact: true })).toBeVisible();
  await expect(page.locator('.release-totals')).toHaveCount(0);
  state.facetsGate.release();
  await expect(page.locator('.release-totals dd')).toHaveText(['11', '7', '2', '2']);
  await expect.poll(async () => JSON.parse((await stored(page)) ?? '{}').identity?.suppressionGeneration).toBe(2);
  const checkedFacets = facetsRequests(state);
  state.status = 404;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Release totals are unavailable.', { exact: true })).toBeVisible();
  await expect(page.locator('.release-totals')).toHaveCount(0);
  expect(await stored(page)).toBeNull(); expect(facetsRequests(state)).toBe(checkedFacets + 1);
});
