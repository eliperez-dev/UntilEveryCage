import { writable } from 'svelte/store';
import { es, type LocaleMessages } from './locales/es';

export const LANGUAGE_OPTIONS = [
  { code: 'en', name: 'English' }, { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' }, { code: 'de', name: 'Deutsch' },
  { code: 'nl', name: 'Nederlands' }, { code: 'da', name: 'Dansk' },
  { code: 'it', name: 'Italiano' }, { code: 'pl', name: 'Polski' },
  { code: 'pt-BR', name: 'Português (Brasil)' }, { code: 'pt-PT', name: 'Português (Portugal)' },
  { code: 'zh-Hans', name: '简体中文' },
] as const;
export type Language = typeof LANGUAGE_OPTIONS[number]['code'];
export const isLanguage = (value: unknown): value is Language => LANGUAGE_OPTIONS.some(option => option.code === value);
const storageKey = 'uec-language';
function storedLanguage(): Language | undefined {
  try { const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(storageKey); return isLanguage(value) ? value : undefined; }
  catch { return; }
}
export function languageFromBrowser(): Language | undefined {
  if (typeof navigator === 'undefined') return;
  let preferences: readonly string[] = [];
  try { preferences = navigator.languages ?? []; } catch { /* Try the single-language fallback. */ }
  if (!preferences.length) {
    try { preferences = [navigator.language]; } catch { return; }
  }
  for (const preference of preferences) {
    try {
      const locale = new Intl.Locale(preference);
      if (locale.language === 'pt') return locale.region === 'PT' ? 'pt-PT' : 'pt-BR';
      // Only Simplified Chinese is translated. Traditional preferences can
      // fall through to the visitor's next supported language instead.
      if (locale.language === 'zh') {
        if (locale.maximize().script === 'Hans') return 'zh-Hans';
      } else if (isLanguage(locale.language)) return locale.language;
    } catch { /* Ignore malformed or unavailable browser locale tags. */ }
  }
}
export function languageFromUrl(): Language | undefined {
  if (typeof window === 'undefined') return;
  const value = new URL(window.location.href).searchParams.get('lang');
  return isLanguage(value) ? value : undefined;
}
const saved = storedLanguage();
const preferredLanguage = (): Language => languageFromUrl() ?? storedLanguage() ?? languageFromBrowser() ?? 'en';
const preferred = preferredLanguage();
let active: Language = preferred === 'es' || (preferred !== 'en' && saved === 'es') ? 'es' : 'en';
const selected = writable<Language>(active);
export const languageLoadState = writable<{ state: 'idle' | 'loading' | 'failed'; requested: Language }>({ state: 'idle', requested: preferred });
const dictionaries: Partial<Record<Language, LocaleMessages>> = { es };
const dictionaryUrls = {
  fr: new URL('./locales/fr.json', import.meta.url).href,
  de: new URL('./locales/de.json', import.meta.url).href,
  nl: new URL('./locales/nl.json', import.meta.url).href,
  da: new URL('./locales/da.json', import.meta.url).href,
  it: new URL('./locales/it.json', import.meta.url).href,
  pl: new URL('./locales/pl.json', import.meta.url).href,
  'pt-BR': new URL('./locales/pt.json', import.meta.url).href,
  'pt-PT': new URL('./locales/pt-PT.json', import.meta.url).href,
  'zh-Hans': new URL('./locales/zh-Hans.json', import.meta.url).href,
};
const failedLoads = new Set<Language>();
async function loadDictionary(value: keyof typeof dictionaryUrls): Promise<LocaleMessages> {
  try {
    // Both Portuguese variants share one complete catalog. Portugal supplies
    // only regional wording; selecting it never changes the active language
    // until both assets have loaded and passed validation.
    const base = value === 'pt-PT' ? dictionaries['pt-BR'] ?? await loadDictionary('pt-BR') : undefined;
    if (base) dictionaries['pt-BR'] = base;
    const response = await fetch(dictionaryUrls[value], { credentials: 'omit', cache: failedLoads.has(value) ? 'reload' : 'force-cache' });
    if (!response.ok) throw new Error('Locale unavailable');
    const messages: unknown = await response.json();
    if (!messages || typeof messages !== 'object' || Array.isArray(messages)) throw new Error('Locale invalid');
    const entries = Object.entries(messages);
    if (entries.some(([key, text]) => (base && !Object.hasOwn(base, key)) || typeof text !== 'string' || !text.trim())) throw new Error('Locale invalid');
    // Full catalogs share one checked source-key set; regional overrides may
    // replace only keys from their validated base.
    if (!base && (entries.length !== Object.keys(es).length || Object.keys(es).some(key => !Object.hasOwn(messages, key)))) throw new Error('Locale invalid');
    failedLoads.delete(value);
    return (base ? { ...base, ...messages } : messages) as LocaleMessages;
  } catch (cause) {
    failedLoads.add(value);
    throw cause;
  }
}
let generation = 0;
let requested = preferred;
function writeLanguageUrl(value: Language) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.set('lang', value);
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href);
}
export async function selectLanguage(value: Language): Promise<boolean> {
  if (!isLanguage(value)) return false;
  requested = value;
  const request = ++generation;
  if (value !== 'en' && !dictionaries[value]) {
    languageLoadState.set({ state: 'loading', requested: value });
    try { dictionaries[value] = await loadDictionary(value as keyof typeof dictionaryUrls); failedLoads.delete(value); }
    catch { failedLoads.add(value); if (request === generation) languageLoadState.set({ state: 'failed', requested: value }); return false; }
  }
  if (request !== generation) return false;
  active = value;
  if (typeof document !== 'undefined') document.documentElement.lang = value;
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(storageKey, value); } catch { /* Preferences may be blocked. */ }
  writeLanguageUrl(value);
  selected.set(value);
  languageLoadState.set({ state: 'idle', requested: value });
  return true;
}
// Keep the existing synchronous store interface for already-loaded English/Spanish.
export const language = { subscribe: selected.subscribe, set: (value: Language) => { void selectLanguage(value); } };
if (typeof document !== 'undefined') document.documentElement.lang = active;
// Do not persist the temporary English fallback over a saved lazy locale.
export const languageReady = selectLanguage(preferred);
// App owns the browser listeners. Repeated hash events must not restart a
// pending request or retry a failed incoming preference behind the user's back.
export function syncLanguageFromUrl(): Promise<boolean> {
  const value = preferredLanguage();
  if (value !== requested) return selectLanguage(value);
  if (active === value) writeLanguageUrl(value);
  return Promise.resolve(active === value);
}
// Shared map/private-preview links keep their existing search sanitization.
export function languageShareHref(href: string, value: Language): string {
  const url = new URL(href, window.location.href);
  url.search = '';
  url.searchParams.set('lang', value);
  return url.href;
}
export function tr(source: string, value: Language = active): string {
  return value === 'en' ? source : dictionaries[value]?.[source as keyof LocaleMessages] ?? source;
}
