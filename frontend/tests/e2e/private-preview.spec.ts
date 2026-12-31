import { test, expect, type Page } from '@playwright/test';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';

test.beforeEach(async ({ page }) => {
  await installEmptyPublicMap(page, 'synthetic-public-release');
});

test('private preview query does not expose operator controls or candidate data', async ({ page }) => {
  const previewRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.includes('/api/dev/preview/')) previewRequests.push(request.url());
  });

  await page.goto('./?preview=dev-candidates&mode=local-v2#/map');
  await expect(page.getByRole('heading', { name: 'Investigative map', exact: true })).toBeVisible();
  await expect(page.getByLabel(/operator token/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /load private candidates|preview export/i })).toHaveCount(0);
  await expect(page.getByText(/private candidate|not reviewed or published/i)).toHaveCount(0);
  expect(previewRequests).toEqual([]);
});

test('failed preview responses cannot fall back to fixture records in the public shell', async ({ page }) => {
  let interceptedPreviewRequests = 0;
  await page.route('**/api/dev/preview/**', async route => {
    interceptedPreviewRequests += 1;
    await route.fulfill({ status: 401, body: JSON.stringify({ error: 'dev_preview_auth_failed' }) });
  });

  await page.goto('./?preview=dev-candidates#/records/synthetic-record-1');
  await expect(page.getByRole('heading', { name: 'Record' })).toBeVisible();
  await expect(page.getByText(/synthetic demonstration|private candidate facility/i)).toHaveCount(0);
  expect(interceptedPreviewRequests).toBe(0);
});

test('test-release mode cannot enable preview CSV or list/detail requests', async ({ page }) => {
  const previewRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.includes('/api/dev/preview/')) previewRequests.push(request.url());
  });

  await page.goto('./?preview=test-release#/database');
  await expect.poll(() => new URL(page.url()).hash.split('?')[0]).toBe('#/map');
  await expect(page.getByRole('complementary', { name:'Search, filters, and results' })).toBeVisible();
  await expect(page.getByRole('button', { name: /download|export/i })).toHaveCount(0);
  await expect(page.getByLabel(/operator token/i)).toHaveCount(0);
  expect(previewRequests).toEqual([]);
});

async function configurePreview(page: Page, mode: 'candidate-preview' | 'real-preview') {
  await page.route('**/v2-preview/', async route => {
    const response = await route.fetch();
    const html = (await response.text()).replace(/<meta name="uec-local-data-mode" content="[^"]*">/g, '');
    await route.fulfill({ response, body: html.replace('</head>', `<meta name="uec-local-data-mode" content="${mode}"></head>`) });
  });
}

test('a rejected candidate map feed stays failed until the projection cache is cleared', async ({ page }) => {
  await configurePreview(page, 'candidate-preview');
  await page.route('**/api/dev/preview/test-release/**', route => route.fulfill({ status: 404, json: {} }));
  let requests = 0;
  await page.route('**/api/dev/preview/test-release/map/feed', route => route.fulfill({
    json: {
      api_version: 'dev-test-v1', data: { points: [] },
      meta: {
        private_preview: true, candidate_only: true, test_only: ++requests === 1,
        bounded: true, scope: 'candidate_map', zoom_max: 14, snapshot_id: 'a'.repeat(64),
        release_id: 'synthetic-candidate', preview_label: 'Synthetic candidate',
      },
    },
  }));
  await page.goto('./#/map');
  const error = page.getByRole('alert').filter({ hasText: /did not confirm its configured private boundary/ });
  await expect(error).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#shared-tools-menu .debug-tools > summary').click();
  const debug = page.getByRole('complementary', { name: 'Debug menu' });
  await debug.getByText('Renderer & timing', { exact: true }).click();
  expect(requests).toBe(1);
  await debug.getByRole('button', { name: 'Clear projection cache', exact: true }).click();
  await expect.poll(() => requests).toBe(2);
  await page.waitForFunction(() => Boolean(
    (window as Window & { __UEC_LOCAL_PREVIEW_MAP__?: import('maplibre-gl').Map })
      .__UEC_LOCAL_PREVIEW_MAP__?.getSource('locations'),
  ));
  await expect(error).toBeHidden();
});

test('private record details preserve a withheld name and safe evidence links', async ({ page }) => {
  await configurePreview(page, 'real-preview');
  const id = 'a0000000-0000-4000-8000-000000000001';
  let recordSource: string | null = null;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (url: string) => { document.documentElement.dataset.copiedRecord = url; } },
    });
  });
  await page.route(`**/dev/real-preview/locations/${id}`, route => route.fulfill({
    json: { api_version: 'real-preview-v1', data: {
      candidate_id: id, source_id: 'synthetic.register', display_name: null,
      location_class: 'unmapped_private_observation', display_precision: 'city_postal_coarse',
      country_code: 'DK', city: null, postal_code: null, latitude: null, longitude: null,
      coordinate_precision: null, coordinate_review_status: 'pending_human_privacy_review',
      factual_review_status: 'not_reviewed', privacy_screening_status: 'pending',
      project_approval: false, publication_status: 'not_published', preview_label: 'Synthetic preview',
      source_name: 'Synthetic register', source_url: 'https://example.test/register',
      source_record_url: recordSource, evidence_summary: 'Synthetic evidence',
    } },
  }));
  await page.goto(`./#/records/${id}?f1a=field`);
  const detail = page.getByRole('article', { name: 'Name not shown' });
  await expect(detail.getByText('Name not shown, privacy review pending')).toBeVisible();
  await expect(detail.getByText('Unmapped · no map location supplied')).toBeVisible();
  await expect(detail.getByText('Synthetic evidence')).toBeVisible();
  const source = detail.getByRole('region', { name: 'Source and review' });
  await expect(source.getByRole('link', { name: /Synthetic register/ })).toHaveAttribute('href', 'https://example.test/register');
  await expect(source.getByRole('link', { name: /Open source record/ })).toHaveCount(0);
  await expect(source.getByText('Retrieved', { exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Copy facility link' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-copied-record', new RegExp(`#/records/${id}(?:\\?|$)`));
  recordSource = 'http://example.test/insecure';
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('unsafe source link');
  await expect(detail).toHaveCount(0);
});
