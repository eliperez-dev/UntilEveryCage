import { expect, test, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import publicApi from '../../../docs/api/public-openapi.json' with { type: 'json' };

const publicGetCount = Object.values(publicApi.paths).filter(path => 'get' in path).length;

function operation(page: Page, path: string) {
  return page.locator('.opblock').filter({ has: page.locator('.opblock-summary-path').filter({ hasText: new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
}
async function isolatedPage(page: Page) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol.startsWith('http') && !['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/dev/real-preview/')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    return route.fallback();
  });
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await page.route('https://server.arcgisonline.com/**', route => route.abort());
}

test('the legacy Help route opens its section within About', async ({ page }) => {
  await isolatedPage(page);
  await page.goto('./#/about/help?map=%23%2Fmap%3Flat%3D44.5%26lon%3D8.1');
  await expect(page.getByRole('heading', { name: 'Help, support and connect', exact: true })).toBeVisible();
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.locator('#help').getByRole('link', { name: 'GitHub', exact: true })).toBeVisible();
  await page.locator('.about-tabs').getByRole('link', { name: 'Contribute', exact: true }).click();
  await expect(page.getByText('Save your private tracking link', { exact: false })).toBeVisible();
  await expect(page.getByText('If you add an email for follow-up', { exact: false })).toBeVisible();
});

test('Swagger is local and lazy, renders real GET operations and executes only on request', async ({ page, baseURL }) => {
  await isolatedPage(page);
  let writes = 0; let locationReads = 0; let swaggerAssets = 0; let currentReleaseReads = 0;
  const historicalRelease = 'synthetic-historical-release';
  let releaseDefaultManifest!: () => void;
  const defaultManifestReady = new Promise<void>(resolve => { releaseDefaultManifest = resolve; });
  const external: string[] = [];
  const allowedOrigin = new URL(baseURL ?? 'http://127.0.0.1:4173/v2-preview/').origin;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.includes('swagger-ui')) swaggerAssets += 1;
    if (url.protocol.startsWith('http') && url.origin !== allowedOrigin) external.push(url.origin);
  });
  await page.route('**/api/v2/releases?**', async route => {
    const profile = new URL(route.request().url()).searchParams.get('profile');
    if (profile === 'official') {
      currentReleaseReads += 1;
      await defaultManifestReady;
    }
    await route.fulfill({ json: { api_version: 'v2', data: profile === 'official' ? [
      { release_id: 'synthetic-release', created_at: '2026-10-31T00:00:00Z' },
      { release_id: historicalRelease, created_at: '2026-10-18T00:00:00Z' },
    ] : [], meta: { profile } } });
  });
  await page.route('**/api/**', async route => {
    if (!new URL(route.request().url()).pathname.startsWith('/api/')) { await route.fallback(); return; }
    if (new URL(route.request().url()).pathname === '/api/v2/releases') { await route.fallback(); return; }
    if (new URL(route.request().url()).pathname === '/api/v2/discovery/facets') {
      const releaseId = new URL(route.request().url()).searchParams.get('release_id');
      await route.fulfill({ json: { api_version: 'v2', dimensions: {}, meta: {
        profile: 'official', release_id: releaseId, ruleset_version: 'synthetic', release_created_at: '2026-10-31T00:00:00Z',
        coverage_scope: 'synthetic', count_semantics: 'synthetic', filters: {},
      } } });
      return;
    }
    if (route.request().method() !== 'GET') writes += 1;
    else if (new URL(route.request().url()).pathname.startsWith('/api/v2/locations')) locationReads += 1;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ api_version: 'v2', data: [], meta: { profile: 'official', next_cursor: null } }) });
  });
  await page.goto('./#/about');
  await expect(page.getByRole('heading', { name: 'About Until Every Cage is Empty' })).toBeVisible();
  expect(swaggerAssets).toBe(0);
  await page.getByRole('link', { name: 'Data', exact: true }).click();
  const pending = page.getByRole('button', { name: 'Download CSV', exact: true });
  await expect(pending).toBeDisabled();
  const placeholder = await pending.boundingBox();
  releaseDefaultManifest();
  const download = page.getByRole('link', { name: 'Download CSV', exact: true });
  await expect(download).toHaveAttribute('href', '/api/v2/locations.csv?profile=official&release_id=synthetic-release');
  const ready = await download.boundingBox();
  expect(ready!.y).toBeCloseTo(placeholder!.y, 0);
  expect(ready!.height).toBeCloseTo(placeholder!.height, 0);
  await expect(page.getByRole('combobox', { name: 'Public release', exact: true })).toHaveValue('synthetic-release');
  expect(swaggerAssets).toBe(0);
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await expect(page.locator('.opblock')).toHaveCount(publicGetCount);
  expect(swaggerAssets).toBeGreaterThan(0);
  await expect(page.locator('.opblock-summary-method')).toHaveText(Array(publicGetCount).fill('GET'));
  expect(locationReads).toBe(0); expect(writes).toBe(0);
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Authorize', exact: true })).toHaveCount(0);
  const list = operation(page, '/api/v2/locations');
  await list.locator('.opblock-summary-control').click();
  await list.getByRole('button', { name: 'Try it out', exact: true }).click();
  await list.getByRole('button', { name: 'Execute', exact: true }).click();
  await expect(list.locator('.responses-inner')).toContainText('200');
  expect(locationReads).toBe(1); expect(writes).toBe(0); expect(external).toEqual([]);
  expect(new URL(page.url()).hash.split('?')[0]).toBe('#/database/api');
  expect(currentReleaseReads).toBe(1);

  await page.goto('./#/database/downloads?map=' + encodeURIComponent('#/map?release_id=' + historicalRelease));
  await expect(download).toHaveAttribute('href', '/api/v2/locations.csv?profile=official&release_id=' + historicalRelease);
  await expect(page.getByText('API release ID:', { exact: false })).toContainText(historicalRelease);
  const release = page.getByRole('combobox', { name: 'Public release', exact: true });
  await expect(release.getByRole('option')).toHaveCount(2);
  await release.selectOption('synthetic-release');
  await expect(download).toHaveAttribute('href', '/api/v2/locations.csv?profile=official&release_id=synthetic-release');
});

test('a community warning precedes execution and remains with a displayed community response', async ({ page }) => {
  await isolatedPage(page);
  await page.route('**/api/v2/locations?**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ api_version: 'v2', data: [], meta: { profile: 'community', next_cursor: null } }) }));
  await page.goto('./#/about/api');
  const list = operation(page, '/api/v2/locations');
  await list.locator('.opblock-summary-control').click();
  await list.getByRole('button', { name: 'Try it out', exact: true }).click();
  const profile = list.locator('tr').filter({ has: page.locator('.parameter__name').filter({ hasText: /^profile/ }) }).locator('select');
  await profile.selectOption('community');
  const warning = page.getByText('Unreviewed community claims are not verified by Until Every Cage.', { exact: true }).first();
  await expect(warning).toBeVisible();
  await list.getByRole('button', { name: 'Execute', exact: true }).click();
  await expect(list.locator('.responses-inner')).toContainText('"community"');
  await profile.selectOption('official');
  await expect(warning).toBeVisible();
  await expect(list.locator('.responses-inner')).toContainText('"community"');
});

test('About and expanded API paths stay usable on mobile with direct masthead links', async ({ page }) => {
  await isolatedPage(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/about/api');
  await expect(page.locator('.opblock')).toHaveCount(publicGetCount);
  const list = operation(page, '/api/v2/locations');
  await list.locator('.opblock-summary-control').click();
  await list.getByRole('button', { name: 'Try it out', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'About', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'About Until Every Cage is Empty' })).toBeVisible();
  await expect(page.getByRole('banner')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('evidence explains existing records and validates an edited prefill before sending', async ({ page }) => {
  test.skip(process.env.VITE_COMMUNITY_PILOT !== 'true', 'Requires local enabled intake.');
  const record = '27d7ef4b-39de-4d9f-bacc-4062f560321e';
  let writes = 0;
  await isolatedPage(page);
  await page.route('**/api/community/capabilities', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ enabled: true, types: ['facility', 'evidence', 'correction', 'duplicate', 'privacy_removal'] }) }));
  await page.route('**/api/community/submissions', async route => {
    writes += 1;
    expect(route.request().postDataJSON().target_record_id).toBe(record);
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ submission_id: record, receipt_secret: 'synthetic-tutorial-test-receipt', status: 'received' }) });
  });
  await page.goto(`./#/contribute/evidence?target=${record}`);
  await expect(page.getByRole('navigation', { name: 'Contribution type', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add evidence', exact: true })).toBeVisible();
  await expect(page.getByText('Linked record', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  const reference = page.getByRole('textbox', { name: 'Facility', exact: true });
  await reference.fill('this is not a record link');
  await page.getByLabel(/What did you find/).fill('Synthetic evidence explanation');
  await page.getByLabel(/I have permission to share/).check();
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose a facility or paste its record link.');
  expect(writes).toBe(0);
  await reference.fill(`https://example.test/v2-preview/#/records/${record}`);
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByRole('heading', { name: 'Contribution received' })).toBeVisible();
  expect(writes).toBe(1);
});

test('conditional manifest GET preserves If-None-Match and handles 304 without changing routes', async ({ page }) => {
  await isolatedPage(page);
  // WebKit cannot fulfill a mocked 304 through its interception protocol.
  // Use an isolated loopback server so every browser receives a real HTTP 304.
  const server = createServer((request, response) => {
    response.writeHead(request.method === 'OPTIONS' ? 204 : 304, {
      ETag: '"synthetic-etag"',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'If-None-Match',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    });
    response.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Synthetic manifest server did not bind.');
  try {
    let conditionalHeader: string | undefined;
    await page.route('**/api/v2/releases/manifest?**', async route => {
      conditionalHeader = route.request().headers()['if-none-match'];
      expect(route.request().method()).toBe('GET');
      expect(route.request().headers()).not.toHaveProperty('authorization');
      await route.continue({ url: `http://127.0.0.1:${address.port}/manifest` });
    });
    await page.goto('./#/about/api');
    const manifest = operation(page, '/api/v2/releases/manifest');
    await manifest.locator('.opblock-summary-control').click();
    await manifest.getByRole('button', { name: 'Try it out', exact: true }).click();
    const header = manifest.locator('tr').filter({ has: page.locator('.parameter__name').filter({ hasText: 'If-None-Match' }) }).locator('input');
    await header.fill('"synthetic-etag"');
    await manifest.getByRole('button', { name: 'Execute', exact: true }).click();
    await expect(manifest.locator('.responses-inner')).toContainText('304');
    expect(conditionalHeader).toBe('"synthetic-etag"');
    expect(new URL(page.url()).hash).toMatch(/^#\/(?:about|database)\/api$/);
    } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('explorer text remains readable and narrow parameters use the available page width', async ({ page }) => {
  await isolatedPage(page);
  await page.goto('./#/about/api');
  await expect(page.locator('.opblock')).toHaveCount(publicGetCount);
  const list = operation(page, '/api/v2/locations');
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.opblock-tag svg path').first()).toHaveCSS('fill', 'rgb(213, 221, 210)');
    await list.locator('.opblock-summary').hover();
    for (const expanded of [false, true]) {
      if (expanded) await list.locator('.opblock-summary-control').click();
      const contrasts = await list.locator('.opblock-summary').evaluate(summary => {
        const channel = (value: number) => { const scaled = value / 255; return scaled <= .04045 ? scaled / 12.92 : ((scaled + .055) / 1.055) ** 2.4; };
        const luminance = (color: string) => { const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(Number); return channel(rgb[0]!) * .2126 + channel(rgb[1]!) * .7152 + channel(rgb[2]!) * .0722; };
        const background = luminance(getComputedStyle(summary.closest('.opblock')!).backgroundColor);
        return [...summary.querySelectorAll('.opblock-summary-path, .opblock-summary-description')].filter(element => getComputedStyle(element).display !== 'none').map(element => { const foreground = luminance(getComputedStyle(element).color); return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05); });
      });
      for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(4.5);
      if (expanded) await list.locator('.opblock-summary-control').click();
    }
  }
  await list.locator('.opblock-summary-control').click();
  const row = list.locator('tr').filter({ has: page.locator('.parameter__name').filter({ hasText: /^profile/ }) });
  const name = await row.locator('.parameters-col_name').boundingBox();
  const description = await row.locator('.parameters-col_description').boundingBox();
  expect(description!.y).toBeGreaterThan(name!.y);
  expect(Math.abs(name!.x - description!.x)).toBeLessThan(1);
  const api = await page.locator('.api-page').boundingBox();
  expect(api!.x).toBe(16); expect(api!.width).toBe(343);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('./#/about/help');
  const help = await page.locator('.faq-page').boundingBox();
  const tabs = await page.locator('.about-tabs').boundingBox();
  expect(help).toMatchObject({ x: tabs!.x, width: tabs!.width });
  await expect(page.locator('.about-guide')).toHaveCount(0);
});
