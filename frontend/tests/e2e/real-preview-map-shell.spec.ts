import { expect, test } from '@playwright/test';

test('map shell mounts and keeps Search, map modes, and navigation operable', async ({ page }) => {
  test.skip(!process.env.UEC_REAL_PREVIEW_URL, 'Requires a populated local real preview');
  await page.goto('/#/map?f1a=field&list=closed');

  const search = page.getByRole('button', { name: /Search map Places, facilities, sources/ });
  await expect(search).toBeVisible(); // Regression: Field must not treat its `state` prop as a store.
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toHaveCount(0);

  await search.click();
  await expect(search).toHaveCount(0); // The drawer replaces the button in place.
  await expect(page.getByRole('searchbox', { name: 'Search across preview records' })).toBeVisible();
  await page.getByRole('button', { name:'Close workspace' }).click();
  await expect(search).toBeVisible();

  const mapStyle = page.locator('.map-navigation').getByRole('group', { name: 'Map style' });
  await expect(mapStyle.getByRole('switch', { name: 'Map style: Street', exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(mapStyle.getByRole('switch')).toHaveText('Street');
  await mapStyle.getByRole('switch').click();
  await expect(mapStyle.getByRole('switch', { name: 'Map style: Satellite', exact: true })).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'About', exact: true }).click();
  await expect(page.getByRole('heading', { name:'About Until Every Cage is Empty' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Map' }).click();
  await expect(search).toBeVisible();
});

test('the grouped primary links retain the rich preview context across Contribute and About', async ({ page }) => {
  test.skip(!process.env.UEC_REAL_PREVIEW_URL, 'Requires the isolated local preview fixture');
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await page.route('https://server.arcgisonline.com/**', route => route.abort());
  await page.route('**/dev/real-preview/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/counts')
      ? { api_version: 'real-preview-v1', data: { facility_candidate_count: 0, numeric_coordinate_count: 0, city_postal_count: 0, map_visible_count: 0 } }
      : path.endsWith('/facets')
        ? { api_version: 'real-preview-v1', data: [] }
        : { api_version: 'real-preview-v1', data: [], meta: { private_preview: true, next_cursor: null } };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  const primary = page.getByRole('navigation', { name: 'Primary' });
  await page.goto('/#/map?f1a=field&list=closed');
  await expect(page.getByRole('button', { name: /Search map Places, facilities, sources/ })).toBeVisible();
  for (const label of ['Map','Data','Contribute','About']) await expect(primary.getByRole('link', { name: label, exact: true })).toBeVisible();
  await expect(primary.getByRole('link', { name: 'About', exact: true })).toBeVisible();

  await primary.getByRole('link', { name: 'Contribute' }).click();
  await expect(page.getByRole('heading', { name: 'Add a facility' })).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toContain('map=%23%2Fmap%3Ff1a%3Dfield');
  const shellNav = page.getByRole('navigation', { name: 'Primary' });
  for (const label of ['Map', 'Contribute']) await expect(shellNav.getByRole('link', { name: label })).toBeVisible();
  await expect(shellNav.getByRole('link', { name: 'About', exact: true })).toBeVisible();

  await shellNav.getByRole('link', { name: 'About', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'About Until Every Cage is Empty' })).toBeVisible();
  await shellNav.getByRole('link', { name: 'Map' }).click();
  await expect(page.getByRole('button', { name: /Search map Places, facilities, sources/ })).toBeVisible();
  for (const label of ['Map', 'Contribute']) await expect(primary.getByRole('link', { name: label })).toBeVisible();
  await expect(primary.getByRole('link', { name: 'About', exact: true })).toBeVisible();

  await primary.getByRole('link', { name: 'Data', exact: true }).click();
  await expect(page.getByRole('heading', { name:'Data', exact:true })).toBeVisible();
  for (const label of ['Map', 'Contribute']) await expect(primary.getByRole('link', { name: label })).toBeVisible();
  await expect(primary.getByRole('link', { name: 'About', exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toContain('f1a=field');
  await primary.getByRole('link', { name: 'Map' }).click();
  await expect(page.getByRole('button', { name: /Search map Places, facilities, sources/ })).toBeVisible();
  expect(new URL(page.url()).hash).toContain('f1a=field');
});

test('320px shell keeps the locator clear of counts and hides it behind Debug', async ({ page }) => {
  test.skip(!process.env.UEC_REAL_PREVIEW_URL, 'Requires a populated local real preview');
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/#/map?f1a=field&list=closed');
  const locator = page.locator('.world-position');
  const counts = page.locator('.private-counts');
  await expect(locator).toBeVisible();
  await expect(counts).toBeVisible();
  const locatorBox = await locator.boundingBox();
  const countsBox = await counts.boundingBox();
  expect(locatorBox && countsBox && locatorBox.y + locatorBox.height < countsBox.y).toBe(true);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#shared-tools-menu .debug-tools > summary').click();
  await expect(page.getByRole('complementary', { name: 'Debug menu' })).toBeVisible();
  await expect(locator).toBeHidden();
});
