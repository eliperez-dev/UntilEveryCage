<script lang="ts">
  import { tick } from 'svelte';
  import { language, tr } from './language';
  import { PublicReleaseRepository, type PublicReleaseSummary } from '../api/PublicReleaseRepository';
  import { FacetsRepository, type Facet } from '../api/FacetsRepository';
  import { publicReleaseLabel } from '../features/locations/releasePresentation';
  import { sourceDisplayName } from '../features/locations/sourcePresentation';
  import { explorerOptions, guardExplorerRequest, type ExplorerRequest } from './publicApiExplorer';
  import { serializeRoute } from './routeState';
  import { recordPublicAction } from './publicAnalytics';
  import swaggerTheme from './swaggerTheme.css?raw';

  type DataSection = 'downloads' | 'api';
  type Dataset = 'official' | 'community';
  type ExportResult = 'available' | 'empty' | 'error';
  type SwaggerFactory = ((options: Record<string, unknown>) => { unmount?(): void }) & { presets: { apis: unknown } };
  type SwaggerWindow = Window & { SwaggerUIBundle?: SwaggerFactory };

  let {
    section = 'downloads',
    returnMapHref = null,
    selectedReleaseId: selectedFromRoute = null,
    focusTerms = false,
  }: {
    section?: DataSection;
    returnMapHref?: string | null;
    selectedReleaseId?: string | null;
    focusTerms?: boolean;
  } = $props();

  const repository = new PublicReleaseRepository();
  const facetsRepository = new FacetsRepository();
  const base = import.meta.env.BASE_URL;
  const reference = base + 'reference/';
  const examplePath = '/api/v2/locations?limit=5';
  const exampleCommand = 'curl "' + new URL(examplePath, window.location.origin).href + '"';
  const tabHref = (kind: DataSection) => serializeRoute({ kind, ...(returnMapHref ? { returnMapHref } : {}) });

  let downloadsOpened = $state(false);
  let profile = $state<Dataset>('official');
  let communityReleaseAvailable = $state(false);
  let releaseOptions = $state<PublicReleaseSummary[]>([]);
  let selectedReleaseId = $state<string | null>(null);
  let releaseLoading = $state(true);
  let releaseError = $state('');
  let retryRelease = $state(0);
  let countries = $state<readonly Facet[]>([]);
  let sources = $state<readonly Facet[]>([]);
  let country = $state('');
  let source = $state('');
  let filterLoading = $state(false);
  let filterError = $state(false);
  let retryFilters = $state(0);
  let exportCheck = $state<{ href: string; result: ExportResult } | null>(null);
  let retryExportCheck = $state(0);
  let reuseHeading: HTMLHeadingElement | undefined = $state();
  const countryLabels = $derived(new Intl.DisplayNames([$language], { type: 'region' }));
  const countryOptions = $derived(countries
    .filter(facet => /^[A-Z]{2}$/.test(facet.value))
    .map(facet => ({ value: facet.value, label: countryLabels.of(facet.value) ?? facet.value }))
    .sort((left, right) => left.label.localeCompare(right.label, $language)));
  const sourceOptions = $derived(sources
    .map(facet => ({ value: facet.value, label: sourceDisplayName(facet.value, facet.label) }))
    .sort((left, right) => left.label.localeCompare(right.label, $language)));
  const selectedRelease = $derived(releaseOptions.find(release => release.releaseId === selectedReleaseId));
  const csvHref = $derived(!releaseLoading && !releaseError && selectedRelease
    ? '/api/v2/locations.csv?' + new URLSearchParams({
      profile, release_id: selectedRelease.releaseId,
      ...(country && countries.some(item => item.value === country) ? { country_code: country } : {}),
      ...(source && sources.some(item => item.value === source) ? { source_id: source } : {}),
    })
    : null);
  const exportCheckHref = $derived(country && source ? csvHref : null);
  const exportStatus = $derived(!exportCheckHref ? 'available'
    : exportCheck?.href === exportCheckHref ? exportCheck.result : 'loading');

  $effect(() => {
    const href = exportCheckHref;
    const releaseId = selectedRelease?.releaseId;
    const requestedProfile = profile;
    void retryExportCheck;
    exportCheck = null;
    if (!href || !releaseId) return;

    const controller = new AbortController();
    void (async () => {
      let result: ExportResult = 'error';
      try {
        const response = await fetch(`${href}&availability=true`, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
        const hasRows = response.headers.get('x-uec-export-has-rows');
        if (response.ok && response.headers.get('x-uec-release-id') === releaseId &&
            response.headers.get('x-uec-export-profile') === requestedProfile &&
            (hasRows === 'true' || hasRows === 'false')) {
          result = hasRows === 'true' ? 'available' : 'empty';
        }
      } catch { /* The download stays disabled until the check succeeds. */ }
      if (!controller.signal.aborted) exportCheck = { href, result };
    })();
    return () => controller.abort();
  });

  $effect(() => {
    const heading = reuseHeading;
    if (!focusTerms || section !== 'downloads' || !heading) return;
    let current = true;
    void tick().then(() => {
      if (current) heading.focus();
    });
    return () => { current = false; };
  });

  function releaseLabel(release: PublicReleaseSummary) {
    const label = publicReleaseLabel(release.releaseId) ?? 'Public release';
    return /^\d{4}-\d{2}-\d{2}$/.test(label) || label === 'Public release'
      ? new Intl.DateTimeFormat($language, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(label === 'Public release' ? release.createdAt : label))
      : tr(label, $language);
  }

  $effect(() => {
    if (section === 'downloads') downloadsOpened = true;
  });

  $effect(() => {
    if (!downloadsOpened) return;
    const controller = new AbortController();
    void repository.list('community', controller.signal).then(releases => {
      if (!controller.signal.aborted) communityReleaseAvailable = releases.length > 0;
    }).catch(() => { /* Project downloads remain available independently. */ });
    return () => controller.abort();
  });

  $effect(() => {
    if (!downloadsOpened) return;
    void retryRelease;
    const requestedProfile = profile;
    const requestedId = requestedProfile === 'official' ? selectedFromRoute : null;
    const controller = new AbortController();
    releaseLoading = true;
    releaseError = '';
    releaseOptions = [];
    selectedReleaseId = null;
    void (async () => {
      const options = await repository.list(requestedProfile, controller.signal);
      const selected = requestedId ? options.find(release => release.releaseId === requestedId) : options[0];
      if (controller.signal.aborted) return;
      releaseOptions = options;
      selectedReleaseId = selected?.releaseId ?? null;
      if (requestedId && !selected) releaseError = 'The selected release is unavailable for this dataset.';
    })().catch(() => {
      if (!controller.signal.aborted) releaseError = 'Release availability could not be checked. Try again.';
    }).finally(() => {
      if (!controller.signal.aborted) releaseLoading = false;
    });
    return () => controller.abort();
  });

  $effect(() => {
    const releaseId = selectedRelease?.releaseId;
    const requestedProfile = profile;
    void retryFilters;
    country = '';
    source = '';
    countries = [];
    sources = [];
    filterError = false;
    filterLoading = Boolean(releaseId);
    if (!releaseId) return;
    const controller = new AbortController();
    void facetsRepository.get(requestedProfile, {}, { releaseId }, controller.signal).then(facets => {
      if (controller.signal.aborted) return;
      countries = facets.dimensions.country_code ?? [];
      sources = facets.dimensions.source_id ?? [];
    }).catch(() => {
      if (!controller.signal.aborted) filterError = true;
    }).finally(() => {
      if (!controller.signal.aborted) filterLoading = false;
    });
    return () => controller.abort();
  });

  let copyStatus = $state<'idle' | 'copied' | 'error'>('idle');

  async function copyRequest() {
    try {
      await navigator.clipboard.writeText(exampleCommand);
      copyStatus = 'copied';
    } catch {
      copyStatus = 'error';
    }
  }

  let host: HTMLDivElement | undefined = $state();
  let referenceLoading = $state(false);
  let referenceError = $state(false);
  let retryReference = $state(0);
  let communitySelected = $state(false);
  let communityRequested = $state(false);
  let swaggerScript: Promise<void> | undefined;

  function loadSwaggerScript(): Promise<void> {
    if ((window as SwaggerWindow).SwaggerUIBundle) return Promise.resolve();
    swaggerScript ??= new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = reference + 'swagger-ui-bundle.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        swaggerScript = undefined;
        reject(new Error('API explorer script unavailable'));
      };
      document.head.append(script);
    });
    return swaggerScript;
  }

  $effect(() => {
    if (section !== 'api' || !host) return;
    void retryReference;
    let disposed = false;
    let instance: ReturnType<SwaggerFactory> | undefined;
    referenceLoading = true;
    referenceError = false;
    communitySelected = false;
    communityRequested = false;

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = reference + 'swagger-ui.css';
    const theme = document.createElement('style');
    theme.textContent = swaggerTheme;
    const container = document.createElement('div');
    container.setAttribute('aria-label', 'Public API explorer');

    const styled = new Promise<void>((resolve, reject) => {
      stylesheet.onload = () => resolve();
      stylesheet.onerror = () => reject(new Error('API explorer stylesheet unavailable'));
    });
    shadow.append(stylesheet, theme, container);
    const watchProfile = () => {
      communitySelected = [...shadow.querySelectorAll('tr')].some(row =>
        row.querySelector('.parameters-col_name')?.textContent?.includes('profile') &&
        row.querySelector('select')?.value === 'community',
      );
    };
    shadow.addEventListener('change', watchProfile);
    shadow.addEventListener('input', watchProfile);

    void (async () => {
      try {
        await Promise.all([loadSwaggerScript(), styled]);
        if (disposed) return;
        const factory = (window as SwaggerWindow).SwaggerUIBundle;
        if (!factory) throw new Error('API explorer unavailable');
        instance = factory({
          ...explorerOptions,
          domNode: container,
          url: reference + 'public-openapi.json',
          presets: [factory.presets.apis],
          layout: 'BaseLayout',
          requestInterceptor: (request: ExplorerRequest) => {
            const guarded = guardExplorerRequest(request, window.location.origin, base);
            if (new URL(guarded.url).searchParams.get('profile') === 'community') communityRequested = true;
            return guarded;
          },
        });
        // Swagger can render its own loading or error state once its styles are ready.
        referenceLoading = false;
      } catch {
        if (!disposed) { referenceLoading = false; referenceError = true; }
      }
    })();

    return () => {
      disposed = true;
      shadow.removeEventListener('change', watchProfile);
      shadow.removeEventListener('input', watchProfile);
      instance?.unmount?.();
      shadow.replaceChildren();
    };
  });
</script>

<svelte:head><title>{tr('Data', $language)} · Until Every Cage</title></svelte:head>

<section class="api-page" aria-labelledby="api-title">
  <h1 id="api-title">{tr('Data', $language)}</h1>
  <nav class="data-tabs" aria-label={tr('Data', $language)}>
    <a href={tabHref('downloads')} aria-current={section === 'downloads' ? 'page' : undefined}>{tr('Downloads', $language)}</a>
    <a href={tabHref('api')} aria-current={section === 'api' ? 'page' : undefined}>{tr('API', $language)}</a>
  </nav>

  {#if section === 'downloads'}
    <div class="data-content">
      <section class="download-panel" aria-label={tr('Downloads', $language)}>
        <div class="release-details">
          <div class="dataset-slot">
            {#if communityReleaseAvailable}
              <label class="dataset-picker">
                <span class="visually-hidden">{tr('Dataset', $language)}</span>
              <select bind:value={profile}>
                  <option value="official">{tr('Project dataset', $language)}</option>
                  <option value="community">{tr('Community submissions', $language)}</option>
                </select>
              </label>
            {:else}
            <h2>{tr('Project dataset', $language)}</h2>
            {/if}
          </div>

          <div class="release-slot">
            <label class="release-picker">
              <span class="visually-hidden">{tr('Public release', $language)}</span>
              <select
                value={selectedReleaseId ?? ''}
                disabled={releaseLoading || !releaseOptions.length}
                onchange={event => { selectedReleaseId = event.currentTarget.value; releaseError = ''; }}
              >
                {#if !selectedReleaseId}
                  <option value="" disabled>{tr(releaseLoading ? 'Checking the current release…' : 'Public release', $language)}</option>
                {/if}
                {#each releaseOptions as release (release.releaseId)}
                  <option value={release.releaseId}>{releaseLabel(release)}</option>
                {/each}
              </select>
            </label>
          </div>
          <div aria-live="polite">
            {#if releaseLoading}
              <p class="visually-hidden" role="status">{tr('Checking the current release…', $language)}</p>
            {:else if releaseError}
              <p role="alert">{tr(releaseError, $language)}</p>
              <button type="button" class="text-button" onclick={() => retryRelease += 1}>{tr('Retry', $language)}</button>
            {:else if !selectedRelease}
              <p role="status">{tr('No public release is available for this dataset yet.', $language)}</p>
            {/if}
          </div>

          <div class="export-filters" aria-busy={filterLoading}>
            <label>
              {tr('Country', $language)}
              <select bind:value={country} disabled={filterLoading || !countryOptions.length}>
                <option value="">{tr('All countries', $language)}</option>
                {#each countryOptions as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            </label>
            <label>
              {tr('Source', $language)}
              <select bind:value={source} disabled={filterLoading || !sourceOptions.length}>
                <option value="">{tr('All sources', $language)}</option>
                {#each sourceOptions as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            </label>
          </div>
          {#if filterError}
            <button class="text-button" type="button" onclick={() => retryFilters += 1}>{tr('Retry', $language)}</button>
          {/if}
          {#if profile === 'community'}
            <p class="community-warning"><strong>{tr('Unreviewed community claims are not verified by Until Every Cage.', $language)}</strong> {tr('This opt-in profile is separate from project totals. Privacy screening does not mean factual review or project approval.', $language)}</p>
          {/if}
        </div>

        <div class="download-controls">
          {#if csvHref && exportStatus === 'available'}
            <a class="action primary-action download-action" href={csvHref} onclick={() => recordPublicAction('Data download clicked')}>{tr('Download CSV', $language)}</a>
          {:else}
            <button class="action primary-action download-action" type="button" disabled>{tr('Download CSV', $language)}</button>
          {/if}
          <div class="export-status" role="status">
            {#if exportStatus === 'loading'}{tr('Checking for matching records…', $language)}
            {:else if exportStatus === 'empty'}{tr('No records match these filters in this release.', $language)}
            {:else if exportStatus === 'error'}{tr('Could not check for matching records.', $language)}{/if}
          </div>
          {#if exportStatus === 'error'}
            <button class="text-button" type="button" onclick={() => retryExportCheck += 1}>{tr('Retry', $language)}</button>
          {/if}
        </div>
      </section>

      <section class="reuse" aria-labelledby="data-reuse-title">
        <h2 id="data-reuse-title" bind:this={reuseHeading} tabindex="-1">{tr('Reuse and citation', $language)}</h2>
        <div class="release-id">
          {#if csvHref && selectedRelease}
            {tr('API release ID:', $language)} <code>{selectedRelease.releaseId}</code>
          {/if}
        </div>
        <p>{tr('Credit Until Every Cage and the original sources; retain source links, release IDs, dates, and uncertainty labels. Check source rights before redistributing material.', $language)}</p>
        <p>{tr('The code is licensed under AGPLv3 or later. The project compilation is licensed under CC BY-NC-SA 4.0 where the project holds those rights. Individual sources and map providers may have separate terms.', $language)}</p>
      </section>
    </div>
  {:else}
    <div class="data-content">
      <p>{tr('Use the API to read public records from a script.', $language)}</p>
      <section class="example" aria-labelledby="example-title">
        <h2 id="example-title">{tr('Example request', $language)}</h2>
        <pre><code>{exampleCommand}</code></pre>
        <div class="actions">
          <button type="button" class="action" onclick={copyRequest}>{tr('Copy request', $language)}</button>
          <a href={examplePath} target="_blank" rel="noopener">{tr('Open example response', $language)}</a>
          <span class="copy-status" class:copied={copyStatus === 'copied'} role="status">
            {#if copyStatus === 'copied'}{tr('Copied', $language)}
            {:else if copyStatus === 'error'}{tr('Could not copy the request.', $language)}{/if}
          </span>
        </div>
        <p>{tr('Use meta.next_cursor as cursor to fetch the next page.', $language)}</p>
      </section>

      <div class="actions reference-actions">
        <a href={reference + 'public-openapi.json'} download>{tr('OpenAPI specification', $language)}</a>
      </div>

      <div class="reference" aria-busy={referenceLoading}>
        {#if referenceLoading}<p role="status">{tr('Loading the API explorer…', $language)}</p>{/if}
        {#if referenceError}
          <p role="alert">{tr('The API explorer could not be loaded.', $language)} <button class="text-button" type="button" onclick={() => retryReference += 1}>{tr('Try again', $language)}</button></p>
        {/if}
        {#if communitySelected || communityRequested}
          <p class="community-warning" role="status"><strong>{tr('Unreviewed community claims are not verified by Until Every Cage.', $language)}</strong> {tr('Community results are separate from project totals; privacy screening is not factual review or project approval.', $language)}</p>
        {/if}
        <div class="explorer" bind:this={host}></div>
      </div>
    </div>
  {/if}
</section>

<style>
  .api-page { width: min(calc(100% - 3rem), 56rem); margin: auto; padding: 2rem 0 3rem; }
  h1 { margin: 0 0 .85rem; font-size: 1.8rem; }
  h2 { margin: 0; font-size: 1rem; }
  p { margin: .45rem 0 0; color: var(--ink-secondary); }
  p:first-child { margin-top: 0; }
  a { text-underline-offset: .2em; }
  .data-tabs { display: flex; gap: 1.4rem; border-bottom: 1px solid var(--line); }
  .data-tabs a { display: inline-flex; align-items: center; min-height: 2.75rem; color: var(--ink-secondary); text-decoration: none; border-bottom: 2px solid transparent; }
  .data-tabs a[aria-current="page"] { color: var(--ink); border-color: currentColor; }
  .data-content { padding-top: 1.35rem; }
  .download-panel { display: flex; align-items: center; justify-content: space-between; gap: 1.25rem; padding: 1.25rem; border: 1px solid var(--line); border-radius: .5rem; background: var(--panel); }
  .download-controls { max-width: 16rem; }
  .export-status { color: var(--ink-secondary); font-size: .875rem; }
  .export-status:not(:empty) { margin-top: .45rem; }
  .download-controls .text-button { padding-inline: 0; }
  .release-details { min-width: 0; }
  .release-slot { min-height: 2.75rem; margin-bottom: .45rem; }
  .release-picker { display: block; font-variant-numeric: tabular-nums; }
  .dataset-slot { min-height: 2.75rem; display: flex; align-items: center; }
  .dataset-picker { display: block; width: 100%; }
  select { width: min(100%, 19rem); min-height: 2.75rem; padding: .35rem .55rem; border: 1px solid var(--line-strong); border-radius: .3rem; background: var(--page-raised); color: var(--ink); font: inherit; }
  .reuse p { font-size: .875rem; }
  .export-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; }
  .export-filters label { display: grid; gap: .3rem; font-size: .875rem; }
  .export-filters select { width: 100%; min-width: 0; text-overflow: ellipsis; }
  .action { display: inline-flex; justify-content: center; align-items: center; min-height: 2.75rem; box-sizing: border-box; padding: .5rem .9rem; white-space: nowrap; border: 1px solid var(--line-strong); border-radius: .35rem; background: var(--panel); color: var(--ink); text-decoration: none; font: inherit; cursor: pointer; }
  .action:hover:not(:disabled) { background: var(--panel-hover); }
  .action:focus-visible, .text-button:focus-visible, a:focus-visible, select:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .action.primary-action { background: var(--ink); border-color: var(--ink); color: var(--page); font-weight: 650; }
  .action.primary-action:hover { background: var(--ink-secondary); }
  .action.primary-action:disabled { border-color: var(--line-strong); background: var(--panel); color: var(--ink-muted); cursor: default; }
  .text-button { padding: .3rem .5rem; background: transparent; border: 0; color: var(--link); text-decoration: underline; font: inherit; cursor: pointer; }
  .reuse { margin-top: 1.35rem; padding-top: 1.1rem; border-top: 1px solid var(--line); }
  .reuse .release-id { min-height: 1.3em; color: var(--ink-secondary); font-size: .8rem; }
  code { overflow-wrap: anywhere; }
  .example { margin-top: .85rem; padding: 1rem; border: 1px solid var(--line); border-radius: .5rem; background: var(--panel); }
  pre { margin: .65rem 0; padding: .75rem; background: var(--page-sunken); white-space: pre-wrap; border-radius: .3rem; font-size: .87rem; }
  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem 1rem; font-size: .875rem; }
  .copy-status { color: var(--ink-secondary); }
  .copy-status:empty { display: none; }
  .reference-actions, .reference { margin-top: 1rem; }
  .explorer { min-width: 0; }
  .community-warning { padding: .55rem .75rem; border-left: 3px solid var(--focus); color: var(--ink-secondary); font-size: .875rem; }
  .visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @media (max-width: 40rem) {
    .api-page { width: calc(100% - 2rem); padding-top: 1.45rem; }
    .download-panel { display: flex; flex-direction: column; align-items: stretch; gap: .9rem; padding: .95rem; }
    .download-controls { max-width: none; }
    .download-action { width: 100%; }
    .export-filters { grid-template-columns: 1fr; }
  }
</style>
