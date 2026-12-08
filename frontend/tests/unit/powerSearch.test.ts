import { describe, expect, it } from 'vitest';
import { DEFAULT_LAB_STATE } from '../../src/design-lab/contract';
import { applySearchSuggestion, canSearchRecords, parseSearch, publicSearchFilters, publicSearchSuggestions, searchPlaceTerm, searchSuggestions } from '../../src/features/search/powerSearch';
import { searchPlaces } from '../../src/features/placeSearch/placeSearch';
import { decodeLabHash, encodeLabHash, reduceLabState } from '../../src/design-lab/state';

const facets = { countries: [{ value: 'ES', label: 'Spain', count: 4 }, { value: 'FR', label: 'France', count: 2 }], sources: [{ value: 'synthetic-register', label: 'Synthetic food register', count: 4 }], categories: [], activities: [] };

describe('structured map search', () => {
  it('only interprets exact country suffixes and recognized category phrases', () => {
    expect(parseSearch('poultry in Spain', DEFAULT_LAB_STATE.filters, facets)).toMatchObject({ query: 'poultry', filters: { countries: ['ES'] } });
    expect(parseSearch('poultry en España', DEFAULT_LAB_STATE.filters, facets)).toMatchObject({ query: 'poultry', filters: { countries: ['ES'] } });
    expect(parseSearch('slaughterhouses in Spain', DEFAULT_LAB_STATE.filters, facets)).toMatchObject({ query: '', filters: { countries: ['ES'], categories: ['slaughter'] } });
    expect(parseSearch('mataderos en España', DEFAULT_LAB_STATE.filters, facets, 'es')).toMatchObject({ query: '', filters: { countries: ['ES'], categories: ['slaughter'] } });
    expect(parseSearch('poultry in neverland', DEFAULT_LAB_STATE.filters, facets).query).toBe('poultry in neverland');
    expect(parseSearch('poultry in Portugal', DEFAULT_LAB_STATE.filters, facets)).toMatchObject({ query: 'poultry', filters: { countries: ['PT'] } });
    expect(parseSearch('slaughterhouses near Spain', DEFAULT_LAB_STATE.filters, facets).query).toBe('slaughterhouses near Spain');
  });

  it('builds localized facet suggestions and applies them without losing other dimensions', () => {
    const country = searchSuggestions('poultry in Espa', facets, 'es').find(option => option.kind === 'country')!;
    expect(country).toEqual({ kind: 'country', value: 'ES', label: 'España', query: 'poultry' });
    const result = applySearchSuggestion(country, { ...DEFAULT_LAB_STATE.filters, categories: ['slaughter'], countries: ['FR'] });
    expect(result).toMatchObject({ query: 'poultry', filters: { countries: ['ES'], categories: ['slaughter'] } });
    expect(searchSuggestions('food reg', facets)).toContainEqual({ kind: 'source', value: 'synthetic-register', label: 'Synthetic food register', query: '' });
    expect(searchSuggestions('slaughter', facets)[0]).toMatchObject({ kind: 'category', value: 'slaughter' });
    expect(searchSuggestions('x', facets)).toEqual([]);
  });

  it('shares every public list predicate with the map match request', () => {
    const state = { ...DEFAULT_LAB_STATE, query: ' poultry ', sourceId: 'synthetic-one', filters: { ...DEFAULT_LAB_STATE.filters, countries: ['ES', 'FR'], categories: ['slaughter', 'processing_and_preparation'], sources: ['synthetic-two'], precisions: ['city' as const] }, searchScope: { kind: 'state' as const, code: 'US-OH' as const } };
    expect(publicSearchFilters(state)).toEqual({ q: 'poultry', category_keys: ['slaughter', 'processing_and_preparation'], country_code: 'ES,FR', source_id: 'synthetic-one,synthetic-two', display_precision: 'city', us_state: 'US-OH' });
  });

  it('shows the best place and filter, or uses both slots for the only matching group', () => {
    const suggestions = (query: string) => publicSearchSuggestions(query, facets, 'en', searchPlaces(searchPlaceTerm(query), 2));
    expect(suggestions('slaughter houses in oh')).toMatchObject([
      { kind: 'state', value: 'US-OH' }, { kind: 'category', value: 'slaughter' },
    ]);
    expect(suggestions('research in San Diego')).toMatchObject([
      { kind: 'place', name: 'San Diego' }, { kind: 'category', value: 'research_and_animal_use' },
    ]);
    expect(suggestions('Springfield').map(suggestion => suggestion.kind)).toEqual(['place', 'place']);
    expect(suggestions('food reg')).toMatchObject([{ kind: 'source', value: 'synthetic-register' }]);
    const volumes = suggestions('processing volume 10');
    expect(volumes).toMatchObject([{ kind: 'processing_volume', value: '2' }, { kind: 'processing_volume', value: '3' }]);
    const first = volumes[0];
    if (!first || first.kind === 'place') throw new Error('Expected a volume suggestion');
    expect(applySearchSuggestion(first, DEFAULT_LAB_STATE.filters, facets))
      .toMatchObject({ query: '', filters: { fsis: { processing_volume: '2' } } });
  });

  it('combines activities with countries and U.S. states', () => {
    const filters = { ...DEFAULT_LAB_STATE.filters, countries: ['ES'], sources: ['synthetic-register'] };
    expect(parseSearch('France', filters, facets)).toEqual({ query: '', filters: { ...filters, countries: ['FR'] } });
    expect(searchSuggestions('calif', facets)[0]).toMatchObject({ kind: 'state', value: 'US-CA', label: 'California' });
    const ohio = searchSuggestions('slaughter houses in oh', facets)[0]!;
    expect(ohio).toMatchObject({ kind: 'state', value: 'US-OH', label: 'Ohio' });
    const intent = { query: '', filters: { ...filters, countries: [], categories: ['slaughter'] }, scope: { kind: 'state', code: 'US-OH' } };
    expect(applySearchSuggestion(ohio, filters, facets)).toEqual(intent);
    expect(parseSearch('slaughter houses in Ohio', filters, facets)).toEqual(intent);
    expect(publicSearchFilters({ ...DEFAULT_LAB_STATE, filters: intent.filters, searchScope: { kind: 'state', code: 'US-OH' } })).toEqual({ category_keys: ['slaughter'], us_state: 'US-OH', source_id: 'synthetic-register' });
  });

  it('keeps too-short text out of both public queries', () => {
    expect(['e', 'ab', 'a.+b', '   '].map(canSearchRecords)).toEqual([false, false, false, false]);
    expect(['poultry', '123', '屠宰', 'São', 'Sa\u0303o'].map(canSearchRecords)).toEqual([true, true, true, true, true]);
    expect(publicSearchFilters({ ...DEFAULT_LAB_STATE, query: 'e' })).not.toHaveProperty('q');
  });

  it('applies a phrase atomically and shares state without including search text', () => {
    const scope = { kind: 'state' as const, code: 'US-OH' as const };
    const initial = { ...DEFAULT_LAB_STATE, selectedId: 'synthetic-facility', searchScope: scope };
    const searched = reduceLabState(initial, { type: 'search', value: parseSearch('poultry in Spain', initial.filters, facets) });
    expect(searched).toMatchObject({ selectedId: null, listOpen: true, query: 'poultry', filters: { countries: ['ES'] }, searchScope: scope });
    expect(reduceLabState({ ...searched, selectedId: 'synthetic-facility' }, { type: 'results' })).toMatchObject({ selectedId: null, listOpen: true, query: 'poultry', searchScope: scope });
    expect(reduceLabState({ ...searched, selectedId: 'synthetic-facility', aggregateMemberIds: ['synthetic-facility'] }, { type: 'close-workspace' })).toMatchObject({ selectedId: null, listOpen: false, aggregateMemberIds: null, query: 'poultry', searchScope: scope });
    const href = encodeLabHash(searched);
    expect(href).not.toContain('poultry');
    expect(decodeLabHash(href)).toMatchObject({ query: '', searchScope: scope });
    expect(reduceLabState(searched, { type: 'reset-filters' })).toMatchObject({ query: '', searchScope: null, filters: DEFAULT_LAB_STATE.filters });
  });
  it('opens state results while retaining selection when requested, and clears only the state',()=>{
    const initial={...DEFAULT_LAB_STATE,listOpen:false,selectedId:'synthetic-selected',query:'poultry',filters:{...DEFAULT_LAB_STATE.filters,countries:['ES'],categories:['slaughter']}};
    const scope = { kind: 'state' as const, code: 'US-OH' as const };
    const applied=reduceLabState(initial,{type:'scope',value:scope,preserveWorkspace:true});
    expect(applied).toEqual({...initial,searchScope:scope,listOpen:true});
    const cleared = reduceLabState(applied, { type: 'scope', value: null, preserveWorkspace: true });
    expect(cleared).toEqual({ ...initial, listOpen: true });
    expect(reduceLabState(initial,{type:'scope',value:scope})).toMatchObject({listOpen:true,selectedId:null,searchScope:scope});
    expect(encodeLabHash(applied)).toContain('us_state=US-OH');
    expect(encodeLabHash(cleared)).not.toContain('us_state');
    expect(decodeLabHash('#/map?us_state=US-ZZ').searchScope).toBeNull();
  });
});
