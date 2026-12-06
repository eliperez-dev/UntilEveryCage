<script lang="ts">
  import { onMount } from 'svelte';
  import { language, tr } from './language';
  import { CATEGORY_PRESENTATIONS, categoryPresentation } from '../features/locations/categoryPresentation';
  import { classificationSummary, recordCategoryKey } from '../features/locations/classificationSummary';
  import { recordActivityLabel } from '../features/locations/classificationExplanation';
  import { externalMapLink } from '../features/locations/externalMapLink';
  import { locationPreviewZoom } from '../features/locations/locationPreview';
  import { isAphisRelevant } from '../api/AphisReportsRepository';
  import { LocalLocationRepository } from '../api/LocalLocationRepository';
  import type { Location } from '../domain/location';
  import type { TaxonomyPrimaryKey } from '../domain/taxonomy';
  import { mapHrefFromParams, serializeRoute } from './routeState';
  import { landingCategoryHref, loadLandingReleaseSummary, type LandingReleaseSummary } from './landingReleaseSummary';
  import LocationPreview from './LocationPreview.svelte';
  import PreviewMasthead from './PreviewMasthead.svelte';
  import PublicRecord from './PublicRecord.svelte';
  import ScaleStory from './scale-story/ScaleStory.svelte';
  import mapPreview from '../assets/landing/map-preview.jpg';

  let { mapHref = '#/map' }: { mapHref?: string } = $props();
  const databaseHref = $derived.by(() => {
    const query = mapHref.split('?')[1];
    return query ? `#/database?${query}` : '#/database';
  });
  const requestedRelease = $derived(new URLSearchParams(mapHref.split('?')[1] ?? '').get('release_id') ?? undefined);
  const locations = new LocalLocationRepository();
  let examples = $state<Location[]>([]);
  let exampleRelease = $state('');
  let exampleIndex = $state(0);
  let exampleLoading = $state(true);
  let exampleFailed = $state(false);
  let exampleRetry = $state(0);
  let heroFigure = $state<HTMLElement>();
  let reducedMotion = $state(true);
  let previewInView = $state(false);
  let pageVisible = $state(true);
  let pointerOver = $state(false);
  let focusWithin = $state(false);
  let paused = $state(false);
  const example = $derived(examples[exampleIndex]);
  const recordExample = $derived(examples.find(record => isAphisRelevant(record.sourceId, record.sourceFacts)) ?? examples[1] ?? examples[0]);
  let showRecordExample = $state(false);
  const exampleLinks = $derived.by(() => {
    const location = example;
    if (!location || location.lat === null || location.lon === null) return null;
    const releaseId = exampleRelease;
    const precision = location.evidence?.displayPrecision ?? 'unmapped';
    const params = new URLSearchParams({
      lat: String(location.lat),
      lon: String(location.lon),
      z: String(locationPreviewZoom(precision)),
    });
    const map = mapHrefFromParams(params, releaseId, location.id);
    return { map, record: serializeRoute({ kind: 'record', facilityId: location.id, profile: 'official', releaseId, returnMapHref: map }) };
  });
  let summary = $state<LandingReleaseSummary | null>(null);
  let summaryState = $state<'loading' | 'ready' | 'unavailable'>('loading');
  let countriesPending = $state(false);
  let summaryRetry = $state(0);
  const categoryLinks: readonly { key: TaxonomyPrimaryKey; label: string }[] = [
    { key: 'slaughter', label: 'Slaughter' }, { key: 'animal_keeping_and_production', label: 'Animal keeping' },
    { key: 'processing_and_preparation', label: 'Processing' }, { key: 'research_and_animal_use', label: 'Research' },
    { key: 'other_regulated_premises', label: 'Other premises' }, { key: 'unclassified', label: 'Unclassified' },
  ];
  function selectExamples(records: readonly Location[]) {
    const eligible = records.filter(record => record.nameProvided && externalMapLink({
      latitude: record.lat,
      longitude: record.lon,
      precision: record.evidence?.displayPrecision,
      coordinatePrecision: record.evidence?.geometryProvenance?.source_precision,
      sourceLocationRole: record.evidence?.sourceLocationRole,
    }));
    // Shuffle one small page, then favor different countries when the page offers them.
    for (let i = eligible.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [eligible[i], eligible[j]] = [eligible[j]!, eligible[i]!];
    }
    const countries = new Set<string>();
    const diverse = eligible.filter(record => {
      const country = record.countryCode ?? '';
      if (countries.has(country)) return false;
      countries.add(country);
      return true;
    });
    return [...diverse, ...eligible.filter(record => !diverse.includes(record))].slice(0, 6);
  }

  function nextExample() {
    if (examples.length > 1) exampleIndex = (exampleIndex + 1) % examples.length;
  }

  function revealRecordExample(node: HTMLElement) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      showRecordExample = true;
      observer.disconnect();
    }, { rootMargin: '120px' });
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }

  onMount(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPreference = () => reducedMotion = preference.matches;
    const syncVisibility = () => pageVisible = !document.hidden;
    syncPreference();
    syncVisibility();
    preference.addEventListener('change', syncPreference);
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      preference.removeEventListener('change', syncPreference);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  });

  $effect(() => {
    const figure = heroFigure;
    if (!figure) return;
    const observer = new IntersectionObserver(([entry]) => {
      previewInView = entry?.isIntersecting ?? false;
    });
    observer.observe(figure);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (reducedMotion || !previewInView || !pageVisible || pointerOver || focusWithin || paused || examples.length < 2) return;
    const timer = window.setInterval(nextExample, 5000);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    void exampleRetry;
    const release = requestedRelease;
    examples = [];
    exampleIndex = 0;
    const controller = new AbortController();
    exampleLoading = true;
    exampleFailed = false;
    void locations.list('official', { display_precision: 'source_reported', limit: 32 }, controller.signal, release).then(result => {
      if (!controller.signal.aborted) {
        exampleRelease = result.releaseId;
        examples = selectExamples(result.locations);
      }
    }).catch(() => {
      if (!controller.signal.aborted) exampleFailed = true;
    }).finally(() => {
      if (!controller.signal.aborted) exampleLoading = false;
    });
    return () => controller.abort();
  });
  $effect(() => {
    void summaryRetry;
    const controller = new AbortController();
    summary = null; summaryState = 'loading'; countriesPending = false;
    void loadLandingReleaseSummary(controller.signal, requestedRelease, globalThis.fetch, value => {
      if (!controller.signal.aborted) { summary = value; summaryState = 'ready'; countriesPending = true; }
    }).then(value => {
      if (!controller.signal.aborted) { summary = value; summaryState = value ? 'ready' : 'unavailable'; countriesPending = false; }
    }).catch(() => { if (!controller.signal.aborted) { summary = null; summaryState = 'unavailable'; countriesPending = false; } });
    return () => controller.abort();
  });

</script>

{#snippet arrow()}
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg>
{/snippet}

<div class="landing-page">
  <a class="skip-link" href="#landing-content" onclick={event => { event.preventDefault(); document.getElementById('landing-content')?.focus(); }}>{tr('Skip to content', $language)}</a>
  <PreviewMasthead current="landing" {mapHref} {databaseHref} />
  <main id="landing-content" tabindex="-1">
    <section class="hero" aria-labelledby="landing-title">
      <div class="hero-copy">
        <h1 id="landing-title">{tr('Find facilities.', $language)}<br />{tr('Check the evidence.', $language)}</h1>
        <p>{tr('Search public records on slaughterhouses, farms, and animal research facilities. Check the original sources and download the records for your own research.', $language)}</p>
        <div class="hero-actions">
          <a class="action" href={mapHref}>{tr('Open the map', $language)} {@render arrow()}</a>
          <a class="data-action" href={serializeRoute({ kind: 'api', returnMapHref: mapHref })}>{tr('Download data', $language)} {@render arrow()}</a>
        </div>
      </div>
      <figure class="hero-example" aria-label={tr('Example facility records', $language)} bind:this={heroFigure}
        onpointerenter={() => pointerOver = true} onpointerleave={() => pointerOver = false}
        onfocusin={() => focusWithin = true}
        onfocusout={event => focusWithin = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)}>
        {#if example && exampleLinks}
          {@const location = example}
          {@const category = recordCategoryKey(location)}
          {@const precision = location.evidence?.displayPrecision}
          {@const activity = recordActivityLabel(location)}
          {@const activitySummary = classificationSummary(location, label => tr(label, $language)).summary}
          {#if location.lat !== null && location.lon !== null}
            <div class="example-imagery">
              <LocationPreview latitude={location.lat} longitude={location.lon} precision={precision ?? 'unmapped'} {category} href={exampleLinks.map} satellite />
              <span class="example-reticle" aria-hidden="true"></span>
            </div>
          {/if}
          <figcaption class="paper-surface">
            <h2>{location.name}</h2>
            <p>{tr(activity ?? categoryPresentation(category).label, $language)}{location.region ? ` · ${location.region}` : ''}</p>
            {#if activitySummary && (!activity || activitySummary !== tr('Recorded activities', $language) + ': ' + tr(activity, $language) + '.')}<p class="example-summary">{activitySummary}</p>{/if}
            <div class="example-actions">
              <a href={exampleLinks.record}>{tr('View example record', $language)} {@render arrow()}</a>
              {#if examples.length > 1}
                <div class="example-controls">
                  {#if !reducedMotion}<button type="button" onclick={() => paused = !paused}>{tr(paused ? 'Resume' : 'Pause', $language)}</button>{/if}
                  <button type="button" onclick={nextExample}>{tr('Next facility', $language)} <span aria-hidden="true">→</span></button>
                </div>
              {/if}
            </div>
          </figcaption>
        {:else}
          <div class="example-placeholder" role="status">{tr(exampleLoading ? 'Loading example record…' : 'Example record unavailable.', $language)}</div>
          <figcaption class="paper-surface">
            <h2>{tr('See what’s behind a pin', $language)}</h2>
            <p>{tr('Open a facility to check its source and location.', $language)}</p>
            <div class="example-actions">
              <a href={mapHref}>{tr('Browse the map', $language)} {@render arrow()}</a>
              {#if exampleFailed}<button type="button" onclick={() => exampleRetry += 1}>{tr('Retry example', $language)}</button>{/if}
            </div>
          </figcaption>
        {/if}
      </figure>
    </section>
    <section class="record-showcase" aria-labelledby="record-showcase-title" use:revealRecordExample>
      <h2 id="record-showcase-title">{tr('What a record shows', $language)}</h2>
      <div class="record-showcase-grid">
        {#if showRecordExample && recordExample}
          <PublicRecord id={recordExample.id} releaseId={exampleRelease} returnMapHref={mapHref} example />
        {:else}
          <p class="record-placeholder paper-surface" role="status">{tr(exampleLoading || recordExample ? 'Loading example record…' : 'Example record unavailable.', $language)}</p>
        {/if}
        <dl class="record-guide">
          <div><dt>{tr('Source', $language)}</dt><dd>{tr('See who published the record and open the original source.', $language)}</dd></div>
          <div><dt>{tr('Location and classification', $language)}</dt><dd>{tr('Check where the site is mapped, how precise the location is, and what activity is recorded.', $language)}</dd></div>
          <div><dt>{tr('APHIS reports', $language)}</dt><dd>{tr('Open inspection and annual reports for U.S. facilities where available.', $language)}</dd></div>
          <div><dt>{tr('Connections', $language)}</dt><dd>{tr('Explore links to other records when the evidence supports them.', $language)}</dd></div>
        </dl>
      </div>
    </section>
    <section class="discovery" aria-labelledby="discovery-title">
      <h2 id="discovery-title">{tr('What the map covers', $language)}</h2>
      <div class="release-discovery">
        {#if summaryState === 'ready' && summary}
          <dl class="release-totals">
            <div><dt>{tr('Records in this release', $language)}</dt><dd>{summary.records.toLocaleString($language)}</dd></div>
            <div><dt>{tr('Records with map locations', $language)}</dt><dd>{summary.mapped.toLocaleString($language)}</dd></div>
            <div><dt>{tr('Public sources', $language)}</dt><dd>{summary.sources.toLocaleString($language)}</dd></div>
            <div class="mapped-countries"><dt>{tr('Countries mapped', $language)}</dt><dd aria-busy={countriesPending} class:unavailable={summary.countries === null}>{countriesPending ? tr('Loading…', $language) : summary.countries === null ? tr('Unavailable', $language) : summary.countries.toLocaleString($language)}</dd></div>
          </dl>
          <nav class="activity-links" aria-label={tr('Explore by activity', $language)}>
            {#each categoryLinks as category}<a href={landingCategoryHref(mapHref, summary.releaseId, category.key)}><span class="category-swatch" style:background={CATEGORY_PRESENTATIONS[category.key].color}></span><span>{tr(category.label, $language)}</span>{@render arrow()}</a>{/each}
          </nav>
        {:else if summaryState === 'loading'}
          <p class="release-state" role="status">{tr('Loading release totals…', $language)}</p>
        {:else}
          <div class="release-state"><span>{tr('Release totals are unavailable.', $language)}</span><button type="button" onclick={() => summaryRetry += 1}>{tr('Try again', $language)}</button></div>
        {/if}
      </div>
      <div class="preview-frame">
        <a class="preview" href={mapHref} aria-label={tr('Open the map', $language)}>
          <img src={mapPreview} alt={tr('Preview of the Until Every Cage map, showing clusters across Europe and North America', $language)} width="1280" height="720" loading="lazy" />
          <span class="preview-action">{tr('Open the map', $language)} {@render arrow()}</span>
        </a>
        <small class="map-attribution"><a href="https://www.esri.com/" target="_blank" rel="noreferrer">Transportation © Esri</a> | <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></small>
      </div>
    </section>
    <section class="community-evidence" aria-labelledby="community-heading">
      <div>
        <h2 id="community-heading">{tr('Community evidence', $language)}</h2>
        <p>{tr('Share sources and context about a facility. Reviewed posts can be published with your permission and linked to the record.', $language)}</p>
      </div>
      <div class="data-links">
        <a href="#/contribute/evidence">{tr('Add evidence', $language)} {@render arrow()}</a>
        <a href={serializeRoute({ kind: 'about', section: 'contributions', returnMapHref: mapHref })}>{tr('How public evidence works', $language)}</a>
      </div>
    </section>
    <section class="scale-section" aria-labelledby="scale-heading">
      <h2 id="scale-heading">{tr('Scale of Animal Use', $language)}</h2>
      <ScaleStory {mapHref} />
    </section>
  </main>
  <footer class="landing-footer">
    <span>{tr('Until every cage is empty.', $language)}</span>
    <div><a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">{tr('Source code', $language)}</a><a href="https://ko-fi.com/untileverycageisempty" target="_blank" rel="noreferrer">{tr('Support the project', $language)}</a></div>
  </footer>
</div>

<style>
  .landing-page {
    --landing-gutter: clamp(1rem, 3.5vw, 2rem);
    --landing-section-space: clamp(1.25rem, 3vw, 2rem);
    --landing-gap: clamp(1rem, 3.4vw, 2.75rem);
    --landing-muted: var(--ink-muted);
    --landing-paper: #f2f0e8;
    --landing-paper-ink: #19221a;
    position: relative;
    background: var(--page);
    color: var(--ink);
    font: .875rem/1.5 var(--ui-font);
  }
  main, .landing-footer { width: min(calc(100% - 2 * var(--landing-gutter)), 74rem); margin-inline: auto; }
  main { min-height: 0; padding: 0; outline: none; }
  main > section { padding-block: var(--landing-section-space); border-bottom: 1px solid var(--line); }
  h2 { margin: 0 0 .85rem; font-size: clamp(1.25rem, 2.25vw, 1.65rem); font-weight: 650; line-height: 1.2; letter-spacing: -.025em; }
  a { color: inherit; text-decoration: none; }
  a:hover { text-decoration: underline; text-underline-offset: .22em; }
  a:focus-visible, button:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  svg { width: .875rem; height: .875rem; flex-shrink: 0; }
  .skip-link { position: absolute; top: .75rem; left: var(--landing-gutter); z-index: 25; padding: .65rem .85rem; background: var(--page); transform: translateY(-160%); }
  .skip-link:focus { transform: translateY(0); }

  .hero { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, min(42%, 31rem)); align-items: start; gap: var(--landing-gap); }
  .hero-copy { min-width: 0; }
  h1 { margin: 0 0 .75rem; font-size: clamp(2rem, 4vw, 3.1rem); font-weight: 550; line-height: 1.05; letter-spacing: -.045em; overflow-wrap: anywhere; }
  .hero-copy p { max-width: 45ch; margin: 0 0 .85rem; color: var(--landing-muted); }
  .hero-actions, .data-links { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem 1rem; }
  .action, .data-action, .data-links a { display: inline-flex; align-items: center; gap: .5rem; min-height: 44px; font-weight: 600; }
  .action { padding: .5rem .75rem; background: var(--landing-paper); color: var(--landing-paper-ink); }
  .action:hover { background: #fffbed; text-decoration: none; }
  .data-action, .data-links a { text-decoration: underline; text-underline-offset: .22em; }
  .hero-example {
    --ink: var(--landing-paper-ink);
    --line: #d0d4c8;
    --panel: var(--landing-paper);
    --panel-hover: #fffbed;
    --example-height: clamp(9.625rem, 17.5vw, 16.25rem);
    min-width: 0;
    margin: 0;
  }
  .hero-example :global(.location-preview), .example-placeholder { height: var(--example-height); margin: 0; }
  .hero-example :global(.satellite-pin) { width: 36px; }
  .example-imagery { position: relative; }
  .example-reticle { position: absolute; pointer-events: none; inset: .5rem; border-block: 1px solid #b7d5d425; }
  .example-reticle::before, .example-reticle::after { content: ''; position: absolute; bottom: 0; width: .65rem; height: .65rem; border-bottom: 1px solid #b7d5d4aa; }
  .example-reticle::before { left: 0; border-left: 1px solid #b7d5d4aa; }
  .example-reticle::after { right: 0; border-right: 1px solid #b7d5d4aa; }
  .example-placeholder { display: grid; place-items: center; padding: .75rem; text-align: center; background: #202421; color: var(--landing-muted); }
  .hero-example figcaption { padding: .65rem .85rem .2rem; }
  .hero-example h2 { margin: 0 0 .2rem; font-size: 1rem; line-height: 1.25; overflow-wrap: anywhere; }
  .hero-example p { margin: 0; color: var(--ink-secondary); overflow-wrap: anywhere; }
  .hero-example .example-summary { margin-top: .2rem; }
  .example-actions, .example-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 0 .65rem; }
  .example-actions { justify-content: space-between; }
  .example-actions button, .hero-example figcaption a { display: inline-flex; align-items: center; gap: .4rem; min-height: 44px; padding: 0; color: var(--ink-secondary); background: none; border: 0; font: 550 .8125rem/1.35 var(--ui-font); text-decoration: underline; text-underline-offset: .22em; }
  .example-actions button { min-width: 44px; cursor: pointer; }

  .record-showcase-grid { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); gap: var(--landing-gap); align-items: start; }
  .record-placeholder { margin: 0; min-height: 9rem; display: grid; place-items: center; padding: 1rem; text-align: center; }
  .record-guide { display: grid; gap: 0; margin: 0; max-width: 32rem; }
  .record-guide > div { padding-block: .6rem; border-top: 1px solid var(--line); }
  .record-guide dt { font-size: .875rem; font-weight: 650; }
  .record-guide dd { margin: .2rem 0 0; color: var(--landing-muted); }

  .release-discovery { margin-bottom: 1rem; }
  .release-totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .85rem 1rem; margin: 0 0 .9rem; }
  .release-totals > div { display: flex; flex-direction: column-reverse; gap: .2rem; }
  .release-totals dt { font-size: .75rem; color: var(--landing-muted); }
  .release-totals dd { margin: 0; font-size: clamp(1.25rem, 2.25vw, 1.7rem); font-weight: 650; line-height: 1.15; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
  .release-totals dd.unavailable { font-size: .875rem; font-weight: 500; letter-spacing: 0; }
  .activity-links { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 1rem; }
  .activity-links a { display: flex; align-items: center; gap: .4rem; min-width: 0; min-height: 44px; border-top: 1px solid var(--line); font-size: .9375rem; font-weight: 600; text-decoration: underline; text-underline-offset: .22em; }
  .activity-links a > span:nth-child(2) { min-width: 0; overflow-wrap: anywhere; }
  .activity-links svg { margin-inline-start: auto; }
  .activity-links a:hover { background: var(--panel-hover); }
  .category-swatch { width: .5rem; height: .5rem; border-radius: 50%; flex: none; }
  .release-state { display: flex; align-items: center; flex-wrap: wrap; gap: .55rem; min-height: 44px; margin: 0; color: var(--landing-muted); }
  .release-state button { min-height: 44px; padding: .25rem .4rem; border: 0; background: none; color: var(--ink); font: inherit; text-decoration: underline; cursor: pointer; }
  .preview-frame { position: relative; }
  .preview { position: relative; display: block; overflow: hidden; height: clamp(10rem, 20vw, 14rem); border: 1px solid var(--line); background: #a8d3df; }
  .preview > img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 50% 45%; }
  .preview-action { position: absolute; right: .65rem; bottom: .75rem; display: flex; align-items: center; gap: .6rem; padding: .45rem .65rem; min-height: 44px; background: var(--landing-paper); color: var(--landing-paper-ink); font-weight: 600; }
  .preview:hover .preview-action, .preview:focus-visible .preview-action { text-decoration: underline; text-underline-offset: .22em; }
  .map-attribution { position: absolute; bottom: 1px; left: 1px; max-width: calc(100% - 2px); padding: 1px 4px; background: #f2f0e8ed; color: #263529; font-size: .625rem; line-height: 1.3; }

  .community-evidence { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: .2rem 1rem; }
  .community-evidence h2 { margin-bottom: .35rem; }
  .community-evidence p { max-width: 55ch; margin: 0; color: var(--landing-muted); }
  .scale-section :global(.scale-story) { padding: 0; }
  .scale-section :global(.scale-story h3) { font-size: clamp(1rem, 1.85vw, 1.25rem); }
  .scale-section :global(.story-chapter) { margin-top: var(--landing-section-space); }
  .landing-footer { padding-block: .75rem; display: flex; gap: .25rem 1rem; align-items: center; justify-content: space-between; }
  .landing-footer > span { font-size: 1rem; font-weight: 650; }
  .landing-footer > div { display: flex; flex-wrap: wrap; gap: 0 1rem; color: var(--landing-muted); }
  .landing-footer a { display: flex; align-items: center; min-height: 44px; }

  @media (max-width: 700px) {
    .hero, .record-showcase-grid { grid-template-columns: minmax(0, 1fr); }
    .hero-example { --example-height: clamp(7.9rem, 36vw, 12.5rem); }
    .release-totals, .activity-links { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .activity-links a { font-size: .875rem; }
    .preview-action { bottom: 1.05rem; }
    .landing-footer { align-items: flex-start; flex-direction: column; }
  }
</style>
