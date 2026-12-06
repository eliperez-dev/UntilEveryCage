import { expect, test, type Page } from '@playwright/test';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';
import { DEFAULT_FACILITY_PIN_SCALE } from '../../src/design-lab/components/facilityPinScale';

async function install(page: Page) {
  await installEmptyPublicMap(page, 'synthetic-display-settings');
  await page.route('https://**/*', route => route.abort());
  await page.goto('./#/map?release_id=synthetic-display-settings&lat=45&lon=5&z=8&bearing=20');
  await page.waitForFunction(() => { const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return map?.isStyleLoaded() && map.getSource('locations') && !map.isMoving(); });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#shared-tools-menu summary').click();
  await expect(page.getByLabel('Clustering', { exact: true })).toBeEnabled();
}

test('Settings controls update the live renderer and stay in sync with debug and reset', async ({ page }, testInfo) => {
  await install(page);
  const menu = page.locator('#shared-tools-menu');
  await expect(menu.getByRole('group', { name: 'Map display' })).toBeVisible();
  await expect(menu.getByRole('group', { name: 'Map view' })).toHaveCount(0);
  await expect(menu.getByRole('group', { name: 'Map style' })).toHaveCount(0);
  await expect(menu.getByLabel('Clustering', { exact: true })).toHaveValue('auto');
  const icons = menu.getByRole('slider', { name: 'Icon size', exact: true });
  await expect(icons).toHaveValue(String(DEFAULT_FACILITY_PIN_SCALE));
  await expect(icons).toHaveAttribute('aria-valuetext', '96%');
  await expect(menu.getByLabel('Use optimized pins')).not.toBeChecked();
  await page.evaluate(() => {
    const w = window as any, map = w.__UEC_LOCAL_PREVIEW_MAP__;
    w.__displayOriginalSource = map.getSource('locations');
    w.__displayOriginalCamera = [map.getCenter().toArray(), map.getZoom(), map.getPitch(), map.getBearing()];
  });
  await icons.fill('1.1');
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty('v1-source-pins', 'icon-size'))).toBe(.55);
  await menu.getByLabel('Use optimized pins').check();
  const dots = menu.getByRole('slider', { name: 'Dot size', exact: true });
  await expect(dots).toHaveValue('6.5');
  await dots.fill('9');
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getPaintProperty('source-coordinate-points', 'circle-radius'))).toBe(9);
  expect(await page.evaluate(() => {
    const w = window as any, map = w.__UEC_LOCAL_PREVIEW_MAP__;
    return { source: map.getSource('locations') === w.__displayOriginalSource, camera: JSON.stringify([map.getCenter().toArray(), map.getZoom(), map.getPitch(), map.getBearing()]) === JSON.stringify(w.__displayOriginalCamera) };
  })).toEqual({ source: true, camera: true });
  for (const mode of ['off', 'on', 'auto']) {
    await menu.getByLabel('Clustering', { exact: true }).selectOption(mode);
    await expect(menu.getByLabel('Clustering', { exact: true })).toHaveValue(mode);
  }
  await menu.getByRole('button', { name: 'Debug menu', exact: true }).click();
  const debug = page.getByRole('complementary', { name: 'Debug menu', exact: true });
  await debug.getByText('Map tuning', { exact: true }).click();
  await expect(debug.locator('#cluster-mode')).toHaveValue('auto');
  await expect(debug.locator('#v1-pin-mode')).not.toBeChecked();
  await expect(debug.locator('#coordinate-radius')).toHaveValue('9');
  await debug.locator('#coordinate-radius').fill('5');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await menu.locator('summary').click();
  await expect(dots).toHaveValue('5');
  await page.screenshot({ path: testInfo.outputPath('more-tools-display-desktop.png') });
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await debug.getByRole('button', { name: 'Reset temporary settings', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await menu.locator('summary').click();
  await expect(menu.getByLabel('Clustering', { exact: true })).toHaveValue('auto');
  await expect(menu.getByLabel('Use optimized pins')).not.toBeChecked();
  await expect(icons).toHaveValue(String(DEFAULT_FACILITY_PIN_SCALE));
});

test('Settings display controls fit a 320px phone in all supported languages', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await install(page);
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  for (const [code, name, tools] of [
    ['en', 'English', 'Settings'], ['es', 'Español', 'Configuración'],
    ['fr', 'Français', 'Paramètres'], ['de', 'Deutsch', 'Einstellungen'],
    ['nl', 'Nederlands', 'Instellingen'], ['da', 'Dansk', 'Indstillinger'],
    ['zh-Hans', '简体中文', '设置'],
  ]) {
    await page.locator('.language-action').click();
    await page.locator('#shared-language-menu').getByRole('button', { name, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    await page.getByRole('button', { name: tools, exact: true }).click();
    await page.locator('#shared-tools-menu summary').click();
    const geometry = await page.locator('#shared-tools-menu').evaluate(menu => {
      const bounds = menu.getBoundingClientRect();
      return { fits: bounds.left >= 0 && bounds.right <= innerWidth && menu.scrollWidth <= menu.clientWidth,
        undersized: [...menu.querySelectorAll('select,input[type=range],label.toggle')]
          .filter(control => control.getBoundingClientRect().height < 44)
          .map(control => ({ name: control.id || control.textContent?.trim(), height: control.getBoundingClientRect().height })),
        pageFits: document.documentElement.scrollWidth <= innerWidth,
        brandFits: document.querySelector('.wordmark')!.getBoundingClientRect().right <=
          document.querySelector('.language-action')!.getBoundingClientRect().left };
    });
    expect(geometry, code).toEqual({ fits: true, undersized: [], pageFits: true, brandFits: true });
    if (code === 'de') await page.screenshot({ path: testInfo.outputPath('more-tools-display-mobile-german.png') });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: tools, exact: true })).toBeFocused();
  }
});

test('Settings is available across site tabs and can open map diagnostics', async ({ page }) => {
  await installEmptyPublicMap(page, 'synthetic-display-settings');
  await page.route('https://**/*', route => route.abort());
  for (const route of ['#/', '#/database/api', '#/contribute', '#/about']) {
    await page.goto(`./${route}?map=${encodeURIComponent('#/map?release_id=synthetic-display-settings')}`);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Debug menu', exact: true })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Debug menu', exact: true }).click();
  const debug = page.getByRole('complementary', { name: 'Debug menu', exact: true });
  await expect(debug.getByText('List shown / total', { exact: true })).toBeVisible();
  await debug.getByRole('button', { name: 'Close debug menu', exact: true }).click();
  await expect(debug).toHaveCount(0);
});
