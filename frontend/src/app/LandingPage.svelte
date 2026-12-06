<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { language, tr } from './language';
  import { CATEGORY_PRESENTATIONS, categoryPresentation } from '../features/locations/categoryPresentation';
  import { classificationSummary, recordCategoryKey } from '../features/locations/classificationSummary';
  import { externalMapLink } from '../features/locations/externalMapLink';
  import { locationPreviewZoom } from '../features/locations/locationPreview';
  import { precisionPresentation } from '../features/locations/precisionPresentation';
  import { sourceDisplayName } from '../features/locations/sourcePresentation';
  import { LocalLocationRepository } from '../api/LocalLocationRepository';
  import type { Location } from '../domain/location';
  import type { TaxonomyPrimaryKey } from '../domain/taxonomy';
  import { mapHrefFromParams, serializeRoute } from './routeState';
  import { landingCategoryHref, loadLandingReleaseSummary, type LandingReleaseSummary } from './landingReleaseSummary';
  import LocationPreview from './LocationPreview.svelte';
  import PreviewMasthead from './PreviewMasthead.svelte';
  import ScaleStory from './scale-story/ScaleStory.svelte';
  import mapPreview from '../assets/landing/map-preview.jpg';

  let { mapHref = '#/map', onfindnearby }: { mapHref?: string; onfindnearby?: (signal: AbortSignal) => Promise<void> } = $props();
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
  let nearbyBusy = $state(false);
  let nearbyError = $state('');
  let nearbyController: AbortController | null = null;
  let summary = $state<LandingReleaseSummary | null>(null);
  let summaryState = $state<'loading' | 'ready' | 'unavailable'>('loading');
  let countriesPending = $state(false);
  let scaleVisited = $state(false);
  let summaryController: AbortController | null = null;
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
    const controller = new AbortController(); summaryController = controller;
    summary = null; summaryState = 'loading'; countriesPending = false;
    void loadLandingReleaseSummary(controller.signal, requestedRelease, globalThis.fetch, value => {
      if (!controller.signal.aborted) { summary = value; summaryState = 'ready'; countriesPending = true; }
    }).then(value => {
      if (!controller.signal.aborted) { summary = value; summaryState = value ? 'ready' : 'unavailable'; countriesPending = false; }
    }).catch(() => { if (!controller.signal.aborted) { summary = null; summaryState = 'unavailable'; countriesPending = false; } });
    return () => controller.abort();
  });
  async function findNearby() {
    if (!onfindnearby || nearbyBusy) return;
    const controller = new AbortController(); nearbyController = controller;
    nearbyBusy = true; nearbyError = '';
    try { await onfindnearby(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) nearbyError = error instanceof Error ? error.message : 'Your location is unavailable.';
    } finally { if (!controller.signal.aborted) nearbyBusy = false; }
  }
  onDestroy(() => { nearbyController?.abort(); summaryController?.abort(); });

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
        {#if onfindnearby}<button class="nearby-action" type="button" disabled={nearbyBusy} aria-busy={nearbyBusy} onclick={findNearby}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" /></svg>
          {tr(nearbyBusy ? 'Finding your location…' : 'Find locations near me', $language)}
        </button>{/if}
        {#if nearbyError}<p class="nearby-error" role="alert">{tr(nearbyError, $language)}</p>{/if}
      </div>
      <figure class="hero-example" aria-label={tr('Example facility records', $language)} bind:this={heroFigure}
        onpointerenter={() => pointerOver = true} onpointerleave={() => pointerOver = false}
        onfocusin={() => focusWithin = true}
        onfocusout={event => focusWithin = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)}>
        {#if example && exampleLinks}
          {@const location = example}
          {@const category = recordCategoryKey(location)}
          {@const precision = location.evidence?.displayPrecision}
          {@const activitySummary = classificationSummary(location, label => tr(label, $language)).summary}
          {#if location.lat !== null && location.lon !== null}
            <div class="example-imagery">
              <LocationPreview latitude={location.lat} longitude={location.lon} precision={precision ?? 'unmapped'} {category} href={exampleLinks.map} satellite />
              <span class="example-reticle" aria-hidden="true"></span>
            </div>
          {/if}
          <figcaption>
            <div class="example-metadata">
              <span>{tr(precisionPresentation(precision), $language)}{examples.length > 1 ? ` · ${String(exampleIndex + 1).padStart(2, '0')} / ${String(examples.length).padStart(2, '0')}` : ''}</span>
              {#if examples.length > 1}
                <div class="example-controls">
                  {#if !reducedMotion}<button type="button" onclick={() => paused = !paused}>{tr(paused ? 'Resume' : 'Pause', $language)}</button>{/if}
                  <button type="button" onclick={nextExample}>{tr('Next facility', $language)} <span aria-hidden="true">→</span></button>
                </div>
              {/if}
            </div>
            <div>
              <h2>{location.name}</h2>
              <p>{tr(categoryPresentation(category).label, $language)}{location.region ? ` · ${location.region}` : ''}</p>
              {#if activitySummary}<p>{activitySummary}</p>{/if}
              {#if location.source}<p>{tr(sourceDisplayName(location.sourceId ?? '', location.source), $language)}</p>{/if}
            </div>
            <a href={exampleLinks.record}>{tr('View example record', $language)} {@render arrow()}</a>
          </figcaption>
        {:else}
          <div class="example-placeholder" role="status">{tr(exampleLoading ? 'Loading example record…' : 'Example record unavailable.', $language)}</div>
          <figcaption>
            <div><h2>{tr('See what’s behind a pin', $language)}</h2><p>{tr('Open a facility to check its source and location.', $language)}</p></div>
            {#if exampleFailed}<button class="example-retry" type="button" onclick={() => exampleRetry += 1}>{tr('Retry example', $language)}</button>{/if}
            <a href={mapHref}>{tr('Browse the map', $language)} {@render arrow()}</a>
          </figcaption>
        {/if}
      </figure>
    </section>
    <section class="discovery" aria-labelledby="discovery-title">
      <div class="discovery-heading">
        <h2 id="discovery-title">{tr('What the map covers', $language)}</h2>
        <div>
          <p>{tr('Coverage varies by place and activity. Some records have no map location.', $language)}</p>
          <div class="data-links">
            <a href={serializeRoute({ kind: 'about', section: 'overview', returnMapHref: mapHref })}>{tr('How to read the map', $language)}</a>
          </div>
        </div>
      </div>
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
    <details class="scale-section" ontoggle={event => { if (event.currentTarget.open) scaleVisited = true; }}>
      <summary>{tr('Scale of animal use', $language)}</summary>
      {#if scaleVisited}<ScaleStory {mapHref} />{/if}
    </details>
  </main>
  <footer class="landing-footer">
    <span>{tr('Until every cage is empty.', $language)}</span>
    <div><a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">{tr('Source code', $language)}</a><a href="https://ko-fi.com/untileverycageisempty" target="_blank" rel="noreferrer">{tr('Support the project', $language)}</a></div>
  </footer>
</div>

<style>
  .landing-page{--landing-bg:#f2f0e8;--landing-ink:#19221a;--landing-muted:#596359;--landing-line:#d0d4c8;position:relative;font:14px/1.5 var(--ui-font);color:var(--landing-ink);background:var(--landing-bg)}
  main{min-height:0;padding:0;outline:none;color-scheme:light}
  a{color:inherit;text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:5px}
  a:focus-visible,button:focus-visible{outline:3px solid #c78e50;outline-offset:5px}
  .skip-link{position:absolute;top:12px;left:16px;z-index:25;padding:12px 16px;background:var(--landing-bg);color:var(--landing-ink);transform:translateY(-160%)}.skip-link:focus{transform:translateY(0)}
  svg{width:17px;height:17px;flex-shrink:0}
  .hero{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:clamp(26px,5vw,82px);align-items:center;padding:clamp(30px,5vw,68px) 48px;border-bottom:1px solid var(--landing-line)}
  .hero-copy{min-width:0}
  h1{font:500 clamp(41px,4.7vw,70px)/1 var(--ui-font);letter-spacing:-.055em;margin:0 0 22px;overflow-wrap:anywhere}
  .hero-copy p{max-width:45ch;font-size:clamp(15px,1.35vw,18px);line-height:1.55;margin:0 0 22px;color:var(--landing-muted)}
  .hero-actions{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center}
  .action,.data-action,.nearby-action{display:inline-flex;gap:9px;align-items:center;min-height:44px;font-weight:600}
  .action{padding:10px 16px;background:var(--landing-ink);color:var(--landing-bg)}.action:hover{background:#313e33;text-decoration:none}
  .data-action{text-decoration:underline;text-underline-offset:4px}
  .nearby-action{padding:0;background:none;border:0;color:var(--landing-muted);font:500 14px/1.4 var(--ui-font);cursor:pointer}.nearby-action:hover{text-decoration:underline;text-underline-offset:4px;color:var(--landing-ink)}.nearby-action:disabled{opacity:.7;cursor:wait}.hero-copy .nearby-error{margin:6px 0 0;font-size:13px}
  .hero-example{--ink:var(--landing-ink);--line:var(--landing-line);--panel:var(--landing-bg);--panel-hover:#fffbed;--example-height:clamp(220px,25vw,370px);min-width:0;margin:0}
  .hero-example :global(.location-preview),.example-placeholder{height:var(--example-height);margin:0}
  .example-imagery{position:relative}
  .example-reticle{position:absolute;pointer-events:none;inset:10px;border-block:1px solid #b7d5d425}
  .example-reticle::before,.example-reticle::after{content:'';position:absolute;bottom:0;width:12px;height:12px;border-bottom:1px solid #b7d5d4aa}
  .example-reticle::before{left:0;border-left:1px solid #b7d5d4aa}.example-reticle::after{right:0;border-right:1px solid #b7d5d4aa}
  .example-retry{width:fit-content;min-height:44px;padding:0;border:0;background:none;color:inherit;font:inherit;text-decoration:underline;cursor:pointer}
  .example-placeholder{display:grid;place-items:center;padding:16px;text-align:center;background:#e4e7de;color:var(--landing-muted)}
  .hero-example figcaption{display:flex;flex-wrap:wrap;gap:4px 18px;justify-content:space-between;align-items:center;padding:14px 0 0}
  .example-metadata{display:flex;align-items:center;justify-content:space-between;flex:1 0 100%;gap:0 10px;flex-wrap:wrap;color:#315c5a;font:11px/1.4 ui-monospace,monospace}
  .example-controls{display:flex;gap:10px;align-items:center}
  .example-controls button{padding:0;color:var(--landing-ink);background:none;border:0;min-height:44px;font:500 12px/1.4 var(--ui-font);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
  .hero-example figcaption>div{min-width:0}
  .hero-example h2{font-size:clamp(17px,2vw,24px);margin:0 0 3px;overflow-wrap:anywhere}
  .hero-example p{margin:0;color:var(--landing-muted);overflow-wrap:anywhere}
  .hero-example figcaption a{display:inline-flex;align-items:center;gap:8px;min-height:44px;text-decoration:underline;text-underline-offset:4px;font-size:13px;font-weight:600}
  .discovery{padding:36px 48px 32px}.discovery-heading{display:grid;grid-template-columns:1fr 1fr;gap:32px;align-items:end;margin-bottom:22px}
  h2{font-size:clamp(34px,4.5vw,52px);font-weight:600;line-height:1.02;letter-spacing:-.035em;margin:0}.discovery-heading p{max-width:38ch;margin:0;font-size:16px;line-height:1.55;color:var(--landing-muted)}
  .discovery-heading a{color:var(--landing-ink);text-decoration:underline;text-underline-offset:4px}
  .data-links{display:flex;flex-wrap:wrap;gap:0 20px;margin-top:4px}
  .data-links a{display:inline-flex;gap:7px;align-items:center;min-height:44px;font-weight:600}
  .community-evidence .data-links a{text-decoration:underline;text-underline-offset:4px}
  .data-links svg{width:14px;height:14px}
  .release-discovery{margin-bottom:18px}.release-totals{display:grid;grid-template-columns:1.2fr 1.2fr 1fr 1fr;margin:0;padding:16px 0;gap:24px}.release-totals>div{display:flex;flex-direction:column-reverse;gap:5px}.release-totals dt{font-size:13px;color:var(--landing-muted)}.release-totals dd{margin:0;font-size:clamp(32px,3.8vw,48px);font-weight:700;line-height:1.05;font-variant-numeric:tabular-nums;letter-spacing:-.035em}.release-totals dd.unavailable{font:400 16px/1.4 var(--ui-font);letter-spacing:0}.activity-links{display:flex;flex-wrap:wrap;gap:0 22px;padding-top:4px}.activity-links a{display:inline-flex;min-width:0;align-items:center;gap:8px;min-height:44px;font-size:13px}.activity-links a>span:nth-child(2){min-width:0;overflow-wrap:anywhere}.activity-links svg{width:13px;height:13px}.category-swatch{width:7px;height:7px;border-radius:50%;flex-shrink:0}.release-state{display:flex;align-items:center;flex-wrap:wrap;gap:10px;min-height:60px;margin:0;color:var(--landing-muted);font-size:13px}.release-state button{min-height:44px;padding:4px 8px;border:0;background:none;color:var(--landing-ink);font:inherit;text-decoration:underline;cursor:pointer}
  .preview-frame{position:relative}.preview{position:relative;display:block;overflow:hidden;height:270px;border:1px solid var(--landing-line);background:#a8d3df}.preview>img{display:block;width:100%;height:112%;margin-top:-4%;object-fit:cover;object-position:center}
  .preview-action{position:absolute;right:18px;bottom:18px;display:flex;align-items:center;gap:28px;padding:12px 16px;min-height:44px;background:var(--landing-bg);color:var(--landing-ink);font-weight:500}.preview:hover .preview-action,.preview:focus-visible .preview-action{text-decoration:underline;text-underline-offset:4px}
  .map-attribution{position:absolute;bottom:1px;left:1px;max-width:calc(100% - 2px);padding:1px 4px;background:#f2f0e8ed;color:#263529;font-size:10px;line-height:1.3}
  .community-evidence{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 28px;padding:22px 48px;border-top:1px solid var(--landing-line)}
  .community-evidence h2{font-size:24px;margin:0 0 6px}
  .community-evidence p{max-width:55ch;margin:0;color:var(--landing-muted)}
  .scale-section{border-top:1px solid var(--landing-line)}
  .scale-section>summary{box-sizing:border-box;cursor:pointer;min-height:56px;padding:16px 48px;font-size:16px;font-weight:600}
  .scale-section>summary:focus-visible{outline:3px solid #c78e50;outline-offset:-4px}
  .landing-footer{color-scheme:light;padding:16px 48px;border-top:1px solid var(--landing-line);display:flex;gap:24px;align-items:center;justify-content:space-between}.landing-footer>span{font-size:23px;font-weight:600}.landing-footer>div{display:flex;gap:24px;font-size:12px;color:var(--landing-muted)}.landing-footer a{display:flex;align-items:center;min-height:44px}
  @media(max-width:700px){
    .hero{grid-template-columns:minmax(0,1fr);gap:16px;padding:26px 20px 20px}
    h1{font-size:clamp(33px,9.7vw,51px);margin-bottom:14px}
    .hero-copy p{font-size:15px;margin-bottom:15px}
    .hero-example{--example-height:clamp(180px,51vw,285px)}
    .hero-example figcaption{padding-top:10px}
    .discovery{padding:28px 20px}.discovery-heading{grid-template-columns:minmax(0,1fr);gap:10px;margin-bottom:16px}h2{font-size:34px}.discovery-heading p{font-size:14px}
    .preview{height:230px}.preview>img{width:185%;max-width:none;height:100%;margin-top:0;margin-left:-40%;object-position:center}.preview-action{right:10px;bottom:20px;font-size:12px;gap:18px}
    .scale-section>summary{padding-inline:20px}
    .community-evidence{padding:20px}
    .landing-footer{color-scheme:light;padding:16px 20px;align-items:flex-start;flex-direction:column;gap:8px}.landing-footer>span{font-size:22px}
    .hero-actions{gap:6px 14px}.hero-actions .action{padding:10px 12px;font-size:13px}.nearby-action{font-size:13px}
    .release-totals{grid-template-columns:1fr 1fr;gap:14px 16px}.release-totals dt{font-size:12px}.release-totals dd{font-size:37px}.activity-links{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}.activity-links a{font-size:12px;gap:6px}.activity-links a svg{margin-left:auto}
  }
</style>
