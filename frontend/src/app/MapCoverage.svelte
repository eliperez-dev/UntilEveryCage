<script lang="ts">
  import { language, tr } from './language';
  import { CATEGORY_PRESENTATIONS } from '../features/locations/categoryPresentation';
  import type { TaxonomyPrimaryKey } from '../domain/taxonomy';
  import { landingCategoryHref, loadLandingReleaseSummary, type LandingReleaseSummary } from './landingReleaseSummary';

  let { mapHref, requestedRelease, compact = false, onrelease }: {
    mapHref: string;
    requestedRelease?: string | undefined;
    compact?: boolean;
    onrelease?(releaseId: string | null | undefined): void;
  } = $props();

  let summary = $state<LandingReleaseSummary | null>(null);
  let status = $state<'loading' | 'ready' | 'unavailable'>('loading');
  let countriesPending = $state(false);
  let retry = $state(0);
  const totals = [
    { key: 'records', label: 'Records in this release' },
    { key: 'mapped', label: 'Facilities mapped' },
    { key: 'sources', label: 'Public sources' },
    { key: 'countries', label: 'Countries mapped' },
  ] as const;
  const categories: readonly { key: TaxonomyPrimaryKey; label: string }[] = [
    { key: 'slaughter', label: 'Slaughter' }, { key: 'animal_keeping_and_production', label: 'Animal keeping' },
    { key: 'processing_and_preparation', label: 'Processing' }, { key: 'research_and_animal_use', label: 'Research' },
    { key: 'other_regulated_premises', label: 'Other premises' }, { key: 'unclassified', label: 'Unclassified' },
  ];

  $effect(() => {
    void retry;
    const controller = new AbortController();
    summary = null;
    status = 'loading';
    countriesPending = false;
    void loadLandingReleaseSummary(controller.signal, requestedRelease, globalThis.fetch, value => {
      if (controller.signal.aborted) return;
      summary = value;
      status = 'ready';
      countriesPending = true;
    }).then(value => {
      if (controller.signal.aborted) return;
      summary = value;
      status = value ? 'ready' : 'unavailable';
      countriesPending = false;
    }).catch(() => {
      if (controller.signal.aborted) return;
      summary = null;
      status = 'unavailable';
      countriesPending = false;
    });
    return () => controller.abort();
  });
  $effect(() => { onrelease?.(status === 'loading' ? undefined : summary?.releaseId ?? null); });
</script>

<div class="release-discovery" class:compact>
  <dl class="release-totals" aria-busy={status === 'loading' || countriesPending}>
    {#each totals as { key, label }}
      {@const value = summary?.[key]}
      {@const loading = status === 'loading' || (key === 'countries' && countriesPending)}
      <div>
        <dt>{tr(label, $language)}</dt>
        <dd class:placeholder={loading || value == null}>{loading ? tr('Loading…', $language) : value?.toLocaleString($language) ?? tr('Unavailable', $language)}</dd>
      </div>
    {/each}
  </dl>
  {#if !compact}<nav class="activity-links" aria-label={tr('Explore by activity', $language)}>
    {#each categories as { key, label }}
      <a href={landingCategoryHref(mapHref, summary?.releaseId ?? requestedRelease, key)}>
        <span class="category-swatch" style:background={CATEGORY_PRESENTATIONS[key].color}></span>
        <span>{tr(label, $language)}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg>
      </a>
    {/each}
  </nav>{/if}
  {#if status === 'unavailable'}
    <div class="release-state"><span>{tr('Release totals are unavailable.', $language)}</span><button type="button" onclick={() => retry += 1}>{tr('Try again', $language)}</button></div>
  {/if}
</div>

<style>
  .release-totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .85rem 1rem; margin: 0 0 .9rem; }
  .release-totals > div { display: flex; flex-direction: column-reverse; justify-content: start; gap: .2rem; }
  .release-totals dt { font-size: .75rem; color: var(--ink-muted); }
  .release-totals dd { margin: 0; min-height: 1.15em; font-size: clamp(1.25rem, 2.25vw, 1.7rem); font-weight: 650; line-height: 1.15; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
  .release-totals dd.placeholder { color: var(--ink-muted); font-size: .875rem; min-height: clamp(1.44rem, 2.59vw, 1.96rem); font-weight: 500; letter-spacing: 0; }
  .activity-links { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 1rem; }
  .activity-links a { display: flex; align-items: center; gap: .4rem; min-width: 0; min-height: 44px; border-top: 1px solid var(--line); color: inherit; font-size: .9375rem; font-weight: 600; text-decoration: underline; text-underline-offset: .22em; }
  .activity-links a > span:nth-child(2) { min-width: 0; overflow-wrap: anywhere; }
  .activity-links svg { width: .875rem; height: .875rem; flex-shrink: 0; margin-inline-start: auto; }
  .activity-links a:hover { background: var(--panel-hover); }
  .category-swatch { width: .5rem; height: .5rem; border-radius: 50%; flex: none; }
  .release-state { display: flex; align-items: center; flex-wrap: wrap; gap: .55rem; min-height: 44px; color: var(--ink-muted); }
  .release-state button { min-height: 44px; padding: .25rem .4rem; border: 0; background: none; color: var(--ink); font: inherit; text-decoration: underline; cursor: pointer; }
  .compact .release-totals { gap: .55rem .75rem; margin-bottom: .6rem; }
  .compact .release-totals dd { font-size: 1.1rem; }
  .compact .release-totals dd.placeholder { font-size: .75rem; min-height: 1.27rem; }
  @media (max-width: 700px) {
    .release-totals, .activity-links { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .activity-links a { font-size: .875rem; }
  }
</style>
