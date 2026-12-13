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
  await expect(tabs.getByRole('link')).toHaveText(['How to use', 'Reports', 'Connections', 'Contribute', 'FAQ']);
  await expect(tabs.getByRole('link', { name: 'How to use', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'How to use the map', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What the pins mean', exact: true })).toBeVisible();
  await expect(page.locator('.about-guide h2')).toHaveText(['What the pins mean', 'How to use the map', 'Open and share a record']);
  await expect(page.getByRole('heading', { name: 'Share a map view', exact: true })).toHaveCount(0);
  await expect(page.locator('.guide-figure img')).toHaveCount(4);
  await expect(page.getByRole('heading', { name: 'APHIS research reports', exact: true })).toHaveCount(0);
  await expect(page.locator('.faq-page')).toHaveCount(0);
  const coverage = (await page.locator('.about-coverage').boundingBox())!;
  const navigation = (await tabs.boundingBox())!;
  expect(navigation.y).toBeGreaterThanOrEqual(coverage.y + coverage.height);
  for (const link of await tabs.getByRole('link').all()) {
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(link).toHaveCSS('font-size', '14px');
    await expect(link).toHaveCSS('font-weight', '600');
  }

  await tabs.getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Open and share a record', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'APHIS research reports', exact: true })).toBeVisible();
  await expect(page.getByText('Column E narrative', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How to use the map', exact: true })).toHaveCount(0);
  await expect(page.locator('.faq-page')).toHaveCount(0);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('map')).toBe(map);
  expect(new URL(page.url()).searchParams.get('lang')).toBe('en');

  await tabs.getByRole('link', { name: 'Connections', exact: true }).click();
  await expect(page.locator('.about-guide h2')).toHaveText(['Connections in a record', 'Read a connection', 'Check the evidence']);
  await expect(page.locator('.about-guide img')).toHaveCount(0);
  await expect(page.locator('.guide-placeholder[role="img"]')).toHaveCount(2);
  for (const placeholder of await page.locator('.guide-placeholder').all()) await expect(placeholder).toContainText('Placeholder:');
  await expect(page.getByText('The inference score reflects', { exact: false })).toContainText('matching rules and signals');
  await expect(page.getByRole('heading', { name: 'APHIS research reports', exact: true })).toHaveCount(0);
  await tabs.getByRole('link', { name: 'Contribute', exact: true }).click();
  await expect(page.locator('.about-guide h2')).toHaveText(['Choose what’s public', 'What you can share', 'After you submit']);
  const privacy = page.locator('section[aria-labelledby="about-contribute-public"]');
  await expect(privacy.locator('p').first()).toHaveText('You can submit evidence anonymously or use a public username. If you add an email for follow-up, it stays private and is used only by the project team.');
  await expect(page.getByRole('heading', { name: 'Your name and email', exact: true })).toHaveCount(0);
  await expect(page.getByText('Anonymous posting hides your name', { exact: false })).toHaveCount(0);
  await expect(privacy).toContainText('uncheck Post my contribution to the community board');
  for (const [name, path] of [['Contribute', 'contribute'], ['Community', 'community'], ['Track a submission', 'contribution-status'], ['Report a privacy concern', 'contribute?type=privacy_removal']] as const) {
    await expect(page.locator('.about-guide').getByRole('link', { name, exact: true })).toHaveAttribute('href', '#/' + path + (path.includes('?') ? '&' : '?') + 'map=' + encodeURIComponent(map));
  }
  await tabs.getByRole('link', { name: 'Reports', exact: true }).click();

  await tabs.getByRole('link', { name: 'FAQ', exact: true }).click();
  await expect.poll(() => page.locator('.faq-page details').count()).toBeGreaterThanOrEqual(10);
  expect(await page.locator('.faq-page details').count()).toBeLessThan(13);
  for (const question of ['What can I contribute?', 'How do I track a submission, and is email required?', 'Do shared links keep my language choice?']) await expect(page.locator('.faq-page summary').filter({ hasText: question })).toHaveCount(0);
  await expect(page.locator('.faq-page summary').filter({ hasText: /^What can I type into search\?$/ })).toHaveCount(0);
  await expect(page.locator('.faq-page summary').filter({ hasText: /^Where can I find APHIS research reports\?$/ })).toHaveCount(0);
  await expect(page.locator('.about-guide')).toHaveCount(0);
  await expect(page.locator('.faq-page details[open]')).toHaveCount(0);
  await page.goBack();
  await expect(tabs.getByRole('link', { name: 'Reports', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await expect(tabs.getByRole('link', { name: 'FAQ', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('About map examples open their search and filters on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./?lang=en#/about?map=' + encodeURIComponent(map));
  const guide = page.locator('#about-start').locator('..');
  const examples = guide.getByRole('link', { name: 'Try it on the map', exact: true });
  await expect(examples).toHaveCount(2);
  const searchScreenshot = guide.getByRole('link', { name: /The search field contains/ });
  await expect(searchScreenshot).toHaveAttribute('target', '_blank');
  await expect(searchScreenshot).toHaveAttribute('href', /map-search[^/]*\.webp$/);
  expect(await searchScreenshot.evaluate(link => link.querySelector('img')!.clientWidth)).toBeGreaterThan((await searchScreenshot.boundingBox())!.width);

  const [ohioSearch] = await Promise.all([
    page.waitForRequest(request => {
      const { pathname, searchParams } = new URL(request.url());
      return pathname === '/api/v2/locations' && searchParams.get('us_state') === 'US-OH' && searchParams.get('category_keys') === 'slaughter';
    }, { timeout: 20_000 }),
    examples.first().click(),
  ]);
  expect(new URL(ohioSearch.url()).searchParams.has('q')).toBe(false);
  const mapParams = () => new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(Number(mapParams().get('lat'))).toBeCloseTo(40.2);
  expect(Number(mapParams().get('lon'))).toBeCloseTo(-82.8);
  expect(Number(mapParams().get('z'))).toBeCloseTo(6);
  await expect(page.getByRole('combobox', { name: 'Search across public release records' })).toBeVisible();
  await page.locator('.masthead').getByRole('link', { name: 'About', exact: true }).click();
  await expect(examples).toHaveCount(2);

  const [austriaSearch] = await Promise.all([
    page.waitForRequest(request => {
      const { pathname, searchParams } = new URL(request.url());
      return pathname === '/api/v2/locations' && searchParams.get('country_code') === 'AT'
        && searchParams.get('category_keys') === 'animal_keeping_and_production';
    }, { timeout: 20_000 }),
    examples.last().click(),
  ]);
  const austriaParams = new URL(austriaSearch.url()).searchParams;
  expect(austriaParams.has('us_state')).toBe(false);
  expect(austriaParams.has('q')).toBe(false);
  expect(mapParams().get('list')).toBe('open');
  await page.goBack();
  await expect(examples).toHaveCount(2);
});

test('plain-text legacy search links still run the original query', async ({ page }) => {
  const [request] = await Promise.all([
    page.waitForRequest(request => {
      const { pathname, searchParams } = new URL(request.url());
      return pathname === '/api/v2/locations' && searchParams.get('q') === 'Example Facility';
    }, { timeout: 20_000 }),
    page.goto('./?lang=en&search=Example+Facility'),
  ]);
  expect(new URL(request.url()).searchParams.has('us_state')).toBe(false);
  await expect(page.getByRole('combobox', { name: 'Search across public release records' })).toHaveValue('Example Facility');
});

test('FAQ answers support keyboard disclosure and data links retain map context', async ({ page }) => {
  await page.goto('./?lang=en#/about?tab=faq&map=' + encodeURIComponent(map));
  const question = page.locator('summary').filter({ hasText: /^Can I download and reuse the data\?$/ });
  await question.focus(); await question.press('Enter');
  const answer = question.locator('..');
  await expect(answer).toHaveAttribute('open', '');
  await expect(answer.getByRole('link', { name: 'Downloads', exact: true })).toHaveAttribute('href', '#/database/downloads?map=' + encodeURIComponent(map));
  await answer.getByRole('link', { name: 'Downloads', exact: true }).click();
  await expect(page.locator('.data-tabs').getByRole('link', { name: 'Downloads', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await page.getByText('When will my contribution appear?', { exact: true }).click();
  await expect(page.getByText('A moderator reviews posts and replies before they appear. Updates to facility records go through a separate evidence review.', { exact: true })).toBeVisible();
});

test('legacy FAQ sections keep their meaning while the old Records tab becomes Reports', async ({ page }) => {
  await page.goto('./?lang=en#/about/faq?map=' + encodeURIComponent(map));
  await expect.poll(() => new URL(page.url()).hash).toBe('#/about?section=records&map=' + encodeURIComponent(map));
  await expect(page.getByRole('navigation', { name: 'About sections' }).getByRole('link', { name: 'FAQ', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#technology details').first()).toHaveAttribute('open', '');
  const sourcing = page.locator('#technology details').first();
  await expect(sourcing.locator('summary')).toHaveText('How do you source the data?');
  await expect(sourcing).toContainText('Each file gets a checksum: a digital fingerprint');
  await expect(sourcing).toContainText('check for missing information and formatting problems');
  await expect(sourcing).toContainText('check the available original sources yourself');
  const technologies = page.locator('#technology details').nth(1);
  await expect(technologies.locator('summary')).toHaveText('Technologies used');
  for (const tool of ['Python', 'PostgreSQL', 'PostGIS', 'Rust', 'Axum', 'Svelte', 'MapLibre']) await expect(technologies).toContainText(tool);
  await expect(page.getByRole('link', { name: 'Explore the code and methods', exact: true })).toHaveAttribute('href', 'https://github.com/eliperez-dev/UntilEveryCage/tree/eli/v2');
  await page.goto('./?lang=en#/about?tab=records&map=' + encodeURIComponent(map));
  await expect.poll(() => new URL(page.url()).hash).toBe('#/about?tab=reports&map=' + encodeURIComponent(map));
  await expect(page.getByRole('navigation', { name: 'About sections' }).getByRole('link', { name: 'Reports', exact: true })).toHaveAttribute('aria-current', 'page');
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
  await expect(page.locator('#shared-language-menu')).not.toContainText('Shared links keep your selected language.');
  await page.locator('#shared-language-menu').getByRole('button', { name: 'Français', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('.about-tabs').getByRole('link')).toHaveText([fr['How to use']!, fr.Reports!, fr.Connections!, fr.Contribute!, fr.FAQ!]);
  await expect(first).toHaveAttribute('open', '');
  await expect(first.locator('summary')).toHaveText(fr['Does the map include every facility?']!);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('map')).toBe(map);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
