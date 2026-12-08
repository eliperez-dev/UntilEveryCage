<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { PostKind } from '../../api/ReviewedContributionsRepository';
  import { countryOptions } from '../countryOptions';
  import { language, tr } from '../language';
  let { countries = $bindable<string[]>([]), types = $bindable<PostKind[]>([]), onclose, mobileSort }: {
    countries?: string[]; types?: PostKind[]; onclose(): void; mobileSort?: Snippet;
  } = $props();
  let countryQuery = $state('');
  const countryNames = $derived(new Intl.DisplayNames([$language], { type: 'region' }));
  const localizedCountries = $derived(countryOptions.map(option => ({
    ...option,
    label: countryNames.of(option.code) ?? option.name,
  })));
  const visibleCountries = $derived.by(() => {
    const query = searchText(countryQuery);
    if (!query) return localizedCountries;
    return localizedCountries.filter(option => searchText(option.label).includes(query)
      || searchText(option.name).includes(query) || option.code.toLowerCase() === query);
  });
  function searchText(value: string) {
    return value.toLocaleLowerCase($language).normalize('NFD').replace(/\p{M}/gu, '').trim();
  }
  function toggleCountry(code: string, checked: boolean) { countries = checked ? [...countries, code] : countries.filter(value => value !== code); }
  function toggleType(kind: PostKind, checked: boolean) { types = checked ? [...types, kind] : types.filter(value => value !== kind); }
</script>
<svelte:window onkeydown={event => { if (event.key === 'Escape') onclose(); }} />
<section class="community-filters" id="community-filters" aria-label={tr('Community filters', $language)}>
  <header><h2>{tr('Filters', $language)}</h2><button class="close" type="button" aria-label={tr('Close filters', $language)} onclick={onclose}>×</button></header>
  {@render mobileSort?.()}
  <div class="choices">
    <fieldset><legend>{tr('Contribution type', $language)}</legend>
      <label><input type="checkbox" checked={!types.length} onchange={() => types = []} />{tr('All types', $language)}</label>
      {#each [{kind:'general',label:'General post'},{kind:'facility',label:'New facility'},{kind:'evidence',label:'Evidence'}] as option}
        <label><input type="checkbox" checked={types.includes(option.kind as PostKind)} onchange={event => toggleType(option.kind as PostKind, event.currentTarget.checked)} />{tr(option.label, $language)}</label>
      {/each}
    </fieldset>
    <fieldset><legend>{tr('Country', $language)}</legend>
      <label><input type="checkbox" checked={!countries.length} onchange={() => countries = []} />{tr('All countries', $language)}</label>
      <label class="country-search-label" for="community-country-search">{tr('Search countries', $language)}</label>
      <input id="community-country-search" class="country-search" type="search" bind:value={countryQuery} autocomplete="off" aria-controls="community-country-options" />
      <div class="country-list" id="community-country-options">
        {#each visibleCountries as option (option.code)}
          <label><input type="checkbox" checked={countries.includes(option.code)} onchange={event => toggleCountry(option.code, event.currentTarget.checked)} />{option.label}</label>
        {/each}
        <p class="country-empty" role="status">{#if !visibleCountries.length}{tr('No matching countries.', $language)}{/if}</p>
      </div>
    </fieldset>
  </div>
  <footer><button type="button" onclick={() => { countries = []; types = []; countryQuery = ''; }}>{tr('Clear filters', $language)}</button><button type="button" class="show-results" onclick={onclose}>{tr('Show results', $language)}</button></footer>
</section>
<style>
  .community-filters {
    padding: .8rem 1rem 1rem;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
  }
  header, footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: .5rem;
  }
  h2 { margin: 0; font-size: 1rem; }
  button {
    min-height: 2.75rem;
    padding: .5rem .75rem;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: var(--panel);
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }
  button:not(.show-results):hover { background: var(--panel-hover); }
  .close { width: 2.75rem; padding: 0; font-size: 1.4rem; }
  .choices {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 1.5rem;
    margin: .75rem 0;
  }
  fieldset { padding: 0; border: 0; margin: 0; min-width: 0; }
  legend { margin-bottom: .3rem; font-size: .85rem; font-weight: 650; }
  label {
    display: flex;
    gap: .6rem;
    align-items: center;
    min-height: 2.75rem;
    font-size: .85rem;
    overflow-wrap: anywhere;
  }
  input[type='checkbox'] { width: 1rem; height: 1rem; flex: none; accent-color: var(--ink); }
  .country-search-label { min-height: 0; margin: .25rem 0; }
  .country-search {
    display: block;
    width: 100%;
    min-height: 2.75rem;
    margin-bottom: .35rem;
    padding: .45rem .65rem;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: var(--page);
    color: var(--ink);
    font: inherit;
  }
  .country-empty { margin: .35rem 0; color: var(--ink-secondary); }
  .country-empty:empty { margin: 0; }
  .country-list { max-height: 16.5rem; overflow: auto; padding: .2rem; }
  .show-results { border-color: var(--ink); background: var(--ink); color: var(--page); }
  .show-results:hover { opacity: .9; }
  :is(input, button):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  @media (max-width: 38rem) {
    .community-filters { padding-inline: .65rem; }
    .choices { grid-template-columns: minmax(0, 1fr); gap: .85rem; }
    label, button, .country-search { font-size: 1rem; }
    .close { font-size: 1.4rem; }
  }
</style>
