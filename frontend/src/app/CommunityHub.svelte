<script lang="ts">
  import { tick } from 'svelte';
  import {
    createReviewedContributionsRepository,
    type ContributionSort,
    type PostKind,
    type PublishedContribution,
  } from '../api/ReviewedContributionsRepository';
  import { SECURE_INBOX_LOCAL } from '../features/contributions/secureInboxMode';
  import CommunityFilters from './contributions/CommunityFilters.svelte';
  import ContributionFeed from './contributions/ContributionFeed.svelte';
  import ContributionThread from './contributions/ContributionThread.svelte';
  import { language, tr } from './language';

  let { contributionId = '', returnMapHref = '#/map' }: {
    contributionId?: string;
    returnMapHref?: string;
  } = $props();

  const repository = createReviewedContributionsRepository();
  const postKindLabels: Record<PostKind, string> = {
    facility: 'New facility',
    general: 'General post',
    evidence: 'Evidence',
  };

  let countries = $state<string[]>([]);
  let types = $state<PostKind[]>([]);
  let sort = $state<ContributionSort>('newest');
  let filtersOpen = $state(false);
  let filterButton = $state<HTMLButtonElement>();
  let topicsHeading = $state<HTMLHeadingElement>();
  let backLink = $state<HTMLAnchorElement>();
  let topicCount = $state<number>();
  let detail = $state<{ id: string; contribution: PublishedContribution | null }>();
  let retry = $state(0);
  let onIndex = false;
  let returnTopicId = '';

  const context = $derived('map=' + encodeURIComponent(returnMapHref));
  const currentDetail = $derived(detail?.id === contributionId ? detail : undefined);
  const filterCount = $derived(countries.length + types.length);
  const countryNames = $derived(new Intl.DisplayNames([$language], { type: 'region' }));
  const numberFormat = $derived(new Intl.NumberFormat($language));
  const countrySummary = $derived(countries.length
    ? countries.map(code => countryNames.of(code) ?? code).join(', ')
    : tr('All countries', $language));
  const typeSummary = $derived(types.length
    ? types.map(kind => tr(postKindLabels[kind], $language)).join(', ')
    : tr('All types', $language));

  async function closeFilters() {
    filtersOpen = false;
    await tick();
    filterButton?.focus();
  }

  function clearFilters() {
    countries = [];
    types = [];
    filterButton?.focus();
  }

  function updateTopicCount(count: number, exact: boolean) {
    topicCount = exact ? count : undefined;
    if (!returnTopicId) return;

    const id = returnTopicId;
    returnTopicId = '';
    void tick().then(() => {
      if (!contributionId && document.activeElement === document.body) {
        (document.getElementById('topic-' + id) ?? topicsHeading)?.focus();
      }
    });
  }

  $effect(() => {
    void countries;
    void types;
    void sort;
    void contributionId;
    topicCount = undefined;
  });

  $effect(() => {
    const id = contributionId;
    void retry;
    detail = undefined;
    if (!id) {
      onIndex = true;
      return;
    }
    if (onIndex) {
      onIndex = false;
      returnTopicId = id;
      void tick().then(() => {
        if (contributionId === id) backLink?.focus();
      });
    }

    const controller = new AbortController();
    void repository.detail(id, controller.signal)
      .then(async value => {
        const contribution = value.kind === 'reply' && value.parent_contribution_id
          ? await repository.detail(value.parent_contribution_id, controller.signal)
          : value;
        if (!controller.signal.aborted) detail = { id, contribution };
      })
      .catch(() => {
        if (!controller.signal.aborted) detail = { id, contribution: null };
      });
    return () => controller.abort();
  });
</script>

{#snippet sortControl(placement: string)}
  <label class={'sort ' + placement}>
    <span>{tr('Sort by', $language)}</span>
    <select bind:value={sort}>
      <option value="newest">{tr('Newest to oldest', $language)}</option>
      <option value="oldest">{tr('Oldest to newest', $language)}</option>
    </select>
  </label>
{/snippet}

<svelte:head>
  <title>{currentDetail?.contribution?.title ?? tr('Community', $language)} · Until Every Cage</title>
</svelte:head>

<section class="community-page community-hub" class:thread-page={!!contributionId} aria-label={tr('Community', $language)}>
  {#if contributionId}
    <div class="reader-bar">
      <a class="back" href={'#/community?' + context} bind:this={backLink}>
        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M16 10H4.5M9 5.5 4.5 10 9 14.5" />
        </svg>
        {tr('Community', $language)}
      </a>
    </div>
    {#if !currentDetail}
      <p role="status">{tr('Loading contribution…', $language)}</p>
    {:else if currentDetail.contribution}
      <ContributionThread contribution={currentDetail.contribution} {returnMapHref} />
    {:else}
      <p role="alert">{tr('This contribution is unavailable.', $language)}</p>
      <button class="control" type="button" onclick={() => retry += 1}>{tr('Retry', $language)}</button>
    {/if}
  {:else}
    <header class="community-intro">
      <div>
        <h1>{tr('Community', $language)}</h1>
        <p>{tr('Facilities, evidence and conversations from the community.', $language)}</p>
      </div>
      <div class="community-actions">
        {#if !SECURE_INBOX_LOCAL}
          <a class="primary-action" href={'#/contribute?type=general&' + context}>
            <span aria-hidden="true">+</span> {tr('Start a discussion', $language)}
          </a>
        {/if}
        <div class="community-utilities">
          <a class="contribute-action" class:primary-action={SECURE_INBOX_LOCAL} href={'#/contribute?' + context}>
            {#if SECURE_INBOX_LOCAL}<span aria-hidden="true">+</span>{/if}
            {tr('Contribute', $language)}
          </a>
          <a class="track-action" href={'#/contribution-status?' + context} aria-label={tr('Track a submission', $language)}>
            <span class="track-full">{tr('Track a submission', $language)}</span>
            <span class="track-short">{tr('Track', $language)}</span>
          </a>
        </div>
      </div>
    </header>

    <section class="topic-board" aria-label={tr('Community discussions', $language)}>
      <div class="toolbar">
        <div class="board-title">
          <h2 bind:this={topicsHeading} tabindex="-1">{tr('Topics', $language)}</h2>
          {#if topicCount !== undefined}
            <p class="topic-count" role="status">
              <span class="sr-only">{tr('Results:', $language)}</span> {numberFormat.format(topicCount)}
            </p>
          {/if}
        </div>
        <button
          class="control filter-trigger"
          type="button"
          bind:this={filterButton}
          aria-expanded={filtersOpen}
          aria-controls="community-filters"
          onclick={() => filtersOpen = !filtersOpen}
        >
          <span class="filter-full">{tr('Filters', $language)}{#if filterCount} ({numberFormat.format(filterCount)}){/if}</span>
          <span class="filter-short">{tr('Filter & sort', $language)}{#if filterCount} ({numberFormat.format(filterCount)}){/if}</span>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m5 8 5 5 5-5" />
          </svg>
        </button>
        <span class="filter-summary desktop-summary">{typeSummary} · {countrySummary}</span>
        {@render sortControl('desktop-sort')}
        {#if filterCount}
          <span class="filter-summary mobile-summary">
            {#if types.length}{typeSummary}{/if}{#if types.length && countries.length} · {/if}{#if countries.length}{countrySummary}{/if}
          </span>
        {/if}
      </div>

      {#if filtersOpen}
        <CommunityFilters bind:countries bind:types onclose={() => void closeFilters()}>
          {#snippet mobileSort()}{@render sortControl('mobile-sort')}{/snippet}
        </CommunityFilters>
      {/if}

      <ContributionFeed {countries} {types} {sort} {returnMapHref} topicIndex oncount={updateTopicCount}>
        {#snippet empty()}
          {#if filterCount}
            <p class="empty-summary">{tr('Results:', $language)} {numberFormat.format(0)}</p>
            <button class="control" type="button" onclick={clearFilters}>{tr('Clear filters', $language)}</button>
          {:else}
            {tr('No approved contributions yet.', $language)}
          {/if}
        {/snippet}
      </ContributionFeed>
    </section>
  {/if}
</section>

<style>
  .community-hub {
    width: min(calc(100% - 2.75rem), 63.25rem);
    margin: 0 auto;
    padding: clamp(1.55rem, 3.7vw, 2.65rem) 0 2.5rem;
    color: var(--ink);
    font: .875rem/1.5 var(--ui-font);
  }
  .thread-page {
    width: min(calc(100% - 2.75rem), 72.5rem);
    padding-top: .85rem;
  }
  .reader-bar { padding-bottom: .6rem; }
  .back {
    display: inline-flex;
    align-items:center;
    gap: .45rem;
    min-height: 2.75rem;
    color: var(--ink);
    font-weight: 620;
    text-decoration: none;
  }
  .back:hover { text-decoration: underline; text-underline-offset: .2em; }
  .community-intro {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: .8rem 1rem;
    flex-wrap: wrap;
    padding-bottom: 1.2rem;
  }
  h1 {
    margin: 0;
    font-size: clamp(2.1rem, 4vw, 2.75rem);
    font-weight: 690;
    line-height: 1.1;
    letter-spacing: -.042em;
    overflow-wrap: anywhere;
  }
  .community-intro p {
    max-width: 64ch;
    margin: .45rem 0 0;
    color: var(--ink-muted);
    font-size: .93rem;
    line-height: 1.45;
  }
  .community-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
  .community-utilities { display: contents; }
  .community-actions a, .control, select {
    min-height: 2.75rem;
    max-width: 100%;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: var(--panel);
    color: var(--ink);
    font: inherit;
  }
  .community-actions a, .control {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: .45rem;
    padding: .5rem .75rem;
    font-weight: 650;
    text-align: center;
    text-decoration: none;
  }
  .contribute-action:hover, .control:hover { background: var(--panel-hover); }
  .community-actions .primary-action { background: var(--ink); color: var(--page); border-color: var(--ink); }
  .primary-action:hover { opacity: .9; }
  .community-actions .track-action {
    background: var(--page);
    font-weight: 620;
  }
  .community-actions .track-action:hover { background: var(--panel-hover); }
  .topic-board {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: .625rem;
  }
  .toolbar, .topic-board :global(.community-filters) {
    border: 1px solid var(--line);
    border-radius: .625rem;
  }
  .toolbar {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    align-items: center;
    gap: .5rem .75rem;
    padding: .5rem .75rem;
    background: var(--panel-hover);
    font-size: .875rem;
    line-height: 1.4;
  }
  .board-title { display: flex; align-items: center; flex-wrap: wrap; gap: .2rem .45rem; min-width: 0; }
  h2 { margin: 0; font-size: inherit; font-weight: 660; overflow-wrap: anywhere; }
  .topic-count, .filter-summary, .sort { color: var(--ink-secondary); font-size: inherit; }
  .topic-count { margin: 0; color: var(--ink-muted); font-variant-numeric: tabular-nums; }
  .filter-trigger { justify-self: start; cursor: pointer; }
  .filter-trigger svg { flex: none; }
  .filter-trigger[aria-expanded="true"] svg { transform: rotate(180deg); }
  .filter-summary { min-width: 0; overflow-wrap: anywhere; }
  .desktop-summary { padding-inline-start: .75rem; border-inline-start: 1px solid var(--line-strong); }
  .sort { display: flex; align-items: center; gap: .48rem; min-width: 0; }
  .sort select { min-width: 0; padding: .45rem .55rem; }
  .mobile-sort, .mobile-summary, .track-short, .filter-short { display: none; }
  .empty-summary { margin: 0 0 .45rem; }
  :is(a, button, select, h2):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  @media (max-width: 43rem) {
    .community-hub { width: calc(100% - 1.75rem); }
    .community-intro { align-items: start; flex-direction: column; gap: .65rem; padding-bottom: .55rem; }
    .community-intro p { font-size: .87rem; }
    .community-actions, .community-utilities { min-width: 0; max-width: 100%; gap: .375rem; }
    .community-utilities { display: flex; flex-wrap: wrap; }
    .community-actions a { min-width: 2.75rem; padding-inline: .6rem; overflow-wrap: anywhere; }
    .track-full, .filter-full, .desktop-summary, .desktop-sort { display: none; }
    .track-short, .filter-short { display: inline; }
    .topic-board { gap: .45rem; }
    .toolbar {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: .15rem .6rem;
      padding: 0 .15rem;
      border: 0;
      background: transparent;
    }
    .board-title { flex: 1 1 4.5rem; }
    .filter-trigger { margin-inline-start: auto; padding-inline: .6rem; }
    .mobile-summary {
      display: block;
      flex: 0 0 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mobile-sort { display: grid; gap: .24rem; margin-top: .35rem; }
    .mobile-sort select { width: 100%; font-size: 1rem; }
  }
  @media (max-width: 24rem) {
    .community-actions .primary-action > span { display: none; }
  }
</style>
