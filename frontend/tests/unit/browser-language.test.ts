import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import fr from '../../src/app/locales/fr.json';
import pt from '../../src/app/locales/pt.json';
import ptOverrides from '../../src/app/locales/pt-PT.json';

beforeEach(() => {
  vi.resetModules(); vi.restoreAllMocks(); localStorage.clear();
  history.replaceState(null, '', '/v2-preview/');
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  vi.stubGlobal('fetch', vi.fn(async (input: string) => ({
    ok: true, json: async () => input.endsWith('/pt-PT.json') ? ptOverrides : input.endsWith('/pt.json') ? pt : fr,
  })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('browser language defaults', () => {
  it.each([
    ['en-GB', 'en'], ['es-MX', 'es'], ['fr-CA', 'fr'], ['de-AT', 'de'],
    ['nl-BE', 'nl'], ['da-DK', 'da'], ['it-CH', 'it'], ['pl-PL', 'pl'],
    ['pt-BR', 'pt-BR'], ['pt-PT', 'pt-PT'], ['pt', 'pt-BR'], ['PT-pt', 'pt-PT'],
    ['pt-Latn-PT', 'pt-PT'], ['zh', 'zh-Hans'], ['zh-CN', 'zh-Hans'],
    ['zh-SG', 'zh-Hans'], ['zh-Hans-TW', 'zh-Hans'],
  ])('matches %s to the supported %s interface', async (browser, expected) => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe(expected);
    expect(document.documentElement.lang).toBe(expected);
    expect(new URL(location.href).searchParams.get('lang')).toBe(expected);
  });

  it.each([
    [['ja-JP', 'fr-CA', 'en-US'], 'fr'],
    [['en-GB', 'fr-FR'], 'en'],
    [['invalid_tag', 'de-DE'], 'de'],
    [['zh-Hant-TW', 'fr-FR'], 'fr'],
    [['zh-HK', 'it-IT'], 'it'],
    [['zh-Hant-CN', 'pl-PL'], 'pl'],
    [['ja-JP', 'ar'], 'en'],
  ])('respects the browser preference order %j', async (preferences, expected) => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(preferences);
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe(expected);
  });

  it('uses navigator.language when the ordered list is empty', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([]);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CA');
    const { language, languageReady, tr } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('fr');
    expect(tr('Map')).toBe(fr.Map);
  });

  it.each(['en', 'es'])('preserves the saved %s choice over browser French', async saved => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA']);
    localStorage.setItem('uec-language', saved);
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe(saved);
  });

  it('gives a shared link priority over both saved and browser languages', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA']);
    localStorage.setItem('uec-language', 'es');
    history.replaceState(null, '', '?lang=pt-PT#/about');
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('pt-PT');
    expect(localStorage.getItem('uec-language')).toBe('pt-PT');
  });

  it('ignores invalid saved and URL languages before trying the browser', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA']);
    localStorage.setItem('uec-language', 'unsupported');
    history.replaceState(null, '', '?lang=invalid#/about');
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('fr');
  });

  it('detects the browser language when storage is blocked', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA']);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('Blocked storage'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Blocked storage'); });
    const { language, languageReady } = await import('../../src/app/language');
    expect(await languageReady).toBe(true);
    expect(get(language)).toBe('fr');
    expect(location.search).toBe('?lang=fr');
  });

  it('falls back safely when browser language access is unavailable', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockImplementation(() => { throw Error('Unavailable'); });
    vi.spyOn(navigator, 'language', 'get').mockImplementation(() => { throw Error('Unavailable'); });
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('en');
  });

  it('does not save the temporary English fallback when an automatic catalog load fails', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA']);
    vi.mocked(fetch).mockRejectedValueOnce(Error('Synthetic catalog failure'));
    const { language, languageReady, languageLoadState, selectLanguage, syncLanguageFromUrl } = await import('../../src/app/language');
    expect(await languageReady).toBe(false);
    expect(get(language)).toBe('en');
    expect(localStorage.getItem('uec-language')).toBeNull();
    expect(get(languageLoadState)).toEqual({ state: 'failed', requested: 'fr' });
    await syncLanguageFromUrl();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await selectLanguage('fr')).toBe(true);
    expect(get(language)).toBe('fr');
    expect(localStorage.getItem('uec-language')).toBe('fr');
  });
});
