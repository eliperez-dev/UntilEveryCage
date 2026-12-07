import { expect, test } from '@playwright/test';
import baseline from '../../../pipeline/contracts/development-baseline.json' with { type: 'json' };
import it from '../../src/app/locales/it.json' with { type: 'json' };
import pl from '../../src/app/locales/pl.json' with { type: 'json' };
import pt from '../../src/app/locales/pt.json' with { type: 'json' };
import overrides from '../../src/app/locales/pt-PT.json' with { type: 'json' };
import { es } from '../../src/app/locales/es';
import fr from '../../src/app/locales/fr.json' with { type: 'json' };
import de from '../../src/app/locales/de.json' with { type: 'json' };
import nl from '../../src/app/locales/nl.json' with { type: 'json' };
import da from '../../src/app/locales/da.json' with { type: 'json' };
import zh from '../../src/app/locales/zh-Hans.json' with { type: 'json' };

const recordId = process.env.UEC_LANGUAGE_ACCEPTANCE_RECORD_ID;
test.skip(!process.env.UEC_REAL_PREVIEW_URL || !recordId, 'Requires a verified local v0 copy and an eligible public record selected privately by the runner.');
// Real record payloads stay local: no traces, screenshots, assertions containing
// source names, console output, or committed record identities.
test.use({ trace: 'off', screenshot: 'off', video: 'off', locale: 'fr-CA' });
test('the approved v0 record remains readable in every translated locale without changing its route', async ({ page }) => {
  test.setTimeout(60_000);
  expect(process.env.UEC_LANGUAGE_ACCEPTANCE_RELEASE).toBe(baseline.release_id);
  expect(/^[0-9a-f-]{36}$/i.test(recordId!)).toBe(true);
  await page.route('https://**/*', route => route.abort());
  await page.goto(`./#/records/${recordId}?release_id=${encodeURIComponent(baseline.release_id)}`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(new URL(page.url()).searchParams.get('lang') === 'fr').toBe(true);
  await expect(page.getByRole('tab', { name: fr.Source, exact: true })).toBeVisible();
  const route = new URL(page.url()).hash;
  for (const [code, messages] of [['es', es], ['fr', fr], ['de', de], ['nl', nl], ['da', da], ['zh-Hans', zh], ['it', it], ['pl', pl], ['pt-BR', pt], ['pt-PT', { ...pt, ...overrides }]] as const) {
    await page.locator('.language-action').click();
    await page.locator(`#shared-language-menu button[lang="${code}"]`).click();
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    expect(new URL(page.url()).searchParams.get('lang') === code).toBe(true);
    const source = page.getByRole('tab', { name: messages.Source, exact: true });
    await source.click();
    await expect(source).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: messages.Location, exact: true })).toBeVisible();
    expect(new URL(page.url()).hash === route).toBe(true);
    expect(await page.locator('h1').count() > 0).toBe(true);
  }
});
