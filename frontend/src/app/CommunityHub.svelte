<script lang="ts">
  import { createReviewedContributionsRepository, type PublishedContribution } from '../api/ReviewedContributionsRepository';
  import ContributionFeed from './contributions/ContributionFeed.svelte';
  import PublishedContributionCard from './contributions/PublishedContribution.svelte';
  import { countryOptions } from './countryOptions';
  import { language, tr } from './language';
  let { contributionId = '', returnMapHref = '#/map' }: { contributionId?: string; returnMapHref?: string } = $props();
  let country = $state(''), contribution = $state<PublishedContribution | null>(null), busy = $state(false), error = $state(''), retry = $state(0);
  const repository = createReviewedContributionsRepository();
  const context = $derived(`map=${encodeURIComponent(returnMapHref)}`);
  $effect(() => {
    const id = contributionId; void retry; contribution = null; error = '';
    if (!id) return;
    const controller = new AbortController(); busy = true;
    void repository.detail(id, controller.signal).then(value => { if (!controller.signal.aborted) contribution = value; })
      .catch(() => { if (!controller.signal.aborted) error = 'This contribution is unavailable.'; })
      .finally(() => { if (!controller.signal.aborted) busy = false; });
    return () => controller.abort();
  });
</script>
<svelte:head><title>{contribution?.title ?? tr('Community Contributions', $language)} · Until Every Cage</title></svelte:head>
<section class="community-hub" aria-label={tr('Community Contributions', $language)}>
  {#if contributionId}
    <a class="back" href={`#/community?${context}`}>← {tr('Community Contributions', $language)}</a>
    {#if busy}<p role="status">{tr('Loading contribution…', $language)}</p>{:else if contribution}<PublishedContributionCard {contribution} full />{/if}
    {#if error}<p role="alert">{tr(error, $language)}</p><button type="button" onclick={() => retry += 1}>{tr('Retry', $language)}</button>{/if}
  {:else}
    <header><div><h1>{tr('Community Contributions', $language)}</h1><p>{tr('Evidence and findings reviewed by project moderators.', $language)}</p></div><a class="contribute-action" href={`#/contribute?${context}`}>{tr('Contribute', $language)} <span aria-hidden="true">→</span></a></header>
    <nav aria-label={tr('Community tools', $language)}><a href={`#/contribution-status?${context}`}>{tr('Track a submission', $language)}</a><a href={`#/about?section=contributions&${context}`}>{tr('How contributions work', $language)}</a></nav>
    <div class="filters"><label>{tr('Country', $language)}<select bind:value={country}><option value="">{tr('All countries', $language)}</option>{#each countryOptions as option}<option value={option.code}>{new Intl.DisplayNames($language, { type:'region' }).of(option.code) ?? option.name}</option>{/each}</select></label><span>{tr('Newest published first', $language)}</span></div>
    <ContributionFeed {country} />
  {/if}
</section>
<style>
  .community-hub { width:min(calc(100% - 3rem),48rem); margin:0 auto; padding:1.5rem 0 2.5rem; color:var(--ink); font:.9375rem/1.5 var(--ui-font); }
  header { display:flex; align-items:flex-start; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
  h1 { margin:0; font-size:clamp(1.6rem,4vw,2rem); font-weight:600; line-height:1.25; }
  header p { color:var(--ink-muted); margin:.5rem 0 0; }
  a { color:var(--ink); text-underline-offset:.2em; } .back { display:inline-flex; min-height:2.75rem; align-items:center; }
  .contribute-action { display:inline-flex; align-items:center; justify-content:center; gap:.75rem; padding:.6rem .9rem; min-height:2.75rem; border:1px solid var(--ink); background:var(--ink); color:var(--page); text-decoration:none; font-size:.85rem; }
  nav { display:flex; flex-wrap:wrap; gap:.25rem 1.25rem; margin:.75rem 0; } nav a { display:inline-flex; align-items:center; min-height:2.75rem; font-size:.8rem; }
  .filters { display:flex; align-items:end; justify-content:space-between; flex-wrap:wrap; gap:1rem; margin:1rem 0; } label { display:grid; gap:.35rem; font-size:.8rem; } .filters span { color:var(--ink-muted); font-size:.8rem; }
  select,button { min-height:2.75rem; max-width:100%; padding:.5rem .7rem; border:1px solid var(--line-strong); background:var(--panel); color:var(--ink); font:inherit; } select { width:15rem; } button { cursor:pointer; }
  :is(a,select,button):focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
  @media(max-width:38rem) { .community-hub { width:calc(100% - 2rem); } select { font-size:1rem; } }
</style>
