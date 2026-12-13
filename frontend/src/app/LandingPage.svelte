<script lang="ts">
  import { onMount } from 'svelte';
  import { language, tr } from './language';
  import { categoryPresentation } from '../features/locations/categoryPresentation';
  import { locationPreviewMode, locationPreviewZoom } from '../features/locations/locationPreview';
  import { locationTileWindow } from '../map/satelliteTiles';
  import { createPreviewTileCache, type PreviewTileImage } from '../map/previewTileImages';
  import type { FeaturedFacility } from './featuredFacilities';
  import { serializeRoute } from './routeState';
  import MapCoverage from './MapCoverage.svelte';
  import LocationPreview from './LocationPreview.svelte';
  import PreviewMasthead from './PreviewMasthead.svelte';
  import PublicRecord from './PublicRecord.svelte';
  import ScaleStory from './scale-story/ScaleStory.svelte';
  import mapPreview from '../assets/landing/map-pin-coverage.webp';

  // Keep both sections available in the source while we find a better home for them.
  const showRecordShowcase = false;
  const showScaleStory = false;

  let { mapHref = '#/map', featuredFacilities = [] }: {
    mapHref?: string;
    featuredFacilities?: readonly FeaturedFacility[];
  } = $props();
  const databaseHref = $derived.by(() => {
    const query = mapHref.split('?')[1];
    return query ? `#/database?${query}` : '#/database';
  });
  const requestedRelease = $derived(new URLSearchParams(mapHref.split('?')[1] ?? '').get('release_id') ?? undefined);
  const previewTiles = createPreviewTileCache();
  let preparedExamples = $state.raw(new Map<string, readonly PreviewTileImage[]>());
  let exampleIndex = $state(0);
  let heroFigure = $state<HTMLElement>();
  let reducedMotion = $state(true);
  let previewInView = $state(false);
  let pageVisible = $state(true);
  let pointerOver = $state(false);
  let focusWithin = $state(false);
  let paused = $state(false);
  const example = $derived(featuredFacilities[exampleIndex] ?? featuredFacilities[0]);
  const recordExample = $derived(featuredFacilities.find(record => record.category === 'research_and_animal_use') ?? featuredFacilities[0]);
  let showRecordExample = $state(false);
  function nextExample() {
    if (featuredFacilities.length > 1) exampleIndex = (exampleIndex + 1) % featuredFacilities.length;
  }

  const imageryKey = (record: FeaturedFacility) => `${record.releaseId}:${record.id}`;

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
    if (reducedMotion || !previewInView || !pageVisible || pointerOver || focusWithin || paused || featuredFacilities.length < 2) return;
    const timer = window.setInterval(nextExample, 5000);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    if (!previewInView || !pageVisible || featuredFacilities.length < 2) return;
    const upcoming = featuredFacilities[(exampleIndex + 1) % featuredFacilities.length];
    if (!upcoming?.location || locationPreviewMode(upcoming.location.precision) !== 'satellite') return;
    const key = imageryKey(upcoming);
    if (preparedExamples.has(key)) return;
    const { lat, lon, precision } = upcoming.location;
    const imagery = locationTileWindow(lat, lon, locationPreviewZoom(precision, true), 'satellite');
    const controller = new AbortController();
    previewTiles.useScope(upcoming.releaseId);
    void previewTiles.prepare(imagery.tiles, true, controller.signal).then(images => {
      if (!controller.signal.aborted && images.every(Boolean)) {
        preparedExamples = new Map(preparedExamples).set(key, images);
      }
    });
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
        <h1 id="landing-title">{tr('See the system animals live and die in.', $language)}<br />{tr('Follow the evidence.', $language)}</h1>
        <p>{tr('Explore public records on farms, slaughterhouses and laboratories. Understand the system. Use the evidence to investigate and challenge it.', $language)}</p>
        <div class="hero-actions">
          <a class="action" href={mapHref}>{tr('Open the map', $language)} {@render arrow()}</a>
          <a class="data-action" href={serializeRoute({ kind: 'downloads', returnMapHref: mapHref })}>{tr('Download data', $language)} {@render arrow()}</a>
        </div>
        <p class="hero-guide"><a href={serializeRoute({ kind: 'about', section: 'overview', tab: 'how-to-use', returnMapHref: mapHref })}>{tr('New here? Learn how to use the site.', $language)} {@render arrow()}</a></p>
      </div>
      <figure class="hero-example" aria-label={tr('Example facility records', $language)} bind:this={heroFigure}
        onpointerenter={() => pointerOver = true} onpointerleave={() => pointerOver = false}
        onfocusin={() => focusWithin = true}
        onfocusout={event => focusWithin = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)}>
        {#if example}
          {#if example.location}
            {@const location = example.location}
            {@const satellite = locationPreviewMode(location.precision) === 'satellite'}
            <div class="example-imagery">
              <LocationPreview latitude={location.lat} longitude={location.lon} precision={location.precision}
                category={example.category} href={location.mapHref} {satellite} compactPin preparedTiles={preparedExamples.get(imageryKey(example))} />
              {#if satellite}<span class="example-reticle" aria-hidden="true"></span>{/if}
            </div>
          {/if}
          <figcaption class="paper-surface">
            <h2>{example.label}</h2>
            <p>{tr(categoryPresentation(example.category).label, $language)}{example.locality ? ` · ${example.locality}` : ''}</p>
            {#if example.context}
              <p class="example-summary">{example.context.text} <a class="example-citation" href={example.context.href} target="_blank" rel="noreferrer">{example.context.publisher}</a>{#if example.context.corroboration} · <a class="example-citation" href={example.context.corroboration.href} target="_blank" rel="noreferrer">{example.context.corroboration.publisher}</a>{/if}</p>
            {/if}
            <div class="example-actions">
              <a href={example.recordHref}>{tr('View example record', $language)} {@render arrow()}</a>
              {#if featuredFacilities.length > 1}
                <div class="example-controls">
                  {#if !reducedMotion}<button type="button" onclick={() => paused = !paused}>{tr(paused ? 'Resume' : 'Pause', $language)}</button>{/if}
                  <button type="button" onclick={nextExample}>{tr('Next facility', $language)} <span aria-hidden="true">→</span></button>
                </div>
              {/if}
            </div>
          </figcaption>
        {:else}
          <figcaption class="paper-surface">
            <h2>{tr('See what’s behind a pin', $language)}</h2>
            <p>{tr('Open a facility to check its source and location.', $language)}</p>
            <div class="example-actions">
              <a href={mapHref}>{tr('Browse the map', $language)} {@render arrow()}</a>
            </div>
          </figcaption>
        {/if}
      </figure>
    </section>
    {#if showRecordShowcase}
      <section class="record-showcase" aria-labelledby="record-showcase-title" use:revealRecordExample>
        <h2 id="record-showcase-title">{tr('What a record shows', $language)}</h2>
        <div class="record-showcase-grid">
          {#if showRecordExample && recordExample}
            <PublicRecord id={recordExample.id} releaseId={recordExample.releaseId} returnMapHref={mapHref} example />
          {:else}
            <p class="record-placeholder paper-surface" role="status">{tr(recordExample ? 'Loading example record…' : 'Example record unavailable.', $language)}</p>
          {/if}
          <dl class="record-guide">
            <div><dt>{tr('Source', $language)}</dt><dd>{tr('See who published the record and open the original source.', $language)}</dd></div>
            <div><dt>{tr('Location and classification', $language)}</dt><dd>{tr('Check where the site is mapped, how precise the location is, and what activity is recorded.', $language)}</dd></div>
            <div><dt>{tr('APHIS reports', $language)}</dt><dd>{tr('Open inspection and annual reports for U.S. facilities where available.', $language)}</dd></div>
            <div><dt>{tr('Connections', $language)}</dt><dd>{tr('Explore links to other records when the evidence supports them.', $language)}</dd></div>
          </dl>
        </div>
      </section>
    {/if}
    <section class="landing-about" aria-labelledby="landing-about-title">
      <h2 id="landing-about-title">{tr('Why we built this', $language)}</h2>
      <div class="about-copy">
        <p>{tr('Our culture has made the confinement, use and killing of animals ordinary. Most of us encounter the products. Far fewer encounter the places, or the animals whose lives are spent there.', $language)}</p>
        <p>{tr('We believe this accepted suffering is one of the deepest moral failures of our time. Familiarity has made it easier to overlook.', $language)}</p>
      </div>
      <div class="about-actions about-copy">
        <p>{tr('Until Every Cage is Empty brings public records together so people can understand this system, researchers can investigate it, and activists can challenge it with evidence.', $language)}</p>
        <a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">{tr('Source code', $language)} {@render arrow()}</a>
      </div>
      <div class="evidence-principles about-copy">
        <h3>{tr('Public records. Traceable evidence. Clear limits.', $language)}</h3>
        <p>{tr('Check the available sources behind a record, distinguish exact locations from approximate ones, and see where information is missing.', $language)}</p>
      </div>
    </section>
    <div class="preview-frame">
      <a class="preview" href={mapHref} aria-label={tr('Open the map', $language)}>
        <img src={mapPreview} alt={tr('Individual facility pins across North America, Europe, and Oceania, and municipality references in South America.', $language)} width="1446" height="978" loading="lazy" decoding="async" />
        <span class="preview-action">{tr('Open the map', $language)} {@render arrow()}</span>
      </a>
      <p class="collage-note">{tr('The South America panel shows municipality references.', $language)}</p>
      <small class="map-attribution"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <a href="https://protomaps.com/legal" target="_blank" rel="noreferrer">Protomaps</a> · <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noreferrer">Natural Earth</a> · IBGE · MAPA/DIPOA</small>
    </div>
    <section class="discovery" aria-labelledby="discovery-title">
      <h2 id="discovery-title">{tr('What the map covers', $language)}</h2>
      <MapCoverage {mapHref} {requestedRelease} />
    </section>
    <section class="community-evidence" aria-labelledby="community-heading">
      <div>
        <h2 id="community-heading">{tr('Help make the picture clearer.', $language)}</h2>
        <p>{tr('Share documents, corrections and local context. Contributions are reviewed before publication.', $language)}</p>
        <p class="project-ambition">{tr('Our goal is wider coverage, stronger evidence and better tools for research and activism.', $language)}</p>
      </div>
      <div class="data-links">
        <a href="#/contribute/evidence">{tr('Add evidence', $language)} {@render arrow()}</a>
        <a href={serializeRoute({ kind: 'about', section: 'overview', tab: 'contribute', returnMapHref: mapHref })}>{tr('How to contribute', $language)}</a>
      </div>
    </section>
    {#if showScaleStory}
      <section class="scale-section" aria-labelledby="scale-heading">
        <h2 id="scale-heading">{tr('Scale of Animal Use', $language)}</h2>
        <ScaleStory {mapHref} />
      </section>
    {/if}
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
  h1 { margin: 0 0 .75rem; font-size: clamp(2rem, 4vw, 3.1rem); font-weight: 550; line-height: 1.05; letter-spacing: -.045em; overflow-wrap: anywhere; text-wrap: balance; }
  .hero-copy p { max-width: 45ch; margin: 0 0 .85rem; color: var(--landing-muted); }
  .hero-copy .hero-guide { margin: .65rem 0 0; font-size: .8125rem; }
  .hero-guide a { display: inline-flex; align-items: center; gap: .35rem; min-height: 44px; text-decoration: underline; text-underline-offset: .22em; }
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
  .hero-example :global(.location-preview) { height: var(--example-height); margin: 0; }
  .hero-example :global(.satellite-pin) { width: 36px; }
  .example-imagery { position: relative; }
  .example-reticle { position: absolute; pointer-events: none; inset: .5rem; border-block: 1px solid #b7d5d425; }
  .example-reticle::before, .example-reticle::after { content: ''; position: absolute; bottom: 0; width: .65rem; height: .65rem; border-bottom: 1px solid #b7d5d4aa; }
  .example-reticle::before { left: 0; border-left: 1px solid #b7d5d4aa; }
  .example-reticle::after { right: 0; border-right: 1px solid #b7d5d4aa; }
  .hero-example figcaption { padding: .65rem .85rem .2rem; }
  .hero-example h2 { margin: 0 0 .2rem; font-size: 1rem; line-height: 1.25; overflow-wrap: anywhere; }
  .hero-example p { margin: 0; color: var(--ink-secondary); overflow-wrap: anywhere; }
  .hero-example .example-summary { margin-top: .4rem; }
  .example-citation { font-weight: 600; text-decoration: underline; text-underline-offset: .18em; }
  .example-actions, .example-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 0 .65rem; }
  .example-actions { justify-content: space-between; }
  .example-actions button, .example-actions > a { display: inline-flex; align-items: center; gap: .4rem; min-height: 44px; padding: 0; color: var(--ink-secondary); background: none; border: 0; font: 550 .8125rem/1.35 var(--ui-font); text-decoration: underline; text-underline-offset: .22em; }
  .example-actions button { min-width: 44px; cursor: pointer; }

  .record-showcase-grid { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); gap: var(--landing-gap); align-items: start; }
  .record-placeholder { margin: 0; min-height: 9rem; display: grid; place-items: center; padding: 1rem; text-align: center; }
  .record-guide { display: grid; gap: 0; margin: 0; max-width: 32rem; }
  .record-guide > div { padding-block: .6rem; border-top: 1px solid var(--line); }
  .record-guide dt { font-size: .875rem; font-weight: 650; }
  .record-guide dd { margin: .2rem 0 0; color: var(--landing-muted); }

  .landing-about { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .6rem var(--landing-gap); align-items: start; }
  .landing-about h2 { grid-column: 1 / -1; margin: 0; }
  .landing-about p { max-width: 53ch; margin: 0; color: var(--landing-muted); }
  .about-copy { display: grid; gap: .65rem; }
  .evidence-principles { grid-column: 1 / -1; margin-top: .35rem; }
  .evidence-principles h3 { margin: 0; font-size: 1rem; line-height: 1.4; }
  .evidence-principles p { max-width: 80ch; }
  .about-actions a { display: inline-flex; align-items: center; gap: .4rem; min-height: 44px; text-decoration: underline; text-underline-offset: .22em; }

  .preview-frame { max-width: 57rem; margin: var(--landing-section-space) auto 0; }
  .preview { display: block; border: 1px solid var(--line); }
  .preview > img { display: block; width: 100%; height: auto; background: var(--panel); }
  .preview-action { display: flex; justify-content: flex-end; align-items: center; gap: .6rem; padding: .4rem .75rem; min-height: 44px; border-top: 1px solid var(--line); font-weight: 600; }
  .preview:hover .preview-action, .preview:focus-visible .preview-action { text-decoration: underline; text-underline-offset: .22em; }
  .collage-note { margin: .5rem 0 0; color: var(--landing-muted); font-size: .8125rem; }
  .map-attribution { display: block; margin-top: .35rem; color: var(--landing-muted); font-size: .6875rem; line-height: 1.35; }

  .community-evidence { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: .2rem 1rem; }
  .community-evidence h2 { margin-bottom: .35rem; }
  .community-evidence p { max-width: 55ch; margin: 0; color: var(--landing-muted); }
  .community-evidence .project-ambition { margin-top: .55rem; }
  .scale-section :global(.scale-story) { padding: 0; }
  .scale-section :global(.scale-story h3) { font-size: clamp(1rem, 1.85vw, 1.25rem); }
  .scale-section :global(.story-chapter) { margin-top: var(--landing-section-space); }
  .landing-footer { padding-block: .75rem; display: flex; gap: .25rem 1rem; align-items: center; justify-content: space-between; }
  .landing-footer > span { font-size: 1rem; font-weight: 650; }
  .landing-footer > div { display: flex; flex-wrap: wrap; gap: 0 1rem; color: var(--landing-muted); }
  .landing-footer a { display: flex; align-items: center; min-height: 44px; }

  @media (max-width: 700px) {
    .hero, .landing-about, .record-showcase-grid { grid-template-columns: minmax(0, 1fr); }
    .hero-example { --example-height: clamp(7.9rem, 36vw, 12.5rem); }
    .preview-action { justify-content: flex-start; }
    .landing-footer { align-items: flex-start; flex-direction: column; }
  }
</style>
