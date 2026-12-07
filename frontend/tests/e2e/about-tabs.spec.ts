import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';

const map = '#/map?lat=38&lon=-96&z=4&country=US&release_id=synthetic-about-tabs';
const fr = JSON.parse(readFileSync(new URL('../../src/app/locales/fr.json', import.meta.url), 'utf8')) as Record<string, string>;

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await installEmptyPublicMap(page, 'synthetic-about-tabs');
  await page.route('**/health/live', route => route.fulfill({ json: { status: 'ok' } }));
});

for (const width of [320, 390, 1280]) test(`About tabs organize the existing guides and preserve history at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('./?lang=en#/about?map=' + encodeURIComponent(map));
  const tabs = page.getByRole('navigation', { name: 'About sections' });
  await expect(tabs.getByRole('link')).toHaveText(['How to use', 'Records', 'FAQ']);
  await expect(tabs.getByRole('link', { name: 'How to use', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'How to use the map', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What the pins mean', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'APHIS research reports', exact: true })).toHaveCount(0);
  await expect(page.locator('.faq-page')).toHaveCount(0);
  const coverage = (await page.locator('.about-coverage').boundingBox())!;
  const navigation = (await tabs.boundingBox())!;
  expect(navigation.y).toBeGreaterThanOrEqual(coverage.y + coverage.height);
  for (const link of await tabs.getByRole('link').all()) {
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(52);
    await expect(link).toHaveCSS('font-size', '18px');
    await expect(link).toHaveCSS('font-weight', '600');
  }

  await tabs.getByRole('link', { name: 'Records', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Open and share a record', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'APHIS research reports', exact: true })).toBeVisible();
  await expect(page.getByText('Column E narrative', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How to use the map', exact: true })).toHaveCount(0);
  await expect(page.locator('.faq-page')).toHaveCount(0);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('map')).toBe(map);
  expect(new URL(page.url()).searchParams.get('lang')).toBe('en');

  await tabs.getByRole('link', { name: 'FAQ', exact: true }).click();
  await expect.poll(() => page.locator('.faq-page details').count()).toBeGreaterThanOrEqual(12);
  expect(await page.locator('.faq-page details').count()).toBeLessThan(20);
  await expect(page.locator('.faq-page summary').filter({ hasText: /^What can I type into search\?$/ })).toHaveCount(0);
  await expect(page.locator('.faq-page summary').filter({ hasText: /^Where can I find APHIS research reports\?$/ })).toHaveCount(0);
  await expect(page.locator('.about-guide')).toHaveCount(0);
  await expect(page.locator('.faq-page details[open]')).toHaveCount(0);
  await page.goBack();
  await expect(tabs.getByRole('link', { name: 'Records', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await expect(tabs.getByRole('link', { name: 'FAQ', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('FAQ answers support keyboard disclosure and data links retain map context', async ({ page }) => {
  await page.goto('./?lang=en#/about?tab=faq&map=' + encodeURIComponent(map));
  const question = page.locator('summary').filter({ hasText: /^Can I download records or use them from a script\?$/ });
  await question.focus(); await question.press('Enter');
  const answer = question.locator('..');
  await expect(answer).toHaveAttribute('open', '');
  await expect(answer.getByRole('link', { name: 'Downloads', exact: true })).toHaveAttribute('href', '#/database/downloads?map=' + encodeURIComponent(map));
  await answer.getByRole('link', { name: 'Downloads', exact: true }).click();
  await expect(page.locator('.data-tabs').getByRole('link', { name: 'Downloads', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await page.getByText('Does an approved Community post change the map?', { exact: true }).click();
  await expect(page.getByText('No. Publishing a post and updating the facility records are separate decisions.', { exact: true })).toBeVisible();
});

test('legacy FAQ sections keep their meaning while explicit Records tabs remain separate', async ({ page }) => {
  await page.goto('./?lang=en#/about/faq?map=' + encodeURIComponent(map));
  await expect.poll(() => new URL(page.url()).hash).toBe('#/about?section=records&map=' + encodeURIComponent(map));
  await expect(page.getByRole('navigation', { name: 'About sections' }).getByRole('link', { name: 'FAQ', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#technology details').first()).toHaveAttribute('open', '');
  await expect(page.getByText('Python collects and standardizes public datasets. We keep source links, retrieval dates and SHA-256 file checksums.', { exact: true })).toBeVisible();
  await expect(page.getByText('PostgreSQL and PostGIS store records and locations. A Rust API serves them; MapLibre draws the map. Address-based coordinates carry a precision label, and records without a pin remain searchable.', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'About sections' }).getByRole('link', { name: 'Records', exact: true }).click();
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).has('section')).toBe(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'APHIS research reports', exact: true })).toBeVisible();
});

test('translated tabs and expanded answers survive a language change without losing context', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('./?lang=en#/about?tab=faq&map=' + encodeURIComponent(map));
  const first = page.locator('.faq-page details').first();
  await first.locator('summary').click();
  await page.locator('.language-action').click();
  await page.locator('#shared-language-menu').getByRole('button', { name: 'Français', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('.about-tabs').getByRole('link')).toHaveText([fr['How to use']!, fr.Records!, fr.FAQ!]);
  await expect(first).toHaveAttribute('open', '');
  await expect(first.locator('summary')).toHaveText(fr['Does the map include every facility?']!);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('map')).toBe(map);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
