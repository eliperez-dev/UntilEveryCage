import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { es } from '../../src/app/locales/es';
import fr from '../../src/app/locales/fr';
import de from '../../src/app/locales/de';
import nl from '../../src/app/locales/nl';
import da from '../../src/app/locales/da';
import zhHans from '../../src/app/locales/zh-Hans';
import italian from '../../src/app/locales/it';
import pl from '../../src/app/locales/pl';
import pt from '../../src/app/locales/pt';
import ptOverrides from '../../src/app/locales/pt-PT.json';
import { englishStoryMessages, storyMessages } from '../../src/app/scale-story/messages';
const dictionaries = { fr, de, nl, da, it: italian, pl, 'pt-BR': pt, 'pt-PT': { ...pt, ...ptOverrides }, 'zh-Hans': zhHans };
const assets = { fr, de, nl, da, it: italian, pl, pt, 'pt-PT': ptOverrides, 'zh-Hans': zhHans };
const response = (dictionary: unknown) => ({ ok: true, json: async () => dictionary });
let fetcher: ReturnType<typeof vi.fn>;

describe('additional interface locales', () => {
  beforeEach(() => {
    vi.resetModules(); vi.restoreAllMocks(); localStorage.clear();
    history.replaceState(null, '', '/');
    fetcher = vi.fn(async (input: string) => response(assets[/\/([^/]+)\.json$/.exec(input)![1] as keyof typeof assets]));
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('gives every additional locale the complete source catalog and real public translations', () => {
    const keys = Object.keys(es).sort();
    for (const dictionary of Object.values(dictionaries)) {
      expect(Object.keys(dictionary).sort()).toEqual(keys);
      for (const key of keys) expect(Object.hasOwn(dictionary, key)).toBe(true);
      for (const value of Object.values(dictionary)) expect(value.trim().length).toBeGreaterThan(0);
      for (const source of Object.keys(dictionary)) expect((dictionary as Record<string, string>)[source]!.match(/\{[^{}]+\}/g)?.sort() ?? []).toEqual(source.match(/\{[^{}]+\}/g)?.sort() ?? []);
      for (const source of ['Map', 'Search map', 'Add a facility', 'Clear area search', 'Save this link. You cannot access your submission again without it.'] as const) expect(dictionary[source]).not.toBe(source);
    }
  });
  it('translates recent public Community, email and About copy in every supported locale', () => {
    for (const dictionary of [es, ...Object.values(dictionaries)] as Array<Record<string, string>>) {
      for (const source of ['General post', 'Message', 'Questions, ideas and notes for Community.', 'What the map covers', 'Clusters', 'Facility summary on the map', 'Reports for Oklahoma State University', 'Get status updates about this submission and private messages from moderators. Your email stays private and is kept until you unsubscribe. Use the link in any email to stop these updates.', 'Your email stays private and is kept for up to 180 days.']) {
        expect(typeof dictionary[source]).toBe('string');
        expect(dictionary[source]?.trim()).not.toBe('');
        // Single-word cognates such as French "Message" and Dutch "Clusters"
        // are valid translations; full public phrases must be localized.
        if (source.includes(' ')) expect(dictionary[source]).not.toBe(source);
      }
    }
  });
  it('loads every new locale and keeps unknown source identifiers unchanged', async () => {
    const { selectLanguage, language, tr } = await import('../../src/app/language');
    for (const locale of ['fr', 'de', 'nl', 'da', 'it', 'pl', 'pt-BR', 'pt-PT', 'zh-Hans'] as const) {
      expect(await selectLanguage(locale)).toBe(true);
      expect(get(language)).toBe(locale); expect(document.documentElement.lang).toBe(locale);
      expect(localStorage.getItem('uec-language')).toBe(locale); expect(tr('us.fsis', locale)).toBe('us.fsis');
    }
    const calls = fetcher.mock.calls.length; await selectLanguage('fr'); expect(fetcher.mock.calls).toHaveLength(calls);
  });
  it('keeps every translated story complete with the original interpolation fields', () => {
    for (const locale of Object.keys(dictionaries) as Array<keyof typeof dictionaries>) {
      const messages = storyMessages(locale);
      expect(Object.keys(messages).sort()).toEqual(Object.keys(englishStoryMessages).sort());
      for (const key of Object.keys(englishStoryMessages) as Array<keyof typeof englishStoryMessages>) {
        expect(messages[key].trim()).not.toBe('');
        expect(messages[key].match(/\{[^{}]+\}/g)?.sort() ?? []).toEqual(englishStoryMessages[key].match(/\{[^{}]+\}/g)?.sort() ?? []);
      }
    }
  });
  it('shares the Portuguese base, applies regional wording and restores the chosen variant', async () => {
    localStorage.setItem('uec-language', 'pt-PT');
    const { language, languageReady, selectLanguage, tr } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('pt-PT');
    expect(document.documentElement.lang).toBe('pt-PT');
    expect(tr('Map', 'pt-PT')).toBe(dictionaries['pt-PT'].Map);
    for (const key of Object.keys(ptOverrides)) {
      expect(Object.hasOwn(pt, key)).toBe(true);
      expect(tr(key, 'pt-PT')).toBe(ptOverrides[key as keyof typeof ptOverrides]);
    }
    const calls = fetcher.mock.calls.length;
    expect(await selectLanguage('pt-BR')).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect(localStorage.getItem('uec-language')).toBe('pt-BR');
  });
  it('retains the active locale when regional Portuguese fails and recovers on retry', async () => {
    let unavailable = true;
    fetcher.mockImplementation(async (input: string) => {
      if (input.endsWith('/pt-PT.json') && unavailable) throw new Error('Synthetic unavailable override');
      return response(assets[/\/([^/]+)\.json$/.exec(input)![1] as keyof typeof assets]);
    });
    const { language, selectLanguage } = await import('../../src/app/language');
    await selectLanguage('it');
    expect(await selectLanguage('pt-PT')).toBe(false);
    expect(get(language)).toBe('it');
    expect(localStorage.getItem('uec-language')).toBe('it');
    unavailable = false;
    expect(await selectLanguage('pt-PT')).toBe(true);
    expect(get(language)).toBe('pt-PT');
    expect(fetcher.mock.calls.at(-1)?.[1]).toMatchObject({ cache: 'reload', credentials: 'omit' });
  });
  it('rejects unknown regional override keys rather than silently accepting a broken catalog', async () => {
    fetcher.mockImplementation(async (input: string) => response(input.endsWith('/pt-PT.json') ? { unknown: 'Invalid' } : pt));
    const { language, selectLanguage } = await import('../../src/app/language');
    expect(await selectLanguage('pt-PT')).toBe(false);
    expect(get(language)).toBe('en');
  });
  it('restores a saved lazy locale without overwriting it with temporary English', async () => {
    localStorage.setItem('uec-language', 'fr');
    const { language, languageReady, tr } = await import('../../src/app/language');
    expect(localStorage.getItem('uec-language')).toBe('fr');
    await languageReady; expect(get(language)).toBe('fr'); expect(tr('Map', 'fr')).toBe('Carte');
  });
  it('restores Simplified Chinese and translates generated summaries and review terminology', async () => {
    localStorage.setItem('uec-language', 'zh-Hans');
    const { language, languageReady, tr } = await import('../../src/app/language');
    await languageReady;
    expect(get(language)).toBe('zh-Hans');
    expect(document.documentElement.lang).toBe('zh-Hans');
    for (const source of ['Source-provided coordinates', 'Inferred', 'APHIS Class T carriers transport regulated animals for hire, including by road, air, rail or sea.', 'Save this link. You cannot access your submission again without it.'] as const) {
      expect(tr(source, 'zh-Hans')).toBe((zhHans as Record<string, string>)[source]);
      expect(tr(source, 'zh-Hans')).not.toBe(source);
    }
    expect(tr('us.fsis', 'zh-Hans')).toBe('us.fsis');
  });
  it('keeps the active locale on failure and Retry refetches and recovers', async () => {
    fetcher.mockRejectedValueOnce(new Error('Synthetic unavailable asset'));
    const { selectLanguage, language, languageLoadState } = await import('../../src/app/language');
    await selectLanguage('es'); expect(await selectLanguage('fr')).toBe(false);
    expect(get(language)).toBe('es'); expect(document.documentElement.lang).toBe('es');
    expect(localStorage.getItem('uec-language')).toBe('es'); expect(get(languageLoadState).state).toBe('failed');
    expect(await selectLanguage('fr')).toBe(true); expect(get(language)).toBe('fr');
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ cache: 'reload', credentials: 'omit' });
  });
  it('rejects an incomplete catalog without changing language', async () => {
    fetcher.mockResolvedValueOnce(response({ Map: 'Invalid partial catalog' }));
    const { selectLanguage, language } = await import('../../src/app/language');
    expect(await selectLanguage('fr')).toBe(false); expect(get(language)).toBe('en');
  });
  it('does not apply a stale locale after a newer choice', async () => {
    let finish: ((value: ReturnType<typeof response>) => void) | undefined;
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { selectLanguage, language } = await import('../../src/app/language');
    const pending = selectLanguage('fr'); await vi.waitFor(() => expect(finish).not.toBeUndefined());
    await selectLanguage('es'); finish!(response(fr)); await pending;
    expect(get(language)).toBe('es'); expect(localStorage.getItem('uec-language')).toBe('es');
  });
  it('handles unsupported preferences and unavailable storage', async () => {
    localStorage.setItem('uec-language', 'unsupported');
    const { language, selectLanguage } = await import('../../src/app/language');
    expect(get(language)).toBe('en');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Synthetic blocked storage'); });
    expect(await selectLanguage('nl')).toBe(true); expect(document.documentElement.lang).toBe('nl');
  });
});
