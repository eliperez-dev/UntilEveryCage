import { expect, test, type Page } from '@playwright/test';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';
import { DEFAULT_FACILITY_PIN_SCALE } from '../../src/design-lab/components/facilityPinScale';

async function install(page: Page) {
  await installEmptyPublicMap(page, 'synthetic-display-settings');
  await page.route('https://**/*', route => route.abort());
  await page.goto('./#/map?release_id=synthetic-display-settings&lat=45&lon=5&z=8&bearing=20');
  await page.waitForFunction(() => { const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__; return map?.isStyleLoaded() && map.getSource('locations') && !map.isMoving(); });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('Clustering', { exact: true })).toBeEnabled();
}

test('Settings updates the renderer and keeps the inline debug controls in sync', async ({ page }, testInfo) => {
  await install(page);
  const menu = page.locator('#shared-tools-menu');
  await expect(menu.getByRole('list', { name: 'Pin colors' })).toHaveCount(0);
  await expect(menu.getByText('Advanced', { exact: true })).toHaveCount(0);
  await expect(menu.locator('header').getByRole('button', { name: 'Copy link to this map view' })).toBeVisible();
  await expect(menu.getByLabel('Use optimized pins')).toHaveCount(0);
  await expect(menu.getByLabel('Enable debug menu')).toHaveCount(0);
  await expect(page.locator('.map-stage').getByText('Debug menu', { exact: true })).toHaveCount(0);

  const icons = menu.locator('.map-tool-settings').getByRole('slider', { name: 'Icon size', exact: true });
  const mode = menu.getByLabel('Clustering', { exact: true });
  const cutoff = menu.getByRole('slider', { name: 'Expand clusters at zoom' });
  const start = menu.getByRole('slider', { name: 'Total matching facilities', exact: true });
  await expect(icons).toHaveValue(String(DEFAULT_FACILITY_PIN_SCALE));
  await expect(cutoff).toHaveValue('9');
  await start.fill('1500');
  const camera = () => page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    return [map.getCenter().toArray(), map.getZoom(), map.getPitch(), map.getBearing()];
  });
  const originalCamera = await camera();
  await icons.fill('1.1');
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getLayoutProperty('v1-source-pins', 'icon-size'))).toBe(.55);
  await mode.selectOption('off');
  await expect(cutoff).toBeDisabled();
  await mode.selectOption('on');
  await expect(start).toBeDisabled();
  await cutoff.fill('11.5');
  await expect.poll(() => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('locations').getClusterOptions().clusterMaxZoom)).toBe(11);
  expect(await camera()).toEqual(originalCamera);

  const debug = menu.getByRole('complementary', { name: 'Debug menu', exact: true });
  await expect(debug).toHaveCount(0);
  await menu.locator('.debug-tools > summary').click();
  await debug.locator('.cache-controls > summary').click();
  await expect(debug.locator('#debug-tile-fade')).toHaveValue('240');
  await expect(debug.locator('#debug-tile-fade')).toHaveAttribute('max', '1000');
  await expect(debug.locator('#debug-basemap-fade')).toHaveValue('800');
  await expect(debug.locator('#debug-basemap-fade')).toHaveAttribute('max', '1000');
  await expect(debug.locator('#debug-baseline-opacity')).toHaveValue('0.35');
  await debug.getByText('Map tuning', { exact: true }).click();
  await expect(debug.locator('#cluster-max-zoom')).toHaveValue('11.5');
  await expect(debug.locator('#pin-scale')).toHaveValue('1.1');
  await debug.locator('#cluster-max-zoom').fill('10');
  await expect(cutoff).toHaveValue('10');
  await debug.locator('#cluster-radius').fill('65');
  await debug.getByRole('button', { name: 'Close debug menu', exact: true }).click();
  await menu.getByRole('button', { name: 'Reset settings', exact: true }).click();
  await expect(mode).toHaveValue('auto');
  await expect(cutoff).toHaveValue('9');
  await expect(icons).toHaveValue(String(DEFAULT_FACILITY_PIN_SCALE));
  await expect(start).toHaveValue('3000');
  await menu.locator('.debug-tools > summary').click();
  await debug.getByText('Map tuning', { exact: true }).click();
  await expect(debug.locator('#cluster-radius')).toHaveValue('65');
  await debug.getByRole('button', { name: 'Close debug menu', exact: true }).click();
  await expect(debug).toHaveCount(0);
  await expect(menu).toBeVisible();
  await menu.evaluate(element => element.scrollTop = 0);
  await page.screenshot({ path: testInfo.outputPath('more-tools-display-desktop.png') });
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
