<script lang="ts">
  import type { LabFilters } from '../../design-lab/contract';
  import type { CandidateFacets } from '../../api/TestReleaseRepository';
  import { CATEGORY_PRESENTATIONS } from '../locations/categoryPresentation';
  import { sourceDisplayName } from '../locations/sourcePresentation';
  import { language, tr } from '../../app/language';
  import { FSIS_FILTER_KEYS, FSIS_FILTER_NAMES, FSIS_FILTER_OPTIONS, type FsisFilterKey } from './fsisFilters';
  let { filters, sourceId, facets, facetsStatus, onchange }: {
    filters:LabFilters; sourceId:string|null; facets:CandidateFacets|null;
    facetsStatus:'loading'|'ready'|'error'|'unauthorized';
    onchange(value:{filters:LabFilters;sourceId:string|null}):void;
  } = $props();
  const names:Record<string,string>={slaughter:'Slaughter',animal_keeping_and_production:'Animal keeping',processing_and_preparation:'Processing',research_and_animal_use:'Research',other_regulated_premises:'Other premises',unclassified:'Unclassified'};
  function toggle(field:'categories'|'countries'|'sources', value:string, checked:boolean) {
    const selected = checked ? [...new Set([...filters[field], value])] : filters[field].filter(item => item !== value);
    onchange({filters: {...filters, [field]: selected}, sourceId: field === 'sources' && value === sourceId ? null : sourceId});
  }
  function country(value:string) { try { return new Intl.DisplayNames([$language],{type:'region'}).of(value)??value; } catch { return value; } }
  const countryChoices = $derived([
    ...(facets?.countries ?? []),
    ...filters.countries.filter(value => !facets?.countries.some(facet => facet.value === value)).map(value => ({ value, count: 0 })),
  ]);
  const selectedSources = $derived([...new Set([...(sourceId ? [sourceId] : []), ...filters.sources])]);
  const sourceChoices = $derived([
    ...(facets?.sources ?? []),
    ...selectedSources.filter(value => !facets?.sources.some(facet => facet.value === value)).map(value => ({ value, count: 0, label: sourceDisplayName(value) })),
  ]);
  function sourceName(value: string) { return sourceDisplayName(value, facets?.sources.find(facet => facet.value === value)?.label); }
  function setFsisFilter(key: FsisFilterKey, value: string) {
    const fsis = { ...filters.fsis };
    if (value) fsis[key] = value;
    else delete fsis[key];
    onchange({ filters: { ...filters, fsis }, sourceId });
  }
</script>
<section class="mobile-filter-view" aria-label={tr('Filters',$language)}>
  <div class="mobile-filter-scroll">
    {#if facetsStatus==='loading'}<p role="status">{tr('Loading filters…',$language)}</p>{:else if facetsStatus==='error'||facetsStatus==='unauthorized'}<p role="status">{tr('Filters are unavailable. Search remains available.',$language)}</p>{/if}
    <details open>
      <summary>{tr('Activity category', $language)}</summary>
      <fieldset>
      {#each Object.entries(CATEGORY_PRESENTATIONS) as [key, presentation]}
        <label>
          <input type="checkbox" checked={filters.categories.includes(key)} onchange={event => toggle('categories', key, event.currentTarget.checked)} />
          <span class="swatch" style:background={presentation.color}></span>
          <span>{tr(names[key] ?? presentation.label, $language)}</span>
        </label>
      {/each}
      </fieldset>
    </details>
    <details open>
      <summary>{tr('Country', $language)}<span>{filters.countries.length ? filters.countries.map(country).join(', ') : tr('All countries', $language)}</span></summary>
      <fieldset class="one-column">
        {#each countryChoices as facet (facet.value)}
          <label>
            <input type="checkbox" checked={filters.countries.includes(facet.value)} onchange={event => toggle('countries', facet.value, event.currentTarget.checked)} />
            <span>{country(facet.value)}</span><small>{new Intl.NumberFormat($language).format(facet.count)}</small>
          </label>
        {/each}
      </fieldset>
    </details>
    <details open>
      <summary>{tr('Source', $language)}<span>{selectedSources.length ? selectedSources.map(sourceName).join(', ') : tr('All sources', $language)}</span></summary>
      <fieldset class="one-column">
        {#each sourceChoices as facet (facet.value)}
          <label>
            <input type="checkbox" checked={selectedSources.includes(facet.value)} onchange={event => toggle('sources', facet.value, event.currentTarget.checked)} />
            <span>{facet.label ?? facet.value}</span><small>{new Intl.NumberFormat($language).format(facet.count)}</small>
          </label>
        {/each}
      </fieldset>
    </details>
    <details open={Object.keys(filters.fsis ?? {}).length > 0}>
      <summary>{tr('USDA slaughter and processing', $language)}</summary>
      <div class="fsis-fields">
        {#each FSIS_FILTER_KEYS as key (key)}
          <label>
            <span>{tr(FSIS_FILTER_NAMES[key], $language)}</span>
            <select value={filters.fsis?.[key] ?? ''} onchange={event => setFsisFilter(key, event.currentTarget.value)}>
              <option value="">{tr('All', $language)}</option>
              {#each FSIS_FILTER_OPTIONS[key] as [value, label] (value)}
                <option {value}>{tr(label, $language)}</option>
              {/each}
            </select>
          </label>
        {/each}
        <p>{tr('Applies to USDA FSIS records with a reported value.', $language)}</p>
      </div>
    </details>
  </div>
</section>
<style>
  .mobile-filter-view{display:flex;flex:1;min-height:0;flex-direction:column;background:var(--panel);color:var(--ink)}
  .mobile-filter-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 0 .85rem .4rem; }
  fieldset { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 .65rem; margin: .4rem 0; padding: 0; border: 0; min-width: 0; }
  summary { color: var(--ink); font-size: .9375rem; font-weight: 600; }
  label { display: flex; align-items: center; gap: .4rem; min-height: 2rem; padding-block: .15rem; min-width: 0; font-size: .75rem; line-height: 1.25; }
  label > span { min-width: 0; overflow-wrap: anywhere; }
  input { width: 16px; height: 16px; flex: none; margin: 0; accent-color: var(--ink); }
  .swatch { width: 12px; height: 12px; border-radius: 50%; flex: none; }
  .one-column { grid-template-columns: minmax(0, 1fr); margin: 0 0 .25rem; }
  .one-column small { flex: none; margin-left: auto; color: var(--muted); white-space: nowrap; font-size: inherit; font-variant-numeric: tabular-nums; }
  details { border-top: 1px solid var(--line); }
  details:first-of-type { border-top: 0; }
  summary { display: flex; align-items: center; gap: .65rem; min-height: 2.5rem; cursor: pointer; list-style: none; }
  summary::after { content: '⌄'; margin-inline-start: auto; color: var(--muted); flex: none; }
  summary:has(> span)::after { margin-inline-start: 0; }
  details[open] > summary::after { transform: rotate(180deg); }
  summary > span { max-width: 65%; min-width: 0; margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: .75rem; font-weight: 400; }
  summary::-webkit-details-marker { display: none; }
  p { font-size: .75rem; line-height: 1.5; color: var(--muted); }
  input:focus-visible,summary:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
  .fsis-fields { display: grid; gap: .4rem; padding: .35rem 0 .5rem; }
  .fsis-fields label { display: grid; gap: .2rem; }
  .fsis-fields select { min-width: 0; min-height: 2rem; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: .3rem; padding-inline: .4rem; font: inherit; }
  .fsis-fields p { color: var(--muted); margin: .1rem 0; }
</style>
