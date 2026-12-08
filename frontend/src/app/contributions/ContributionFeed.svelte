<script lang="ts">
  import { onDestroy, untrack, type Snippet } from 'svelte';
  import { createReviewedContributionsRepository, type ContributionPage, type PublishedContribution, type PostKind, type ContributionSort } from '../../api/ReviewedContributionsRepository';
  import type { InitialFacilityContributions } from '../recordContributionsData';
  import PublishedContributionCard from './PublishedContribution.svelte';
  import { language, tr } from '../language';
  let { facilityId = '', releaseId = '', country = '', countries = [], types = [], sort = 'newest', topicIndex = false, returnMapHref = '', initial, empty, oncount }: {
    facilityId?: string; releaseId?: string; country?: string; countries?: readonly string[]; types?: readonly PostKind[]; sort?: ContributionSort;
    topicIndex?: boolean;
    returnMapHref?: string;
    initial?: InitialFacilityContributions | undefined;
    empty?: Snippet;
    oncount?(count: number, exact: boolean): void;
  } = $props();
  const repository = createReviewedContributionsRepository();
  const unavailable = 'Contributions could not be loaded. Please try again.';
  const initialPage = untrack(() => initial && 'page' in initial ? initial.page : undefined);
  let items = $state.raw<PublishedContribution[]>(initialPage?.contributions ?? []);
  let next = $state<string | null>(initialPage?.next_cursor ?? null);
  let total = $state(initialPage?.total_count);
  let busy = $state(false), error = $state(untrack(() => initial && 'error' in initial ? unavailable : '')), retry = $state(0);
  let generation = 0;
  onDestroy(() => { ++generation; });
  function setPage(page: ContributionPage) {
    items = page.contributions;
    next = page.next_cursor;
    total = page.total_count;
    oncount?.(page.total_count ?? page.contributions.length, page.total_count !== undefined || page.next_cursor === null);
  }
  $effect(() => {
    if (initial && retry === 0) return;
    const facility = facilityId, release = releaseId, selectedCountry = country, selectedCountries = countries, selectedTypes = types, selectedSort = sort;
    const controller = new AbortController(); const request = ++generation;
    items = []; next = null; busy = true; error = '';
    void repository.list({ facilityId: facility, releaseId: release, country: selectedCountry, countries: selectedCountries, types: selectedTypes, sort: selectedSort, signal: controller.signal })
      .then(page => { if (request === generation && !controller.signal.aborted) setPage(page); })
      .catch(() => { if (request === generation && !controller.signal.aborted) error = unavailable; })
      .finally(() => { if (request === generation && !controller.signal.aborted) busy = false; });
    return () => { controller.abort(); ++generation; };
  });
  async function more() {
    if (!next || busy) return;
    const request = generation; busy = true; error = '';
    try {
      const page = await repository.list({ facilityId, releaseId, country, countries, types, sort, before: next });
      if (request === generation) {
        const seen = new Set(items.map(item => item.contribution_id));
        const combined = [...items, ...page.contributions.filter(item => !seen.has(item.contribution_id))];
        const count = page.next_cursor === null ? combined.length : Math.max(total ?? 0, combined.length);
        setPage({ contributions: combined, next_cursor: page.next_cursor, ...(total !== undefined ? { total_count: count } : {}) });
      }
    } catch { if (request === generation) error = unavailable; }
    finally { if (request === generation) busy = false; }
  }
</script>
<div class="contribution-feed" class:topic-index={topicIndex} aria-busy={busy}>
  {#each items as item (item.contribution_id)}<PublishedContributionCard contribution={item} {topicIndex} {returnMapHref} />{/each}
  {#if busy}<p role="status">{tr('Loading contributions…', $language)}</p>{/if}
  {#if error}<p role="alert">{tr(error, $language)}</p><button type="button" disabled={busy} onclick={() => { if (items.length && next) void more(); else retry += 1; }}>{tr('Retry', $language)}</button>
  {:else if !busy && !items.length && (next === null || total === 0)}
    <div class="empty">{#if empty}{@render empty()}{:else}{tr('No approved contributions yet.', $language)}{/if}</div>
  {/if}
  {#if next && !error}<button type="button" disabled={busy} onclick={() => void more()}>{tr('Load more', $language)}</button>{/if}
</div>
<style>
  .empty { padding:1rem; color:var(--ink-muted); }
  .topic-index { display: grid; grid-template-columns: minmax(0, 1fr); gap: .625rem; }
  .topic-index > p { margin: 0; padding: .35rem 1rem; color: var(--ink-muted); }
  button { margin:.75rem 1rem; min-height:2.75rem; padding:.55rem .85rem; color:var(--ink); background:var(--panel); border:1px solid var(--line-strong); font:inherit; cursor:pointer; }
  .topic-index > button { justify-self: start; margin: 0; border-radius: .38rem; }
  button:focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
</style>
