import { expect, test, type Page } from '@playwright/test';
import it from '../../src/app/locales/it.json' with { type: 'json' };
import pl from '../../src/app/locales/pl.json' with { type: 'json' };
import pt from '../../src/app/locales/pt.json' with { type: 'json' };
import ptOverrides from '../../src/app/locales/pt-PT.json' with { type: 'json' };
import { es } from '../../src/app/locales/es';
import fr from '../../src/app/locales/fr.json' with { type: 'json' };
import de from '../../src/app/locales/de.json' with { type: 'json' };
import nl from '../../src/app/locales/nl.json' with { type: 'json' };
import da from '../../src/app/locales/da.json' with { type: 'json' };
import zh from '../../src/app/locales/zh-Hans.json' with { type: 'json' };
import { installEmptyPublicMap } from '../fixtures/empty-public-map';

const choices = [
  { code: 'es', name: 'Español', messages: es },
  { code: 'fr', name: 'Français', messages: fr },
  { code: 'de', name: 'Deutsch', messages: de },
  { code: 'nl', name: 'Nederlands', messages: nl },
  { code: 'da', name: 'Dansk', messages: da },
  { code: 'zh-Hans', name: '简体中文', messages: zh },
  { code: 'it', name: 'Italiano', messages: it },
  { code: 'pl', name: 'Polski', messages: pl },
  { code: 'pt-BR', name: 'Português (Brasil)', messages: pt },
  { code: 'pt-PT', name: 'Português (Portugal)', messages: { ...pt, ...ptOverrides } },
] as const;

async function choose(page: Page, name: string) {
  await page.locator('.language-action').click();
  const button = page.locator('#shared-language-menu').getByRole('button', { name, exact: true });
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await expect(page.locator('#shared-language-menu')).toHaveCount(0);
}

for (const choice of choices) test(`${choice.name} preserves map context, localizes forms and restores on reload`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installEmptyPublicMap(page, 'synthetic-language-release');
  await page.route('**/api/community/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/community/capabilities') return route.fulfill({ json: {
      enabled: true, email_updates_enabled: true,
      types: ['facility', 'general', 'evidence', 'correction', 'duplicate', 'privacy_removal'],
    } });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('./#/map?lat=38&lon=-96&z=4&release_id=synthetic-language-release&country=US&list=closed');
  await expect(page.locator('#field-search')).toBeVisible();
  const context = page.url().split('#')[1];
  await choose(page, choice.name);
  await expect(page.locator('html')).toHaveAttribute('lang', choice.code);
  await expect(page.locator('.masthead nav').getByRole('link', { name: choice.messages.Map, exact: true })).toBeVisible();
  expect(page.url().split('#')[1]).toBe(context);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', choice.code);
  expect(page.url().split('#')[1]).toBe(context);

  await page.goto('./#/contribute?type=general');
  await expect(page.locator('.intake h2')).toHaveText(choice.messages['General post']);
  await page.locator('input[name=title]').fill('Synthetic untranslated title');
  await page.locator('textarea[name=description]').fill('Synthetic user content stays in its original language.');
  await page.locator('.optional-details > summary').click();
  await page.locator('input[name=public_username]').fill('Synthetic Reader');
  await expect(page.locator('#contact-help')).toHaveText(choice.messages['Your email stays private and is kept for up to 180 days for submission status updates and private moderator follow-ups. No spam or promotions. You can stop these emails at any time using the link in an email.']);
  await expect(page.locator('input[name=contact_email]').locator('..')).toContainText(choice.messages['(Optional)']);
  const country = page.getByRole('combobox', { name: choice.messages.Country, exact: true });
  await expect(country.locator('option[value=IT]')).toHaveText(new Intl.DisplayNames([choice.code], { type: 'region' }).of('IT')!);
  await choose(page, 'English');
  await expect(page.locator('input[name=title]')).toHaveValue('Synthetic untranslated title');
  await expect(page.locator('textarea[name=description]')).toHaveValue('Synthetic user content stays in its original language.');
  await choose(page, choice.name);
  await expect(page.locator('input[name=public_username]')).toHaveValue('Synthetic Reader');
  const editor = page.locator('.post-composer-surface');
  await expect(editor.locator('input[name=title]')).toHaveValue('Synthetic untranslated title');
  await expect(editor).toContainText('Synthetic Reader');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('./#/about');
  await expect(page.getByRole('heading', { name: choice.messages['How to use the map'], exact: true })).toBeVisible();
  await expect(page.locator('.guide-figure figcaption').first()).toHaveText(choice.messages['Search for “slaughterhouses in Ohio”']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('all eleven language choices remain reachable on a short phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('./#/faq');
  await page.locator('.language-action').click();
  await expect(page.locator('#shared-language-menu .language-options button')).toHaveCount(11);
  for (const choice of choices) {
    const option = page.locator('#shared-language-menu').getByRole('button', { name: choice.name, exact: true });
    await option.scrollIntoViewIfNeeded();
    await expect(option).toBeInViewport();
    expect(await option.evaluate(element => {
      const box = element.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return box.height >= 44 && (hit === element || Boolean(hit && element.contains(hit)));
    })).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.language-action')).toBeFocused();
});

test('new catalogs stay lazy and a missing Portuguese variant preserves the active language until retry succeeds', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (/\/(it|pl|pt|pt-PT)(?:-[^/]+)?\.json(?:\?|$)/.test(request.url())) requests.push(new URL(request.url()).pathname);
  });
  await page.goto('./#/faq');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(requests).toEqual([]);
  await choose(page, 'Italiano');
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  let blocked = true;
  await page.route(url => /\/pt-PT(?:-[^/]+)?\.json$/.test(url.pathname), route => blocked ? route.abort() : route.fallback());
  await page.locator('.language-action').click();
  await page.getByRole('button', { name: 'Português (Portugal)', exact: true }).click();
  await expect(page.locator('#shared-language-menu [role=alert]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  expect(await page.evaluate(() => localStorage.getItem('uec-language'))).toBe('it');
  blocked = false;
  await page.locator('#shared-language-menu .language-error button').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
  await expect(page.locator('#shared-language-menu')).toHaveCount(0);
});
