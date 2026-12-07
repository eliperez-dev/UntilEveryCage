import type { LabFilters, LabState, SearchScope } from '../../design-lab/contract';
import type { CandidateFacets } from '../../api/TestReleaseRepository';
import type { LocationFilters } from '../../api/LocalLocationRepository';
import { CATEGORY_FILTER_LABELS, CATEGORY_PRESENTATIONS, type CategoryPresentationKey } from '../locations/categoryPresentation';
import { isTaxonomyPrimaryKey } from '../../domain/taxonomy';
import { tr, type Language } from '../../app/language';
import { countryOptions as allCountries } from '../../app/countryOptions';
import type { PlaceSuggestion } from '../placeSearch/placeSearch';
import { FSIS_FILTER_OPTIONS } from './fsisFilters';
import stateRows from '../placeSearch/usStates.json';

// Generalized Natural Earth 1:110m state boundaries, v5.1.2 (public domain).
type StateBoundary = GeoJSON.Polygon | GeoJSON.MultiPolygon;
const usStates = stateRows as readonly { code: string; name: string; geometry: StateBoundary }[];
export const stateSearchName = (code: string) => usStates.find(state => state.code === code)?.name;
export const stateSearchBoundary = (code: string): StateBoundary | null => usStates.find(state => state.code === code)?.geometry ?? null;
export const canSearchRecords = (query: string) => {
  const normalized = query.normalize('NFC');
  return /[\p{L}\p{N}]{3}/u.test(normalized) || /[\u3400-\u4dbf\u4e00-\u9fff]{2}/u.test(normalized);
};

type SearchSelection = { query: string; filters: LabFilters; scope?: SearchScope };
const volumeFields = { slaughter_volume: 'Slaughter volume', processing_volume: 'Processing volume' } as const;
type VolumeField = keyof typeof volumeFields;
export type SearchSuggestion = Readonly<{ kind: 'country' | 'state' | 'category' | 'source' | VolumeField; value: string; label: string; query: string }>;
type SearchOption = Readonly<{ kind: SearchSuggestion['kind']; value: string; label: string; aliases: readonly string[] }>;
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim().replace(/\s+/g, ' ');
const unique = (values: readonly string[]) => [...new Set(values)];

function countryOptions(facets: CandidateFacets | null, locale: Language, includeAllCountries: boolean): SearchOption[] {
  const names = unique([locale, 'en', 'es']).map(language => new Intl.DisplayNames([language], { type: 'region' }));
  const countries = includeAllCountries
    ? allCountries.map(({ code, name }) => ({ value: code, label: name }))
    : (facets?.countries ?? []);
  return countries.filter(country => /^[A-Z]{2}$/.test(country.value)).map(country => {
    const labels = names.map(display => display.of(country.value) ?? country.value);
    return { kind: 'country', value: country.value, label: labels[0] ?? country.label ?? country.value, aliases: unique([country.value, country.label ?? country.value, ...labels]) };
  });
}

function options(facets: CandidateFacets | null, locale: Language, includeStates: boolean): SearchOption[] {
  return [
    ...countryOptions(facets, locale, includeStates),
    ...(includeStates ? usStates.map(({ code, name }): SearchOption => ({ kind: 'state', value: code, label: name, aliases: [name, code] })) : []),
    ...Object.entries(CATEGORY_PRESENTATIONS).map(([value, presentation]): SearchOption => {
      const short = CATEGORY_FILTER_LABELS[value as CategoryPresentationKey];
      return { kind: 'category', value, label: tr(presentation.label, locale), aliases: unique([
        presentation.label, tr(presentation.label, locale), short, tr(short, locale),
        ...(value === 'slaughter' ? ['slaughterhouses', 'slaughterhouse', 'slaughter houses', 'slaughter house', 'mataderos', 'matadero'] : []),
      ]) };
    }),
    ...(facets?.sources ?? []).map(facet => ({ kind: 'source' as const, value: facet.value, label: facet.label ?? facet.value, aliases: unique([facet.value, facet.label ?? facet.value]) })),
  ];
}

const locationSuffix = (query: string) => query.trim().match(/^(.*?)\s+(?:in|en|dans|in der|i)\s+(.+)$/i);
export const searchPlaceTerm = (query: string) => locationSuffix(query)?.[2] ?? query.trim();
export const searchPlacePrefix = (query: string) => locationSuffix(query)?.[1] ?? '';
const isPlace = (kind: SearchOption['kind']) => kind === 'country' || kind === 'state';
const isVolume = (kind: SearchOption['kind']): kind is VolumeField => kind === 'slaughter_volume' || kind === 'processing_volume';
const exactMatch = (option: SearchOption, term: string) => option.aliases.some(alias => normalize(alias) === term);

export function parseSearch(query: string, filters: LabFilters, facets: CandidateFacets | null, locale: Language = 'en', includeStates = true): SearchSelection {
  const choices = options(facets, locale, includeStates);
  const suffix = locationSuffix(query);
  const placeTerm = normalize(suffix?.[2] ?? query);
  const place = choices.find(option => isPlace(option.kind) && exactMatch(option, placeTerm));
  const remaining = place ? (suffix?.[1] ?? '').trim() : query.trim();
  const category = choices.find(option => option.kind === 'category' && exactMatch(option, normalize(remaining)));
  let result = category ? { ...filters, categories: [category.value] } : filters;
  if (place) result = { ...result, countries: place.kind === 'country' ? [place.value] : [] };
  return {
    query: category ? '' : remaining, filters: result,
    ...(place?.kind === 'state' ? { scope: { kind: 'state', code: place.value } } : {}),
  };
}

function rankedSuggestions(query: string, choices: SearchOption[]) {
  const suffix = locationSuffix(query);
  const placeTerm = normalize(searchPlaceTerm(query));
  const otherTerm = normalize(suffix?.[1] ?? query);
  return choices.flatMap(option => {
    const term = isPlace(option.kind) ? placeTerm : otherTerm;
    if (term.length < 2 && !/\p{Script=Han}/u.test(term)) return [];
    const aliases = option.aliases.map(normalize);
    const rank = aliases.includes(term) ? 0 : aliases.some(alias => alias.startsWith(term)) ? 1 : aliases.some(alias => alias.includes(term)) ? 2 : -1;
    const suggestion: SearchSuggestion = { kind: option.kind, value: option.value, label: option.label,
      query: (isPlace(option.kind) ? suffix?.[1] : suffix?.[2])?.trim() ?? '' };
    return rank >= 0 ? [{ suggestion, rank }] : [];
  }).sort((a, b) => a.rank - b.rank);
}

export function searchSuggestions(query: string, facets: CandidateFacets | null, locale: Language = 'en', limit = 6, includeStates = true): SearchSuggestion[] {
  const ranked = rankedSuggestions(query, options(facets, locale, includeStates));
  if (locationSuffix(query)) ranked.sort((a, b) => Number(isPlace(b.suggestion.kind)) - Number(isPlace(a.suggestion.kind)));
  return ranked.slice(0, Math.min(12, Math.max(0, limit))).map(({ suggestion }) => suggestion);
}

export function publicSearchSuggestions(query: string, facets: CandidateFacets | null, locale: Language, cities: readonly PlaceSuggestion[]) {
  if (query.trim().length < 2 && !/\p{Script=Han}/u.test(query)) return [];
  const volumeTerm = normalize(locationSuffix(query)?.[1] ?? query);
  const volumes = (Object.keys(volumeFields) as VolumeField[]).flatMap(kind => {
    const field = tr(volumeFields[kind], locale);
    if (!/\d/.test(volumeTerm) && !(volumeTerm.includes(' ') && normalize(field).startsWith(volumeTerm))) return [];
    return FSIS_FILTER_OPTIONS[kind].map(([value, name]): SearchOption => {
      const band = tr(name, locale);
      return { kind, value, label: field + ' · ' + band, aliases: [field + ' ' + band, band,
        volumeFields[kind] + ' ' + name, name] };
    });
  });
  const ranked = rankedSuggestions(query, [...options(facets, locale, true), ...volumes]);
  const places: { suggestion: SearchSuggestion | PlaceSuggestion; rank: number }[] = ranked.filter(({ suggestion }) => isPlace(suggestion.kind));
  places.push(...cities.map(suggestion => ({ suggestion, rank: Math.min(2, suggestion.matchTier) })));
  places.sort((a, b) => a.rank - b.rank);
  const other = ranked.filter(({ suggestion }) => !isPlace(suggestion.kind));
  const selected = places[0] && other[0] ? [places[0], other[0]] : [...places, ...other].slice(0, 2);
  return selected.map(({ suggestion }) => suggestion);
}

export function applySearchSuggestion(suggestion: SearchSuggestion, filters: LabFilters, facets: CandidateFacets | null = null, locale: Language = 'en'): SearchSelection {
  if (isPlace(suggestion.kind)) {
    const parsed = parseSearch(suggestion.query, filters, facets, locale);
    return {
      ...parsed,
      filters: { ...parsed.filters, countries: suggestion.kind === 'country' ? [suggestion.value] : [] },
      scope: suggestion.kind === 'state' ? { kind: 'state', code: suggestion.value } : null,
    };
  }
  const parsed = parseSearch(suggestion.query, filters, facets, locale);
  if (!canSearchRecords(parsed.query)) parsed.query = '';
  if (isVolume(suggestion.kind)) {
    return { ...parsed, filters: { ...parsed.filters, fsis: { ...parsed.filters.fsis, [suggestion.kind]: suggestion.value } } };
  }
  const key = suggestion.kind === 'category' ? 'categories' : 'sources';
  return { ...parsed, filters: { ...parsed.filters, [key]: unique([...parsed.filters[key], suggestion.value]) } };
}

export function isSearchScope(value: unknown): value is SearchScope {
  if (value === null) return true;
  if (!value || typeof value !== 'object') return false;
  const scope = value as Record<string, unknown>;
  return scope.kind === 'state' && typeof scope.code === 'string' && Boolean(stateSearchName(scope.code));
}

/** One projection is shared by the list and the all-matching map request. */
export function publicSearchFilters(state: Pick<LabState, 'query' | 'filters' | 'sourceId' | 'searchScope'>): LocationFilters {
  const scope = state.searchScope;
  if (!isSearchScope(scope)) throw new Error('The selected search area is invalid.');
  const sourceIds = unique([...(state.sourceId ? [state.sourceId] : []), ...state.filters.sources]);
  return {
    ...(canSearchRecords(state.query) ? { q: state.query.trim() } : {}),
    category_keys: state.filters.categories.filter(isTaxonomyPrimaryKey),
    ...(state.filters.countries.length ? { country_code: state.filters.countries.join(',') } : {}),
    ...(sourceIds.length ? { source_id: sourceIds.join(',') } : {}),
    ...(state.filters.precisions.length ? { display_precision: state.filters.precisions.join(',') } : {}),
    ...(scope?.kind === 'state' ? { us_state: scope.code } : {}),
    ...state.filters.fsis,
  };
}
