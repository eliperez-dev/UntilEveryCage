import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import fr from '../../src/app/locales/fr.json';
import pt from '../../src/app/locales/pt.json';
import ptOverrides from '../../src/app/locales/pt-PT.json';

beforeEach(() => {
  vi.resetModules(); vi.restoreAllMocks(); localStorage.clear();
  history.replaceState(null, '', '/v2-preview/');
  document.documentElement.lang = 'en';
  vi.stubGlobal('fetch', vi.fn(async (input: string) => ({
    ok: true, json: async () => input.endsWith('/pt-PT.json') ? ptOverrides : input.endsWith('/pt.json') ? pt : fr,
  })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('language in shared URLs', () => {
  it.each(['en', 'es', 'fr', 'de', 'nl', 'da', 'it', 'pl', 'pt-BR', 'pt-PT', 'zh-Hans'])('recognizes the canonical %s URL code', async code => {
    history.replaceState(null, '', `?lang=${code}#/about`);
    const { languageFromUrl, languageReady, language } = await import('../../src/app/language');
    expect(languageFromUrl()).toBe(code);
    await languageReady;
    expect(get(language)).toBe(code);
    expect(new URL(location.href).searchParams.get('lang')).toBe(code);
  });

  it.each(['en', 'fr', 'pt-BR', 'pt-PT'])('gives an incoming %s link precedence over a saved Spanish choice', async code => {
    localStorage.setItem('uec-language', 'es');
    history.replaceState(null, '', `?lang=${code}#/about`);
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe(code);
    expect(localStorage.getItem('uec-language')).toBe(code);
    expect(document.documentElement.lang).toBe(code);
  });

  it.each(['', '?lang=unknown', '?lang=pt', '?lang=FR'])('falls back to the saved choice for absent or invalid language (%s)', async search => {
    localStorage.setItem('uec-language', 'es');
    history.replaceState(null, '', `${search || '/v2-preview/'}#/about`);
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('es');
    expect(new URL(location.href).searchParams.get('lang')).toBe('es');
  });

  it('uses canonical English when neither URL nor browser has a supported choice', async () => {
    localStorage.setItem('uec-language', 'unsupported');
    history.replaceState(null, '', '?lang=unknown#/about');
    const { language, languageReady } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('en');
    expect(location.search).toBe('?lang=en');
  });

  it('replaces only lang while retaining the hash, path, other query fields and history state', async () => {
    const hash = '#/map?lat=38&lon=-96&z=4&pitch=40&bearing=20&release_id=synthetic-release&selected=synthetic-record&country=US&list=open';
    history.replaceState({ navigation: 'preserved' }, '', `/v2-preview/?other=one&other=two&lang=en${hash}`);
    const { selectLanguage, languageReady } = await import('../../src/app/language');
    await languageReady;
    const historyLength = history.length;
    expect(await selectLanguage('pt-PT')).toBe(true);
    expect(location.pathname).toBe('/v2-preview/');
    expect(location.hash).toBe(hash);
    expect(new URL(location.href).searchParams.getAll('other')).toEqual(['one', 'two']);
    expect(new URL(location.href).searchParams.getAll('lang')).toEqual(['pt-PT']);
    expect(history.state).toEqual({ navigation: 'preserved' });
    expect(history.length).toBe(historyLength);
  });

  it('keeps the active locale and desired incoming URL when startup loading fails, then retries', async () => {
    localStorage.setItem('uec-language', 'es');
    history.replaceState(null, '', '?lang=fr&other=preserved#/about');
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Synthetic unavailable locale'));
    const { language, languageReady, languageLoadState, syncLanguageFromUrl, selectLanguage } = await import('../../src/app/language');
    expect(await languageReady).toBe(false);
    expect(get(language)).toBe('es');
    expect(localStorage.getItem('uec-language')).toBe('es');
    expect(location.search).toBe('?lang=fr&other=preserved');
    expect(get(languageLoadState)).toEqual({ state: 'failed', requested: 'fr' });
    expect(await syncLanguageFromUrl()).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await selectLanguage('fr')).toBe(true);
    expect(get(language)).toBe('fr');
    expect(location.search).toBe('?lang=fr&other=preserved');
  });

  it('leaves the current URL unchanged when a menu choice fails', async () => {
    const { selectLanguage, languageReady, language } = await import('../../src/app/language');
    await languageReady;
    await selectLanguage('es');
    const href = location.href;
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Synthetic unavailable locale'));
    expect(await selectLanguage('fr')).toBe(false);
    expect(get(language)).toBe('es');
    expect(location.href).toBe(href);
  });

  it('resyncs navigated URLs and cancels a stale pending locale', async () => {
    const { languageReady, language, syncLanguageFromUrl, selectLanguage } = await import('../../src/app/language');
    await languageReady;
    let finish!: (value: unknown) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = selectLanguage('fr');
    history.pushState(null, '', '?lang=es#/about');
    expect(await syncLanguageFromUrl()).toBe(true);
    finish({ ok: true, json: async () => fr });
    expect(await pending).toBe(false);
    expect(get(language)).toBe('es');
    expect(location.search).toBe('?lang=es');
    history.pushState(null, '', '?lang=en#/community');
    await syncLanguageFromUrl();
    expect(get(language)).toBe('en');
  });

  it('does not install module-global navigation listeners', async () => {
    const { languageReady, language } = await import('../../src/app/language');
    await languageReady;
    history.pushState(null, '', '?lang=es#/about');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(get(language)).toBe('en');
  });

  it('sanitizes shared map and private facility searches to only the active language', async () => {
    history.replaceState(null, '', '?lang=es&private=remove&other=remove#/about');
    const { languageReady, languageShareHref } = await import('../../src/app/language');
    await languageReady;
    for (const hash of ['#/map?lat=38&lon=-96&z=4&selected=synthetic-record', '#/records/synthetic-record?profile=official&release_id=synthetic-release']) {
      const url = new URL(languageShareHref(hash, 'es'));
      expect(url.search).toBe('?lang=es');
      expect(url.hash).toBe(hash);
      expect(url.pathname).toBe('/v2-preview/');
    }
  });
});
