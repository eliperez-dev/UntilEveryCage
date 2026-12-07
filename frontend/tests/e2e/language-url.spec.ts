import { expect, test, type Page } from '@playwright/test';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';

const recordId = '27d7ef4b-39de-4d9f-bacc-4062f560321e';
const submissionId = '18c6ef3a-28cd-4c8e-a9bb-3951f45f210d';
const release = 'synthetic-language-url-release';
const map = `#/map?lat=38&lon=-96&z=4&pitch=40&bearing=20&release_id=${release}&country=US&list=closed`;
const lang = (page: Page) => new URL(page.url()).searchParams.get('lang');
const copied = (page: Page) => page.evaluate(() => (window as Window & { __copied?: string }).__copied);

async function choose(page: Page, name: string) {
  await page.locator('.language-action').click();
  await page.locator('#shared-language-menu').getByRole('button', { name, exact: true }).click();
  await expect(page.locator('#shared-language-menu')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  // URL and language checks use local fixtures, without live tile/provider requests.
  await page.route('https://**/*', route => route.abort());
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => { (window as Window & { __copied?: string }).__copied = value; },
    } });
  });
  await page.route('**/api/**', route => new URL(route.request().url()).pathname.startsWith('/api/')
    ? route.fulfill({ status: 404, json: {} }) : route.fallback());
  await page.route('**/health/live', route => route.fulfill({ json: { status: 'ok' } }));
});

test('incoming language overrides browser preference, preserves URL state and survives reload', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('uec-language', 'es'));
  const hash = `#/about?map=${encodeURIComponent(map)}`;
  await page.goto(`./?other=one&other=two&lang=fr${hash}`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(new URL(page.url()).hash).toBe(hash);
  expect(new URL(page.url()).searchParams.getAll('other')).toEqual(['one', 'two']);
  await page.evaluate(() => history.replaceState({ preserved: true }, '', location.href));
  await choose(page, 'Português (Portugal)');
  expect(lang(page)).toBe('pt-PT');
  expect(new URL(page.url()).hash).toBe(hash);
  expect(await page.evaluate(() => history.state)).toEqual({ preserved: true });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
  expect(new URL(page.url()).hash).toBe(hash);
});

test.describe('first-visit browser language', () => {
  test.use({ locale: 'fr-CA' });

  test('detects regional browser French and preserves a subsequent explicit choice', async ({ page }) => {
    await page.goto('./#/about');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    expect(lang(page)).toBe('fr');
    await expect(page.locator('.masthead nav a[href^="#/community"]')).toHaveText('Communauté');
    await choose(page, 'English');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await page.evaluate(() => navigator.language)).toBe('fr-CA');
    expect(await page.evaluate(() => localStorage.getItem('uec-language'))).toBe('en');
    // A fresh URL without lang must still respect the saved English selection.
    await page.goto('./#/about');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(lang(page)).toBe('en');
  });

  test('a shared link overrides both the saved choice and browser French', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('uec-language', 'en'));
    await page.goto('./?lang=es#/about');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await page.locator('.masthead nav a[href^="#/community"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    expect(lang(page)).toBe('es');
    expect(await page.evaluate(() => navigator.language)).toBe('fr-CA');
  });
});

for (const search of ['', '?lang=invalid']) test(`saved language is the fallback when URL language is ${search ? 'invalid' : 'absent'}`, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('uec-language', 'pt-BR'));
  await page.goto(`./${search}#/about`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  expect(lang(page)).toBe('pt-BR');
});

test('hash navigation and Back/Forward restore each history entry language', async ({ page }) => {
  await page.goto('./?lang=es#/about');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.locator('.masthead nav a[href^="#/community"]').click();
  expect(lang(page)).toBe('es');
  await choose(page, 'Français');
  expect(lang(page)).toBe('fr');
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  expect(new URL(page.url()).hash).toBe('#/about');
  await page.goForward();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await page.locator('.masthead nav a[href^="#/about"]').click();
  expect(lang(page)).toBe('fr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});

test('failed incoming lazy language retains its URL and current choice until explicit retry', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('uec-language', 'es'));
  let blocked = true;
  await page.route(url => /\/fr(?:-[^/]+)?\.json$/.test(url.pathname), route => blocked ? route.abort() : route.fallback());
  await page.goto('./?lang=fr&other=preserved#/about');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.locator('.language-action').click();
  await expect(page.locator('#shared-language-menu [role=alert]')).toBeVisible();
  expect(lang(page)).toBe('fr');
  expect(await page.evaluate(() => localStorage.getItem('uec-language'))).toBe('es');
  await page.keyboard.press('Escape');
  await page.locator('.masthead nav a[href^="#/community"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  expect(lang(page)).toBe('fr');
  blocked = false;
  await page.locator('.language-action').click();
  await page.locator('#shared-language-menu .language-error button').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(new URL(page.url()).searchParams.get('other')).toBe('preserved');
});

test('copied map view keeps language and map context while stripping arbitrary top-level query', async ({ page }) => {
  // CI renders terrain in software; leave time for the copy assertions after
  // the restored tilted view has finished loading and settling.
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 800, height: 600 });
  await installEmptyPublicMap(page, release);
  // Keep the restored tilted view valid without relying on public DEM/raster
  // services. Missing terrain deliberately flattens the real application's map.
  const tile = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'rgb(128, 0, 0)'; // Zero metres in Terrarium encoding.
    context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.route(url => ['tile.openstreetmap.org', 'tiles.mapterhorn.com'].includes(url.hostname) || url.pathname.includes('/World_Imagery/'),
    route => route.fulfill({ body: Buffer.from(tile, 'base64'), contentType: 'image/png' }));
  await page.goto(`./?lang=es&private=remove${map}`);
  await expect(page.locator('#field-search')).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => {
    const instance = (window as Window & { __UEC_LOCAL_PREVIEW_MAP__?: import('maplibre-gl').Map }).__UEC_LOCAL_PREVIEW_MAP__;
    return instance?.getTerrain() && instance.isSourceLoaded('mapterhorn-terrain') && !instance.isMoving() && Math.abs(instance.getPitch() - 40) < 0.01;
  });
  // Keyboard activation exercises the actual controls without pointer layout
  // sampling competing with CI's software-rendered terrain frames.
  await page.locator('.header-action[aria-controls="shared-tools-menu"]').press('Enter');
  await page.locator('.copy-map').press('Enter');
  await expect.poll(() => copied(page)).toBeTruthy();
  const url = new URL((await copied(page))!);
  expect(url.search).toBe('?lang=es');
  const params = new URLSearchParams(url.hash.split('?')[1]);
  for (const [key, value] of Object.entries({ lat: '38', lon: '-96', z: '4', pitch: '40', bearing: '20', release_id: release, country: 'US' })) expect(params.get(key)).toBe(value);
  expect(new URL(page.url()).searchParams.get('private')).toBe('remove');
});

test('legacy map bookmarks retain the incoming language during migration', async ({ page }) => {
  await installEmptyPublicMap(page, release);
  await page.goto('./?lang=fr&lat=38&lng=-96&zoom=5&country=US');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('#field-search')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).search).toBe('?lang=fr');
  const params = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(params.get('lat')).toBe('38');
  expect(params.get('lon')).toBe('-96');
  expect(params.get('z')).toBe('4');
});

test('public record and private tracking links inherit the selected language', async ({ page }) => {
  const time = '2026-01-01T00:00:00Z';
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === '/api/community/capabilities') return json({ enabled: true, types: ['facility', 'evidence', 'correction', 'duplicate', 'privacy_removal'] });
    if (path === '/api/community/submissions') return json({ submission_id: submissionId, receipt_secret: 'synthetic-language-url-receipt', status: 'received' }, 201);
    if (path === '/api/community/status') return json({ submission_id: submissionId, status: 'held' });
    if (path === `/api/v2/locations/${recordId}`) return json({ api_version: 'v2', data: {
      facility_id: recordId, canonical_name: 'Synthetic URL facility', city: 'Synthetic locality', country_code: 'DK', category: 'processing_and_preparation',
      display_precision: 'unmapped', latitude: null, longitude: null, source_type: 'official', publication_profile: 'official', factual_review_status: 'reviewed',
      privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null, publication_warning: null, first_observed_at: null,
      last_observed_at: time, observation_count: 1, lifecycle_status: 'active_observed', provenance_source_id: 'synthetic.source', provenance_source: null,
      provenance_source_name: 'Synthetic source', provenance_source_url: 'https://example.test/source', provenance_retrieved_at: time, source_rights_status: 'cleared', release_id: release, release_ruleset_version: 'synthetic-rules',
    }, meta: { profile: 'official', release_id: release, ruleset_version: 'synthetic-rules', release_created_at: time } });
    return route.fallback();
  });
  await page.goto(`./?lang=pt-BR#/records/${recordId}?profile=official&release_id=${release}`);
  await expect(page.getByRole('heading', { name: 'Synthetic URL facility', level: 1 })).toBeVisible();
  await page.locator('.record-copy').click();
  await expect.poll(() => copied(page)).toBeTruthy();
  expect(new URL((await copied(page))!).search).toBe('?lang=pt-BR');
  expect(new URL((await copied(page))!).hash).toContain(`/records/${recordId}`);
  await page.goto('./?lang=pt-BR#/contribute');
  await page.locator('input[name=label]').fill('Synthetic language tracking fixture');
  await page.locator('select[name=claimed_activity]').selectOption('unclassified');
  await page.locator('.sharing-permission input').check();
  await page.locator('button[type=submit]').click();
  await expect(page.locator('.contribution-receipt')).toBeVisible();
  await page.locator('.contribution-receipt .actions button').click();
  const tracking = new URL((await copied(page))!);
  expect(tracking.search).toBe('?lang=pt-BR');
  expect(tracking.hash).toContain(`submission_id=${submissionId}`);
  await page.locator('.contribution-receipt .actions a').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  expect(lang(page)).toBe('pt-BR');
});
