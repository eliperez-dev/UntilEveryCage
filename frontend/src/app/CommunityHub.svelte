<script lang="ts">
  import { tick } from 'svelte';
  import { createReviewedContributionsRepository, type PublishedContribution, type PostKind, type ContributionSort } from '../api/ReviewedContributionsRepository';
  import ContributionFeed from './contributions/ContributionFeed.svelte';
  import ContributionThread from './contributions/ContributionThread.svelte';
  import CommunityFilters from './contributions/CommunityFilters.svelte';
  import { language, tr } from './language';
  let { contributionId = '', returnMapHref = '#/map' }: { contributionId?: string; returnMapHref?: string } = $props();
  let countries = $state<string[]>([]), types = $state<PostKind[]>([]), sort = $state<ContributionSort>('newest');
  let filtersOpen = $state(false), filterButton = $state<HTMLButtonElement>();
  let contribution = $state<PublishedContribution | null>(null), busy = $state(false), error = $state(''), retry = $state(0);
  async function closeFilters() { filtersOpen = false; await tick(); filterButton?.focus(); }
  const repository = createReviewedContributionsRepository();
  const context = $derived(`map=${encodeURIComponent(returnMapHref)}`);
  $effect(() => {
    const id = contributionId; void retry; contribution = null; error = '';
    if (!id) return;
    const controller = new AbortController(); busy = true;
    void repository.detail(id, controller.signal).then(async value => { const root = value.kind === 'reply' && value.parent_contribution_id ? await repository.detail(value.parent_contribution_id, controller.signal) : value; if (!controller.signal.aborted) contribution = root; })
      .catch(() => { if (!controller.signal.aborted) error = 'This contribution is unavailable.'; })
      .finally(() => { if (!controller.signal.aborted) busy = false; });
    return () => controller.abort();
  });
</script>
<svelte:head><title>{contribution?.title ?? tr('Community', $language)} · Until Every Cage</title></svelte:head>
<section class="community-hub" aria-label={tr('Community', $language)}>
  {#if contributionId}
    <a class="back" href={`#/community?${context}`}>← {tr('Community', $language)}</a>
    {#if busy}<p role="status">{tr('Loading contribution…', $language)}</p>{:else if contribution}<ContributionThread {contribution} {returnMapHref} />{/if}
    {#if error}<p role="alert">{tr(error, $language)}</p><button type="button" onclick={() => retry += 1}>{tr('Retry', $language)}</button>{/if}
  {:else}
    <header><div><h1>{tr('Community', $language)}</h1><p>{tr('Facilities, evidence and conversations from the community.', $language)}</p></div><div class="community-actions"><a class="contribute-action" href={`#/contribute?${context}`}>{tr('Contribute', $language)} <span aria-hidden="true">→</span></a><a class="track-action" href={`#/contribution-status?${context}`}>{tr('Track a submission', $language)}</a></div></header>
    <div class="toolbar"><div class="filter-options"><button bind:this={filterButton} type="button" aria-expanded={filtersOpen} aria-controls="community-filters" onclick={() => filtersOpen = !filtersOpen}>{tr('Filters', $language)}{#if countries.length || types.length} <span>({countries.length + types.length})</span>{/if}</button><span class="filter-summary">{types.length ? types.map(type => tr(type === 'facility' ? 'New facility' : type === 'general' ? 'General post' : 'Evidence', $language)).join(', ') : tr('All types', $language)} · {countries.length ? countries.map(code => new Intl.DisplayNames([$language], {type:'region'}).of(code) ?? code).join(', ') : tr('All countries', $language)}</span></div><label>{tr('Sort by', $language)}<select bind:value={sort}><option value="newest">{tr('Newest to oldest', $language)}</option><option value="oldest">{tr('Oldest to newest', $language)}</option></select></label></div>
    {#if filtersOpen}<CommunityFilters bind:countries bind:types onclose={() => void closeFilters()} />{/if}
    <section class="topic-board" aria-label={tr('Community discussions', $language)}><div class="topic-columns" aria-hidden="true"><span>{tr('Topics', $language)}</span><span>{tr('Replies', $language)}</span><span>{tr('Posted', $language)}</span></div><ContributionFeed {countries} {types} {sort} /></section>
  {/if}
</section>
<style>
  .community-hub { width:min(calc(100% - 3rem),68rem); margin:0 auto; padding:1.5rem 0 2.5rem; color:var(--ink); font:.875rem/1.5 var(--ui-font); }
  .topic-board { border:1px solid var(--line-strong); background:var(--panel); }
  .topic-columns { display:grid; grid-template-columns:minmax(0,1fr) 4rem 7rem; gap:1rem; padding:.65rem 1.25rem; font-size:.6875rem; color:var(--ink-muted); background:var(--page-raised,var(--page)); border-bottom:1px solid var(--line); }
  .topic-columns>span:nth-child(2) { text-align:center; }.topic-columns>span:last-child { text-align:right; }
  .filter-options { display:flex; align-items:center; flex-wrap:wrap; gap:.75rem; min-width:0; }
  header { display:flex; align-items:flex-start; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
  h1 { margin:0; font-size:clamp(1.6rem,4vw,2rem); font-weight:600; line-height:1.25; }
  header p { color:var(--ink-muted); margin:.5rem 0 0; }
  .community-actions { display:flex; flex-wrap:wrap; gap:.5rem; }
  .track-action { display:inline-flex; align-items:center; justify-content:center; min-height:2.75rem; padding:.6rem .9rem; background:#141414; color:#fff; border:1px solid var(--line-strong); font-size:.85rem; text-decoration:none; }
  a { color:var(--ink); text-underline-offset:.2em; } .back { display:inline-flex; min-height:2.75rem; align-items:center; }
  .contribute-action { display:inline-flex; align-items:center; justify-content:center; gap:.75rem; padding:.6rem .9rem; min-height:2.75rem; border:1px solid var(--ink); background:var(--ink); color:var(--page); text-decoration:none; font-size:.85rem; }
  .toolbar { display:flex; align-items:end; justify-content:space-between; flex-wrap:wrap; gap:1rem; margin:.65rem 0 1rem; } label { display:grid; gap:.35rem; font-size:.8rem; } .filter-summary { color:var(--ink-muted); font-size:.8rem; overflow-wrap:anywhere; }
  select,button { min-height:2.75rem; max-width:100%; padding:.5rem .7rem; border:1px solid var(--line-strong); background:var(--panel); color:var(--ink); font:inherit; } select { width:15rem; } button { cursor:pointer; }
  :is(a,select,button):focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
  @media(max-width:48rem) { .topic-columns { grid-template-columns:1fr; }.topic-columns>span:not(:first-child) { display:none; } }
  @media(max-width:38rem) { .community-hub { width:calc(100% - 2rem); } select { font-size:1rem; } }
</style>
