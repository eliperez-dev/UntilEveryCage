<script lang="ts">
  import { createReviewedContributionsRepository, type PublishedContribution, type PostKind, type ContributionSort } from '../../api/ReviewedContributionsRepository';
  import PublishedContributionCard from './PublishedContribution.svelte';
  import { language, tr } from '../language';
  let { facilityId = '', releaseId = '', country = '', countries = [], types = [], sort = 'newest' }: { facilityId?: string; releaseId?: string; country?: string; countries?: readonly string[]; types?: readonly PostKind[]; sort?: ContributionSort } = $props();
  const repository = createReviewedContributionsRepository();
  let items = $state<PublishedContribution[]>([]), next = $state<string | null>(null), busy = $state(false), error = $state(''), retry = $state(0);
  let generation = 0;
  $effect(() => {
    const facility = facilityId, release = releaseId, selectedCountry = country, selectedCountries = countries, selectedTypes = types, selectedSort = sort; void retry;
    const controller = new AbortController(); const request = ++generation;
    items = []; next = null; busy = true; error = '';
    void repository.list({ facilityId: facility, releaseId: release, country: selectedCountry, countries: selectedCountries, types: selectedTypes, sort: selectedSort, signal: controller.signal })
      .then(page => { if (request === generation && !controller.signal.aborted) { items = page.contributions; next = page.next_cursor; } })
      .catch(() => { if (request === generation && !controller.signal.aborted) error = 'Contributions could not be loaded. Please try again.'; })
      .finally(() => { if (request === generation && !controller.signal.aborted) busy = false; });
    return () => { controller.abort(); ++generation; };
  });
  async function more() {
    if (!next || busy) return;
    const request = generation; busy = true; error = '';
    try {
      const page = await repository.list({ facilityId, releaseId, country, countries, types, sort, before: next });
      if (request === generation) { const seen = new Set(items.map(item => item.contribution_id)); items = [...items, ...page.contributions.filter(item => !seen.has(item.contribution_id))]; next = page.next_cursor; }
    } catch { if (request === generation) error = 'Contributions could not be loaded. Please try again.'; }
    finally { if (request === generation) busy = false; }
  }
</script>
<div class="contribution-feed" aria-busy={busy}>
  {#each items as item (item.contribution_id)}<PublishedContributionCard contribution={item} />{/each}
  {#if busy}<p role="status">{tr('Loading contributions…', $language)}</p>{/if}
  {#if error}<p role="alert">{tr(error, $language)}</p><button type="button" disabled={busy} onclick={() => { if (items.length && next) void more(); else retry += 1; }}>{tr('Retry', $language)}</button>
  {:else if !busy && !items.length}<p class="empty">{tr(facilityId ? 'No approved contributions for this facility yet.' : 'No approved contributions yet.', $language)}</p>{/if}
  {#if next && !error}<button type="button" disabled={busy} onclick={() => void more()}>{tr('Load more', $language)}</button>{/if}
</div>
<style>
  .empty { padding:1rem; color:var(--ink-muted); }
  button { margin:.75rem 1rem; min-height:2.75rem; padding:.55rem .85rem; color:var(--ink); background:var(--panel); border:1px solid var(--line-strong); font:inherit; cursor:pointer; }
  button:focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
</style>
