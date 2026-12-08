import { expect, test, type BrowserContext } from '@playwright/test';

async function isolate(context: BrowserContext) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.protocol.startsWith('http') && !['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    if (url.pathname.startsWith('/dev/real-preview/')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ api_version: 'real-preview-v1', data: [], meta: { private_preview: true, next_cursor: null } }) });
    if (url.pathname === '/v2-preview/') {
      const response = await route.fetch();
      return route.fulfill({ response, body: (await response.text()).replace(/<meta name="uec-local-data-mode" content="real-preview">/g, '') });
    }
    return route.fallback();
  });
}

test('the disclosure and credits preserve data context and appear once per non-map surface', async ({ page, context, browserName }) => {
  await isolate(context);
  const map = '#/map?lat=39&lon=-97&z=5&basemap=satellite&list=open&release_id=release-2026-10';
  const suffix = `?map=${encodeURIComponent(map)}`;
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto(`./#/about/faq${suffix}`);
  const footer = page.getByRole('contentinfo', { name: 'Project information' });
  await expect(footer).toHaveCount(1);
  await expect(footer).toContainText('An independent, open-source, ad-free project.');
  await expect(footer).toContainText('CC BY-NC-SA where applicable; source data may have additional terms.');
  await expect(footer.locator('p').first()).toHaveText('An independent, open-source, ad-free project.');
  await expect(footer).toContainText('Counter Adapted from ADAPTT. Original website inspired by Final Nail.');
  await expect(footer.getByRole('navigation')).toHaveCount(0);
  await expect(footer.getByRole('link', { name: /^(Contact|Vegan resources)$/ })).toHaveCount(0);
  const destinations = [
    ['GitHub', 'https://github.com/eliperez-dev/UntilEveryCage'],
    ['Discord', 'https://discord.gg/wbdTHzAZ4b'],
    ['Support the project', 'https://ko-fi.com/untileverycageisempty'],
    ['AGPLv3 or later', 'https://www.gnu.org/licenses/agpl-3.0.html'],
    ['ADAPTT', 'https://www.adaptt.org/'],
    ['Final Nail', 'https://finalnail.com/'],
  ];
  for (const [name, href] of destinations) {
    const link = footer.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noreferrer');
  }
  const data = footer.getByRole('link', { name: 'Data reuse terms' });
  await expect(data).toHaveAttribute('href', `#/database/downloads?focus=terms&map=${encodeURIComponent(map)}`);
  const github = footer.getByRole('link', { name: 'GitHub', exact: true });
  await github.focus(); await expect(github).toBeFocused();
  expect(await github.evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid');
  // WebKit's default keyboard preference skips links in sequential navigation.
  if (browserName !== 'webkit') {
    await page.keyboard.press('Tab');
    await expect(footer.getByRole('link', { name: 'Discord', exact: true })).toBeFocused();
  }
  await page.screenshot({ path: '../target/footer-copy-desktop-1440.png', fullPage: true });
  await data.click();
  await expect(page.getByRole('heading', { name: 'Data', exact: true })).toBeVisible();
  const terms = page.getByRole('heading', { name: 'Reuse and citation', exact: true });
  await expect(terms).toBeFocused();
  await expect(terms).toBeInViewport();
  await data.click();
  await expect(terms).toBeFocused();
  await expect(footer).toHaveCount(1);
  await expect(footer.getByRole('link', { name: 'Contact', exact: true })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Vegan resources', exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toContain(`map=${encodeURIComponent(map)}`);
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Map', exact: true })).toHaveAttribute('href', map);
  for (const route of ['about', 'about/sources', 'contribute/bug', 'records/synthetic-record']) {
    await page.goto(`./#/${route}`); await expect(footer).toHaveCount(1);
  }
  await page.goto('./#/map'); await expect(footer).toHaveCount(0);
});

test('touch disclosure wraps readably at 375px and 320px and data terms remain usable', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 844 }, isMobile: true, hasTouch: true });
  await isolate(context);
  const page = await context.newPage();
  await page.goto('./#/about/faq');
  const footer = page.getByRole('contentinfo', { name: 'Project information' });
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await footer.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const link of await footer.getByRole('link').all()) {
      await expect(link).toBeVisible();
      const rects = await link.evaluate(element => Array.from(element.getClientRects()).map(rect => ({ left: rect.left, right: rect.right })));
      for (const rect of rects) { expect(rect.left).toBeGreaterThanOrEqual(0); expect(rect.right).toBeLessThanOrEqual(width); }
      expect(await link.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(13);
    }
    if (width === 375) await page.screenshot({ path: '../target/footer-copy-touch-375.png', fullPage: false });
  }
  await footer.getByRole('link', { name: 'Data reuse terms' }).tap();
  const terms = page.getByRole('heading', { name: 'Reuse and citation', exact: true });
  await expect(terms).toBeFocused();
  await expect(terms).toBeInViewport();
  await expect(footer).toHaveCount(1);
  await context.close();
});
