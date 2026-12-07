import { expect, test, type Page } from '@playwright/test';

const id = '550e8400-e29b-41d4-a716-446655440000';
const release = 'synthetic-theme-release';
const observed = '2026-01-01T00:00:00Z';
const row = {
  facility_id: id, canonical_name: 'Synthetic theme facility', city: 'Synthetic locality', country_code: 'DK',
  category: 'processing_and_preparation', source_type: 'official', publication_profile: 'official',
  factual_review_status: 'reviewed', privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null,
  publication_warning: null, display_precision: 'source_reported', latitude: 55, longitude: 10,
  first_observed_at: null, last_observed_at: observed, observation_count: 1, lifecycle_status: 'active_observed',
  provenance_source_id: 'synthetic-theme-source', provenance_source: null, provenance_source_name: 'Synthetic source',
  provenance_source_url: 'https://example.test/source', provenance_retrieved_at: observed, source_rights_status: 'cleared',
  release_id: release, release_ruleset_version: 'synthetic-rules', taxonomy_display_category: 'processing_and_preparation',
  taxonomy_primary_categories: ['processing_and_preparation'],
  aphis_annual_reports: [{ fiscal_year: '2025', species_counts: [{ species: 'dogs', count: 1 }],
    source_url: 'https://direct.aphis.usda.gov/awa/research-facility-report/annual-summary',
    safe_provenance: { source_id: 'us.aphis.annual-reports', evidence_type: 'annual_reports', match_method: 'exact_source_identifier', matched_identifier_types: ['certificate_number'] } }],
};
// Public list responses use the strict list projection; APHIS report links are
// detail-only and must not be included in /locations rows.
const { aphis_annual_reports: detailOnlyReports, ...listRow } = row;
void detailOnlyReports;
const meta = { release_id: release, ruleset_version: 'synthetic-rules', profile: 'official', release_created_at: observed };

async function mockSanitizedApi(page: Page) {
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await page.route('https://server.arcgisonline.com/**', route => route.abort());
  await page.route('**/health/live', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ status: 'ok', service: 'uec-api', application_version: '2.0.0' }),
  }));
  await page.route('**/api/**', async route => {
    const requestUrl = new URL(route.request().url());
    const path = requestUrl.pathname;
    if (!path.startsWith('/api/')) return route.fallback();
    let body: unknown = {};
    if (path === '/api/v2/releases') {
      const profile = requestUrl.searchParams.get('profile') ?? 'official';
      body = { api_version: 'v2', data: profile === 'official' ? [{ release_id: release, created_at: observed }] : [], meta: { profile } };
    } else if (path === '/api/v2/releases/manifest') {
      body = { api_version: 'v2', data: { release_id: release, profile: requestUrl.searchParams.get('profile') ?? 'official', manifest: {}, manifest_sha256: 'a'.repeat(64), suppression_generation: 1 } };
    } else if (path === `/api/v2/locations/${id}`) {
      body = { api_version: 'v2', data: row, meta };
    } else if (path === `/api/v2/locations/${id}/aphis-report-links`) {
      const kind = requestUrl.searchParams.get('kind');
      body = { api_version: 'v2', data: kind === 'annual_reports' ? [{
        reference_id: '550e8400-e29b-41d4-a716-446655440001', source_id: 'us.aphis.annual-reports', evidence_type: 'annual_reports',
        event_date: null, event_period: '2025', source_url: 'https://direct.aphis.usda.gov/awa/research-facility-report/annual-summary',
        report_url: 'https://www.aphis.usda.gov/sites/default/files/synthetic-annual-report.pdf',
        column_e_url: 'https://www.aphis.usda.gov/sites/default/files/synthetic-column-e.pdf',
        reference_origin: 'release_approved_evidence', match_method: 'exact_source_identifier',
      }] : [], meta: { profile: 'official', release_id: release, ruleset_version: meta.ruleset_version, kind, limit: 20, next_cursor: null, public_projection: true } };
    } else if (path === '/api/v2/locations') {
      body = { api_version: 'v2', data: [listRow], meta: { ...meta, total_count: 1, next_cursor: null, coverage_note: 'Synthetic fixture only.' } };
    } else if (path === '/api/v2/discovery/facets') {
      body = { api_version: 'v2', dimensions: {}, meta: { ...meta, coverage_scope: 'synthetic fixture', count_semantics: 'Synthetic test rows only.', filters: { country_code: null, region: null, category: null, source_type: null, display_precision: null, lifecycle_status: null } } };
    } else if (path === '/api/v2/map/feed') {
      body = { api_version: 'v2', data: { type: 'FeatureCollection', features: [{ type: 'Feature', id, geometry: { type: 'Point', coordinates: [row.longitude, row.latitude] }, properties: { facility_id: id, source_id: row.provenance_source_id, category_key: row.taxonomy_display_category, category_keys: row.taxonomy_primary_categories, precision: row.display_precision, weight: 1, country_code: row.country_code } }] }, meta: { profile: 'official', release_id: release, manifest_sha256: 'a'.repeat(64), suppression_generation: 1, feature_count: 1, public_record_count: 1, unmapped_count: 0, release_label: 'Synthetic release', dataset_version: 'synthetic' } };
    } else if (path.startsWith('/api/v2/graph/')) {
      body = { api_version: 'v2-graph-v1', data: [], meta: { ...meta, limit: 20, page_max: 100, next_cursor: null, public_projection: true } };
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
}

const contrast = (foreground: string, background: string) => {
  const luminance = (color: string) => {
    const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
    const linear = channels.map(value => {
      const component = value / 255;
      return component <= 0.04045 ? component / 12.92 : ((component + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  };
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark! + 0.05);
};

async function expectAppSurface(page: Page, selector: string, label: string, pageErrors: string[]) {
  try {
    await expect(page.locator(selector).first(), `${label} surface`).toBeVisible();
  } catch (error) {
    const body = await page.locator('body').innerText().catch(() => '<body text unavailable>');
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\nVisible body text:\n${body.slice(0, 3000)}\nPage errors:\n${pageErrors.join('\n') || '<none>'}`);
  }
}

test('an old light preference has no effect and the language menu stays dark', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('uec-theme', 'light'));
  await page.goto('./#/about');
  await expect(page.getByRole('heading', { name: 'About Until Every Cage is Empty' })).toBeVisible();
  await expect(page.getByRole('banner')).toHaveCSS('color-scheme', 'dark');
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Language', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Language', exact: true })).toHaveCSS('color-scheme', 'dark');
  await expectReadable(page.getByRole('button', { name: 'English', exact: true }), 'Language menu');
});

const publicViews = [
  { route: './#/map?list=open', width: 390, surface: '.results', label: 'map search' },
  { route: `./#/records/${id}?release_id=${release}`, width: 390, surface: '.public-record', label: 'facility' },
  { route: './#/about', width: 1280, surface: '.about-page', label: 'About' },
  { route: './#/database/downloads', width: 1280, surface: '.api-page', label: 'Data' },
] as const;

async function expectReadable(locator: ReturnType<Page['locator']>, label: string) {
  await expect(locator).toBeVisible();
  const style = await locator.evaluate(element => {
    let ancestor: Element | null = element;
    let background = 'rgba(0, 0, 0, 0)';
    while (ancestor && background === 'rgba(0, 0, 0, 0)') {
      background = getComputedStyle(ancestor).backgroundColor;
      ancestor = ancestor.parentElement ?? (ancestor.getRootNode() instanceof ShadowRoot
        ? (ancestor.getRootNode() as ShadowRoot).host
        : null);
    }
    return { color: getComputedStyle(element).color, background };
  });
  expect(style.color).not.toBe('rgba(0, 0, 0, 0)');
  expect(contrast(style.color, style.background), label).toBeGreaterThanOrEqual(4.5);
}

for (const { route, width, surface, label } of publicViews) {
  test(`${label} remains readable in the fixed palette`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.setViewportSize({ width, height: 844 });
    await mockSanitizedApi(page);
    await page.goto(route);
    await expectAppSurface(page, surface, label, pageErrors);
    await expect(page.getByRole('banner')).toHaveCSS('color-scheme', 'dark');
    await expect(page.locator(surface).first()).toHaveCSS('color-scheme', label === 'facility' ? 'light' : 'dark');
    await expectReadable(page.locator(surface).first(), label);

    if (label === 'map search') {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await expect(page.locator('#shared-tools-menu')).toHaveCSS('color-scheme', 'dark');
      await expect(page.getByLabel('Theme', { exact: true })).toHaveCount(0);
    }
    if (label === 'About') {
      await page.locator('.about-tabs').getByRole('link', { name: 'FAQ', exact: true }).click();
      await page.locator('.faq-page summary').first().click();
      await expectReadable(page.locator('.faq-page p').first(), 'FAQ body text');
    }
    if (label === 'facility') {
      await expect(page.locator('.public-record')).toHaveCSS('background-color', 'rgb(242, 240, 232)');
      const paper = (await page.locator('.public-record').boundingBox())!;
      expect(paper.width).toBeLessThan(width);
      expect(paper.x).toBeGreaterThan(0);
      await expectReadable(page.getByRole('tab', { name: 'Location', exact: true }), 'Record tab');
      await expectReadable(page.locator('.aphis-reports a').first(), 'APHIS report link');
    }
    if (label === 'Data') {
      await expectReadable(page.getByRole('link', { name: 'Download CSV' }), 'CSV download');
      await page.getByRole('link', { name: 'API', exact: true }).click();
      const operation = page.locator('.explorer .swagger-ui .opblock').first();
      await operation.locator('.opblock-summary-control').click();
      await expectReadable(operation.locator('table thead th').first(), 'Swagger table heading');
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
