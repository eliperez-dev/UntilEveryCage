<script lang="ts">
  import { onMount, tick, untrack, type Snippet } from 'svelte';
  import { language, tr } from './language';
  import { sourceLinkLabel, sourcePageUrl } from '../features/locations/sourceLinks';
  import { LocalLocationRepository, type LocalProfile } from '../api/LocalLocationRepository';
  import { isAphisRelevant } from '../api/AphisReportsRepository';
  import type { DerivedSourceVolumeRange, Location } from '../domain/location';
  import { mapHrefFromParams, safeMapHref } from './routeState';
  import { neighboringRecordIds, RECORD_PREFETCH_DISTANCE, resultRecordHref } from './recordResultBrowse';
  import { createRecordDetailPrefetch } from './recordDetailPrefetch';
  import { createDetachedRecordHistory } from './detachedRecordHistory';
  import { precisionPresentation } from '../features/locations/precisionPresentation';
  import AphisReports from './AphisReports.svelte';
  import RecordConnections from './RecordConnections.svelte';
  import ContributionFeed from './contributions/ContributionFeed.svelte';
  import { loadInitialConnections, type InitialConnections } from './recordConnectionsData';
  import { loadInitialFacilityContributions, type InitialFacilityContributions } from './recordContributionsData';
  import ClassificationSummary from '../features/locations/ClassificationSummary.svelte';
  import FacilityBiography from '../features/locations/FacilityBiography.svelte';
  import { facilityBiography } from '../features/locations/facilityBiography';
  import type { PublicAphisReportLink } from '../api/publicGraphSchema';
  import { affirmativeSourceEntries, recordCategoryIdentity } from '../features/locations/classificationSummary';
  import { recordActivityLabel } from '../features/locations/classificationExplanation';
  import LocationPreview from './LocationPreview.svelte';
  import { facilityMapZoom, locationPreviewZoom } from '../features/locations/locationPreview';
  import { isApproximateLocation } from '../map/approximateLocation';
  import { createPreviewTileCache, type PreviewTileImage } from '../map/previewTileImages';
  import { locationTileWindow } from '../map/satelliteTiles';
  import { recordNamePresentation } from '../features/locations/recordNamePresentation';
  import { externalMapLink } from '../features/locations/externalMapLink';
  import { MunicipalityReferenceRepository } from '../api/MunicipalityReferenceRepository';
  import { PublicReleaseRepository } from '../api/PublicReleaseRepository';
  import { municipalityReleaseMatches, type MunicipalityReference } from '../features/locations/municipalityReference';
  import { coarseAreaCenter } from '../features/locations/coarseArea';

  let {
    id, profile = 'official', releaseId, returnMapHref = '#/map',
    previousResultHref, nextResultHref, returnResultsHref, onresultstep,
    onnextpage, nextPageBusy = false, nextPageError = false,
    embedded = false, example = false, moveControl, closeControl, standaloneHref, onopenstandalone, onopenmap, onrecord, cacheContext, onrelease, neighborIds = [],
  }: {
    id: string;
    profile?: LocalProfile;
    releaseId?: string | undefined;
    returnMapHref?: string;
    previousResultHref?: string | undefined;
    nextResultHref?: string | undefined;
    returnResultsHref?: string | undefined;
    onresultstep?: ((href: string) => void) | undefined;
    onnextpage?: (() => void) | undefined;
    nextPageBusy?: boolean;
    nextPageError?: boolean;
    embedded?: boolean;
    moveControl?: Snippet;
    closeControl?: Snippet;
    example?: boolean;
    standaloneHref?: string | undefined;
    onopenstandalone?: ((event: MouseEvent) => void) | undefined;
    onopenmap?: ((location: Location) => void) | undefined;
    onrecord?: ((location: Location) => void) | undefined;
    cacheContext?: string | null;
    neighborIds?: readonly string[];
    onrelease?: (label: string | null) => void;
  } = $props();
  const instanceId = $props.id();
  const repository = new LocalLocationRepository();
  const prefetch = createRecordDetailPrefetch(repository);
  const previewTiles = createPreviewTileCache();
  const detachedHistory = createDetachedRecordHistory();
  onMount(() => {
    const clearCaches = () => { prefetch.clear(); previewTiles.clear(); };
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') clearCaches(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => { document.removeEventListener('visibilitychange', onVisibilityChange); clearCaches(); };
  });
  let record = $state<Location | null>(null);
  let municipality = $state.raw<MunicipalityReference | null>(null);
  const municipalityRepository = new MunicipalityReferenceRepository(), releaseRepository = new PublicReleaseRepository();
  $effect(() => {
    const selected = record, release = currentRelease;
    municipality = null;
    if (profile !== 'official' || !selected || selected.sourceId !== 'br.sif.registered' || selected.lat !== null || selected.lon !== null || !release) return;
    const controller = new AbortController();
    void (async () => {
      const identity = await releaseRepository.current('official', controller.signal, release);
      if (!identity) return;
      const data = await municipalityRepository.get(identity, {}, controller.signal, selected.id);
      const fresh = await releaseRepository.current('official', controller.signal, release);
      if (!controller.signal.aborted && municipalityReleaseMatches(data, fresh)) municipality = data.municipalities.find(group => group.members.some(member => member.id === selected.id)) ?? null;
    })().catch(() => {});
    return () => controller.abort();
  });

  let preparedTiles = $state.raw<readonly PreviewTileImage[] | undefined>();
  let currentRelease = $state('');
  let busy = $state(true);
  let error = $state('');
  let retry = $state(0);
  let recordTitle = $state<HTMLHeadingElement>();
  let focusAfterResultStep = false;
  let copyAttempt = 0;
  let copyFeedback = $state<'copied' | 'failed' | undefined>();
  let randomLoading = $state(false);
  let randomError = $state(false);
  let visitedIds = $state.raw<readonly string[]>([]);
  let randomPool = $state.raw<{ release: string; ids: readonly string[] }>();
  let requestRandom: (() => Promise<string | null>) | undefined;
  const detached = $derived(!embedded && !example && profile === 'official' && !returnResultsHref && !previousResultHref && !nextResultHref);
  const historyIndex = $derived(record ? visitedIds.indexOf(record.id) : -1);
  const previousVisitHref = $derived(historyIndex > 0 ? resultRecordHref(visitedIds[historyIndex - 1]!, currentRelease, returnMapHref) : undefined);
  const recordImageReady = $derived(record !== null && (record.lat === null || record.lon === null || preparedTiles !== undefined));
  const cacheAllowed = $derived(!example && profile === 'official' && (!embedded || Boolean(cacheContext)));
  const scopeFor = (release: string | undefined, context: string | null | undefined) => release ? JSON.stringify([release, context]) : undefined;
  const tabItems = [
    { id: 'reports', label: 'Reports' },
    { id: 'connections', label: 'Connections' },
    { id: 'location', label: 'Location' },
    { id: 'classification', label: 'Classification' },
    { id: 'source', label: 'Source' },
    { id: 'contributions', label: 'Contributions' },
  ] as const;
  type TabId = typeof tabItems[number]['id'];
  const tabId = (tab: TabId) => `${instanceId}-tab-${tab}`;
  const panelId = (tab: TabId) => `${instanceId}-panel-${tab}`;
  const activitiesHeadingId = `${instanceId}-activities`;
  let chosenTab = $state<TabId>();
  let showConnections = $state(false);
  let initialConnections = $state.raw<InitialConnections>();
  let biographyReports = $state.raw<readonly PublicAphisReportLink[]>([]);
  let initialContributions = $state.raw<InitialFacilityContributions>();
  let contributionCount = $state<{ count: number; exact: boolean }>();
  function updateContributionCount(count: number, exact: boolean) {
    contributionCount = { count, exact };
  }
  // When general posts are available, open that form with the facility still selected.
  const contributeToRecordHref = $derived(`#/contribute/evidence?target=${encodeURIComponent(record?.id ?? '')}&map=${encodeURIComponent(returnMapHref)}`);
  const hasReports = $derived(isAphisRelevant(record?.sourceId, record?.sourceFacts));
  const tabs = $derived(tabItems.filter(tab => (tab.id !== 'reports' || hasReports) && (tab.id !== 'connections' || showConnections) && (tab.id !== 'contributions' || (profile === 'official' && !example))));
  const activeTab = $derived(tabs.some(tab => tab.id === chosenTab) ? chosenTab : example ? 'source' : hasReports ? 'reports' : 'location');
  const countryNames = $derived(new Intl.DisplayNames($language, { type: 'region' }));
  const locality = $derived.by(() => {
    const region = record?.region?.trim();
    const code = record?.countryCode?.toUpperCase();
    const country = code && /^[A-Z]{2}$/.test(code) ? countryNames.of(code) ?? code : code;
    if (!region || region.toUpperCase() === code || region === country) return country ?? '';
    return [region, country].filter(Boolean).join(', ');
  });
  $effect(() => {
    void retry;
    const controller = new AbortController();
    const wantedId = id;
    const wantedProfile = profile;
    const wantedRelease = releaseId;
    const wantedContext = cacheContext;
    const cacheForRecord = cacheAllowed;
    const includeContributions = wantedProfile === 'official' && !example;
    const pinnedConnections = wantedRelease ? loadInitialConnections(wantedId, wantedRelease, wantedProfile, controller.signal) : undefined;
    const pinnedContributions = wantedRelease && includeContributions ? loadInitialFacilityContributions(wantedId, wantedRelease, controller.signal) : undefined;
    const prior = untrack(() => ({ record, currentRelease }));
    const changingRecord = prior.record && prior.record.id !== wantedId && prior.currentRelease === wantedRelease && wantedProfile === 'official';
    prefetch.useScope(cacheForRecord ? scopeFor(wantedRelease, wantedContext) : undefined);
    const cached = cacheAllowed ? prefetch.read(wantedId) : undefined;
    if (!changingRecord) { record = null; preparedTiles = undefined; currentRelease = ''; }
    busy = true;
    error = '';
    copyAttempt += 1;
    copyFeedback = undefined;
    randomLoading = false;
    randomError = false;
    function finish() {
      busy = false;
      if (!focusAfterResultStep) return;
      focusAfterResultStep = false;
      void tick().then(() => {
        if (controller.signal.aborted) return;
        if (!embedded) window.scrollTo(0, 0);
        recordTitle?.focus({ preventScroll: true });
      });
    }
    function show(result: Awaited<ReturnType<LocalLocationRepository['detail']>>, connections: InitialConnections, contributions?: InitialFacilityContributions, images?: readonly PreviewTileImage[]) {
      if (controller.signal.aborted) return;
      preparedTiles = images;
      record = result.location;
      currentRelease = result.releaseId;
      chosenTab = undefined;
      initialConnections = connections;
      biographyReports = [];
      showConnections = 'error' in connections || Boolean(connections.page.rows.length || connections.page.nextCursor);
      initialContributions = contributions;
      contributionCount = undefined;
      if (contributions && 'page' in contributions) {
        const { contributions: items, total_count: total, next_cursor: next } = contributions.page;
        updateContributionCount(total ?? items.length, total !== undefined || next === null);
      }
      if (cacheForRecord && document.visibilityState !== 'hidden') {
        prefetch.useScope(scopeFor(result.releaseId, wantedContext));
        prefetch.remember(wantedId, result);
      }
      finish();
      untrack(() => {
        if (detached) visitedIds = detachedHistory.visit(result.releaseId, wantedId);
        onrelease?.(result.releaseId);
        onrecord?.(result.location);
      });
    }
    async function display(result: Awaited<ReturnType<LocalLocationRepository['detail']>>) {
      if (controller.signal.aborted) return;
      const connections = pinnedConnections ?? loadInitialConnections(wantedId, result.releaseId, wantedProfile, controller.signal);
      const contributions = pinnedContributions ?? (includeContributions ? loadInitialFacilityContributions(wantedId, result.releaseId, controller.signal) : undefined);
      const initialPanels = Promise.all([connections, contributions]);
      const { lat, lon, evidence } = result.location;
      if (example || lat === null || lon === null) {
        const [initial, community] = await initialPanels;
        show(result, initial, community);
        return;
      }
      const displayPrecision = evidence?.displayPrecision;
      const satellite = !isApproximateLocation(displayPrecision);
      const imagery = locationTileWindow(lat, lon, locationPreviewZoom(displayPrecision, true), satellite ? 'satellite' : 'roads');
      previewTiles.useScope(cacheForRecord ? scopeFor(result.releaseId, wantedContext) : undefined);
      const imagesReady = previewTiles.prepare(imagery.tiles, satellite, controller.signal).then(images => images.every(Boolean) ? images : images.map(() => null));
      const [initial, community] = await initialPanels;
      if (!changingRecord) show(result, initial, community);
      void imagesReady.then(images => {
        if (controller.signal.aborted) return;
        if (changingRecord) show(result, initial, community, images);
        else preparedTiles = images;
      });
    }
    function fetchRecord() { return repository.detail(wantedId, wantedProfile, controller.signal, wantedRelease); }
    if (cached?.detail) void display(cached.detail);
    else void (cached?.pending ? cached.pending.catch(cause => {
      if (controller.signal.aborted || cause?.kind === 'restricted') throw cause;
      return fetchRecord();
    }) : fetchRecord()).then(display, cause => {
      if (controller.signal.aborted) return;
      record = null;
      preparedTiles = undefined;
      if (cause && typeof cause === 'object' && 'kind' in cause && cause.kind === 'restricted') {
        if (untrack(() => detached) && wantedRelease) visitedIds = detachedHistory.remove(wantedRelease, wantedId);
        error = 'This record is unavailable in the selected public release.';
      } else error = 'This record could not be loaded. Try again.';
      finish();
    });
    return () => controller.abort();
  });
  $effect(() => {
    if (!cacheAllowed || busy || record?.id !== id || !currentRelease) return;
    if (detached) {
      const queued = randomPool?.release === currentRelease ? randomPool.ids.filter(candidate => !visitedIds.includes(candidate)) : [];
      prefetch.warm(currentRelease, id, neighboringRecordIds([...visitedIds, ...queued], historyIndex));
    } else if (recordImageReady) prefetch.warm(currentRelease, id, neighborIds);
  });
  $effect(() => {
    const release = currentRelease;
    const from = id;
    const trail = visitedIds;
    const index = historyIndex;
    if (!detached || busy || record?.id !== from || !release || index < 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    const forward = trail[index + 1];
    const needed = RECORD_PREFETCH_DISTANCE - (trail.length - index - 1);
    const seen = new Set(trail);
    const queued = () => untrack(() => randomPool?.release === release ? randomPool.ids.filter(candidate => !seen.has(candidate)) : []);
    let pending: Promise<readonly string[]> | undefined;
    async function prepare(): Promise<readonly string[]> {
      const candidates = new Set(queued());
      if (candidates.size >= needed) return [...candidates];
      // Facility UUIDs are ordered in the public list. A random cursor jumps
      // directly into that order without walking thousands of rows by offset.
      const limit = RECORD_PREFETCH_DISTANCE * 2 + 2;
      const add = (rows: readonly Location[]) => {
        for (const row of rows) if (!seen.has(row.id)) candidates.add(row.id);
      };
      const batch = await repository.list('official', { cursor: crypto.randomUUID(), limit }, signal, release);
      add(batch.locations);
      if (candidates.size < needed && !signal.aborted) {
        add((await repository.list('official', { limit }, signal, release)).locations);
      }
      if (signal.aborted) return [];
      const ids = [...candidates].slice(0, limit);
      randomPool = { release, ids };
      return ids;
    }
    const fill = () => pending ??= prepare().finally(() => { pending = undefined; });
    const request = async () => forward ?? queued()[0] ?? (await fill())[0] ?? trail.find(visited => visited !== from) ?? null;
    requestRandom = request;
    const background = setTimeout(() => {
      if (document.visibilityState !== 'hidden') void fill().catch(() => {});
    }, 0);
    return () => {
      controller.abort();
      clearTimeout(background);
      if (requestRandom === request) requestRandom = undefined;
    };
  });
  async function openRandomRecord() {
    const request = requestRandom;
    const release = currentRelease;
    if (!request || randomLoading || busy) return;
    randomLoading = true;
    randomError = false;
    try {
      const target = await request();
      if (request !== requestRandom) return;
      if (!target) { randomError = true; return; }
      focusAfterResultStep = true;
      window.location.hash = resultRecordHref(target, release, returnMapHref);
    } catch {
      if (request === requestRandom) randomError = true;
    } finally {
      if (request === requestRandom) randomLoading = false;
    }
  }
  async function copyRecordLink() {
    const attempt = ++copyAttempt;
    copyFeedback = undefined;
    let feedback: 'copied' | 'failed' = 'copied';
    try { await navigator.clipboard.writeText(standaloneHref ? new URL(standaloneHref, window.location.href).href : window.location.href); }
    catch { feedback = 'failed'; }
    if (attempt === copyAttempt) copyFeedback = feedback;
  }
  function isPlainLinkClick(event: MouseEvent) {
    return event.button === 0 && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  }
  function handleResultStep(event: MouseEvent, href: string | undefined) {
    if (!href || !isPlainLinkClick(event)) return;
    if (busy && record) { event.preventDefault(); return; }
    focusAfterResultStep = true;
    if (!onresultstep) return;
    event.preventDefault();
    onresultstep(href);
  }
  function handleOpenMap(event: MouseEvent) {
    if (municipality) return;
    if (!record || !onopenmap || !isPlainLinkClick(event)) return;
    event.preventDefault();
    onopenmap(record);
  }
  function handleTabKey(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? last :
      event.key === 'ArrowLeft' ? (index + last) % tabs.length :
      event.key === 'ArrowRight' ? (index + 1) % tabs.length : null;
    if (next === null) return;
    const tab = tabs[next];
    if (!tab) return;
    event.preventDefault();
    chosenTab = tab.id;
    document.getElementById(tabId(tab.id))?.focus();
  }
  const precision = $derived(precisionPresentation(record?.evidence?.displayPrecision));
  const directSourceUrl = $derived(sourcePageUrl(safeHttps(record?.evidence?.sourceUrl), record?.evidence?.sourceId));
  const humanLabel = (value: string) => value.replaceAll(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b(nrte|rte)\b/gi, acronym => acronym.toUpperCase()).replace(/^./, letter => letter.toLocaleUpperCase());
  const translatedGenerated = (value: string) => tr(humanLabel(value), $language);
  const geocodingConfidence = (location: Location) => {
    const raw = location.evidence?.geometryProvenance?.confidence;
    const score = raw?.trim() ? Number(raw) : NaN;
    return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
  };
  const coordinate = (value: number) => String(Number(value.toFixed(6)));
  const locationMethod = (location: Location) => {
    const method = location.evidence?.geometryProvenance?.method;
    return method && !/^(?:source[_ -])?(?:method[_ -])?unknown$/i.test(method) ? translatedGenerated(method) : null;
  };
  const externalMapHref = $derived(profile === 'official' ? externalMapLink({
    latitude: record?.lat, longitude: record?.lon, precision: record?.evidence?.displayPrecision,
    coordinatePrecision: record?.evidence?.geometryProvenance?.source_precision,
    sourceLocationRole: record?.evidence?.sourceLocationRole,
  }) : null);
  function safeHttps(raw: string | null | undefined): string | null {
    if (!raw) return null;
    try { const url = new URL(raw); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; }
    catch { return null; }
  }
  const sourceFlag = (value: string | boolean) => value === true ? tr('Yes', $language) : typeof value === 'string' ? translatedGenerated(value) : null;
  const sourceFlagLabel = (key: string) => translatedGenerated(key);
  const affirmativeEntries = affirmativeSourceEntries;
  const formattedRangeLocalized = (range: DerivedSourceVolumeRange) => {
    const number = (value: number) => new Intl.NumberFormat($language).format(value);
    if (range.bounds === 'exclusive_upper' && range.upper !== null) return `${tr('Less than', $language)} ${number(range.upper)}`;
    if (range.bounds === 'inclusive_lower_unbounded' && range.lower !== null) return `${number(range.lower)} ${tr('or more', $language)}`;
    if (range.bounds === 'inclusive_lower_exclusive_upper' && range.lower !== null && range.upper !== null) return `${number(range.lower)} ${tr('to less than', $language)} ${number(range.upper)}`;
    return null;
  };
  const sourceFacts = $derived(record?.sourceFacts);
  const biography = $derived(record && profile === 'official' && !example ? facilityBiography(record, text => tr(text, $language), $language, {
    releaseId: currentRelease,
    reportReferences: biographyReports,
    connections: initialConnections && 'page' in initialConnections ? initialConnections.page.rows : [],
  }) : null);
  const slaughterRanges = $derived(sourceFacts?.derivedSourceVolumeRanges?.filter(range => range.unit === 'head' && range.period === 'trailing_360_days' && range.verificationState === 'source_codebook_verified') ?? []);
  const processingRanges = $derived(sourceFacts?.derivedSourceVolumeRanges?.filter(range => range.unit === 'pounds' && range.period === 'month') ?? []);
  const slaughterRangeText = $derived(slaughterRanges.map(range => {
    const formatted = formattedRangeLocalized(range);
    return formatted ? `${formatted} ${tr('animals', $language)}` : null;
  }).filter(Boolean).join(', '));
  const processingRangeText = $derived(processingRanges.map(formattedRangeLocalized).filter(Boolean).join(', '));
  const volumeCodebooks = $derived([...new Set([...slaughterRanges, ...processingRanges].map(range => safeHttps(range.sourceCodebookUrl)).filter((url): url is string => url !== null))]);
  const slaughteredSpecies = $derived(affirmativeEntries(sourceFacts?.speciesSlaughtered));
  const hasSourceFactRows = $derived(Boolean(sourceFacts?.alternateNames?.length || sourceFacts?.establishmentId || sourceFacts?.establishmentNumber || sourceFacts?.grantDate || slaughteredSpecies.length));
  const annualSpeciesCount = (count: number) => new Intl.NumberFormat($language).format(count);
  const mapContext = $derived((safeMapHref(returnMapHref) ?? '#/map').split('?')[1]);
  const previewPoint = $derived(municipality ? coarseAreaCenter(municipality.boundary, municipality.point)
    : record?.lat !== null && record?.lat !== undefined && record.lon !== null ? [record.lon, record.lat] as [number, number] : null);
  const openMapHref = $derived(record && previewPoint ? (() => {
    const params = new URLSearchParams(mapContext);
    params.set('lat', String(previewPoint[1])); params.set('lon', String(previewPoint[0]));
    params.set('z', String(municipality ? 9 : facilityMapZoom(record.evidence?.displayPrecision)));
    return mapHrefFromParams(params, currentRelease || releaseId, record.id);
  })() : null);
  const backMapHref = $derived.by(() => {
    const params = new URLSearchParams(mapContext);
    if (params.has('overlap')) return mapHrefFromParams(params, currentRelease || releaseId);
    if (!params.has('lat') && !params.has('lon') && !params.has('z') && openMapHref) return openMapHref;
    return mapHrefFromParams(params, currentRelease || releaseId, record?.id);
  });
</script>
<svelte:head>{#if !embedded && !example}<title>{record ? recordNamePresentation(record, label => tr(label, $language)) : tr('Record', $language)} · Until Every Cage</title>{/if}</svelte:head>
<div class="record-layout" class:embedded class:example>
  {#if !example}
  <nav class="record-navigation" class:detached-toolbar={detached && !embedded} aria-label={tr('Record navigation', $language)}>
    {@render moveControl?.()}
    {#if !embedded}
      <a class="record-action" href={returnResultsHref ?? backMapHref}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" /></svg>
        {tr('Back to map', $language)}
      </a>
    {/if}
    {#if standaloneHref}
      <a class="record-action open-full-page compact-action" aria-label={tr('Open full page', $language)}
        title={tr('Open full page', $language)}
        href={standaloneHref}
        onclick={event => { if (isPlainLinkClick(event)) onopenstandalone?.(event); }}>
        <svg class="compact-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6m0-6-8 8m5 0v6H5V8h6" /></svg>
        <span>{tr('Open full page', $language)}</span>
      </a>
    {/if}
    {#if record}
      <button class="record-action record-copy compact-action" class:copied={copyFeedback === 'copied'} type="button" aria-label={tr(copyFeedback === 'copied' ? 'Copied' : 'Copy link', $language)}
        title={tr('Copy link', $language)}
        disabled={busy}
        onclick={copyRecordLink}>
        <svg class="compact-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 7h9v12h-9zM6 15H5V4h10v1" /></svg>
        <span>{tr(copyFeedback === 'copied' ? 'Copied' : 'Copy link', $language)}</span>
      </button>
      <span role="status" class:sr-only={copyFeedback !== 'failed'}>{copyFeedback ? tr(copyFeedback === 'copied' ? 'Link copied' : 'Could not copy facility link', $language) : ''}</span>
    {/if}
    {#if previousResultHref || nextResultHref || onnextpage}
      <div class="result-steps">
        {#if previousResultHref}
          <a class="record-action compact-action" aria-label={tr('Previous', $language)}
            title={tr('Previous', $language)}
            href={previousResultHref} rel="prev"
            aria-disabled={busy && Boolean(record)}
            onclick={event => handleResultStep(event, previousResultHref)}>
            <svg class="compact-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
            <span>{tr('Previous', $language)}</span>
          </a>
        {/if}
        {#if nextResultHref}
          <a class="record-action compact-action" aria-label={tr('Next', $language)}
            title={tr('Next', $language)}
            href={nextResultHref} rel="next"
            aria-disabled={busy && Boolean(record)}
            onclick={event => handleResultStep(event, nextResultHref)}>
            <svg class="compact-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
            <span>{tr('Next', $language)}</span>
          </a>
        {/if}
        {#if !nextResultHref && onnextpage}
          <button class="record-action compact-action" type="button" aria-label={tr('Next', $language)}
            title={tr('Next', $language)}
            aria-busy={nextPageBusy}
            disabled={busy || nextPageBusy}
            onclick={() => { focusAfterResultStep = true; onnextpage?.(); }}>
            <svg class="compact-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
            <span>{tr('Next', $language)}</span>
          </button>
        {/if}
      </div>
    {:else if detached && record}
      <div class="result-steps random-record">
        {#if previousVisitHref}<a class="record-action" href={previousVisitHref} rel="prev" aria-disabled={busy} onclick={event => handleResultStep(event, previousVisitHref)}>{tr('Previous', $language)}</a>{/if}
        <button type="button" class="record-action" disabled={busy || randomLoading} aria-busy={randomLoading} onclick={openRandomRecord}>{tr('Next (Random Record)', $language)}</button>
      </div>
    {/if}
    {@render closeControl?.()}
    {#if nextPageError}<span class="next-page-error" role="alert">{tr('Search unavailable', $language)}</span>{/if}
    {#if randomError}<span class="next-page-error" role="alert">{tr('Another record could not be opened. Try again.', $language)}</span>{/if}
  </nav>
  {/if}
  <div class:map-record-scroll={embedded}>
  <section class="public-record" class:paper-surface={profile === 'official'} aria-label={tr('Public record', $language)} aria-busy={busy}>
    {#if profile === 'community'}<p class="warning"><strong>{tr("Unreviewed community claim: not verified by Until Every Cage.", $language)}</strong> {tr("Privacy screening is not factual review or project approval. Community counts are separate.", $language)}</p>{/if}
    {#if busy && !record}<p role="status">{tr('Loading record…', $language)}</p>{:else if error}<svelte:element this={example ? 'h3' : 'h1'} class="record-title" tabindex="-1" bind:this={recordTitle}>{tr("Record unavailable", $language)}</svelte:element><p role="alert">{tr(error, $language)}</p><button class="record-action" type="button" onclick={() => retry += 1}>{tr("Retry", $language)}</button><p><a href="#/database">{tr("Browse records", $language)}</a></p>{:else if record}
      {@const method = locationMethod(record)}
      {@const confidence = geocodingConfidence(record)}
      {@const geometry = record.evidence?.geometryProvenance}
      <svelte:element this={example ? 'h3' : 'h1'} class="record-title" tabindex="-1" bind:this={recordTitle}>{recordNamePresentation(record, label => tr(label, $language))}</svelte:element>
      <p class="record-locality">{locality || tr('Location unavailable', $language)}</p>
      <section class="classification-overview" aria-labelledby={activitiesHeadingId}>
        <svelte:element this={example ? 'h4' : 'h2'} id={activitiesHeadingId} class="sr-only">{tr('Classification', $language)}</svelte:element>
        <p class="record-category">{tr(recordActivityLabel(record) ?? recordCategoryIdentity(record).label, $language)}</p>
        {#if biography}<FacilityBiography {biography} />{:else}<ClassificationSummary {record} presentation="summary" />{/if}
        {#if slaughterRangeText && !biography?.hasSlaughterVolumeDetails}<p class="slaughter-estimate">{tr('Estimated animals slaughtered (last 360 days)', $language)} · {slaughterRangeText}</p>{/if}
        {#if processingRangeText && !biography?.hasProcessingVolumeDetails}<p class="processing-estimate">{tr('Estimated product volume (pounds/month)', $language)} · {processingRangeText}</p>{/if}
      </section>
      {#if openMapHref && previewPoint}
        {#if municipality || example || preparedTiles}<LocationPreview latitude={previewPoint[1]} longitude={previewPoint[0]} precision={municipality ? 'locality_reference_coarse' : record.evidence?.displayPrecision ?? 'unmapped'} {...(municipality ? { boundary: municipality.boundary } : {})} category={record.taxonomy?.primaryCategories[0] ?? record.category} href={openMapHref} onclick={handleOpenMap} satellite compactPin {preparedTiles} />
        {:else}<div class="waiting-preview" aria-hidden="true"></div>{/if}
      {/if}

      <div class="record-tabs" class:many-tabs={tabs.length > 3} class:four-example-tabs={example && tabs.length === 4} role="tablist" aria-label={tr('Record sections', $language)}>
        {#each tabs as tab, index (tab.id)}
          <button type="button" role="tab" id={tabId(tab.id)} aria-controls={panelId(tab.id)} aria-selected={activeTab === tab.id} tabindex={activeTab === tab.id ? 0 : -1} onclick={() => chosenTab = tab.id} onkeydown={event => handleTabKey(event, index)}>
            {tr(tab.label, $language)}{#if tab.id === 'contributions' && contributionCount}{' '}
              <span class="contribution-count" class:has-contributions={contributionCount.count > 0}>({contributionCount.count.toLocaleString($language)}{contributionCount.exact ? '' : '+'})</span>
            {/if}
          </button>
        {/each}
      </div>
      <div class="record-tab-panels">
        {#if hasReports}
          <div class="record-tab-content" class:inactive={activeTab !== 'reports'} role="tabpanel" id={panelId('reports')} aria-labelledby={tabId('reports')} tabindex={activeTab === 'reports' ? 0 : -1} inert={activeTab !== 'reports'}>
            <AphisReports facilityId={record.id} releaseId={currentRelease} {profile} sourceId={record.sourceId} {sourceFacts}
              onreferences={result => { if (result.facilityId === record?.id && result.releaseId === currentRelease && result.profile === profile) biographyReports = result.rows; }}>
              {#if sourceFacts?.aphisAnnualReports?.length || sourceFacts?.aphisDatedInspections?.length}
                <section class="record-section report-facts">
                  <h3>{tr('Report details', $language)}</h3>
                  <dl>
                    {#each sourceFacts.aphisAnnualReports ?? [] as report (report.fiscalYear)}
                      {@const href = safeHttps(report.sourceUrl)}
                      <div><dt>{tr('FY', $language)}{report.fiscalYear} {tr('reported animals', $language)}</dt><dd><ul>{#each report.speciesCounts as species (species.species)}<li>{sourceFlagLabel(species.species)}: {annualSpeciesCount(species.count)}</li>{/each}</ul>{#if href}<a href={href} target="_blank" rel="noopener noreferrer">{sourceLinkLabel(href, tr('Source report', $language), tr('Download report', $language))}</a>{/if}</dd></div>
                    {/each}
                    {#each sourceFacts.aphisDatedInspections ?? [] as inspection (inspection.inspectionDate)}
                      {@const href = sourcePageUrl(safeHttps(inspection.sourceUrl))}
                      <div><dt>{tr('APHIS inspection', $language)}</dt><dd>{inspection.inspectionDate}{#if href} <a href={href} target="_blank" rel="noopener noreferrer">{sourceLinkLabel(href, tr('Source record', $language), tr('Download source', $language))}</a>{/if}</dd></div>
                    {/each}
                  </dl>
                </section>
              {/if}
            </AphisReports>
          </div>
        {/if}
        {#if showConnections}<div class="record-tab-content" class:inactive={activeTab !== 'connections'} role="tabpanel" id={panelId('connections')} aria-labelledby={tabId('connections')} tabindex={activeTab === 'connections' ? 0 : -1} inert={activeTab !== 'connections'}>
          <RecordConnections facilityId={record.id} releaseId={currentRelease} {profile} inlineEvidence {initialConnections}
            onstatechange={({ available, loading }) => { if (available || !loading) showConnections = available; }} />
        </div>{/if}
        <div class="record-tab-content" class:inactive={activeTab !== 'location'} role="tabpanel" id={panelId('location')} aria-labelledby={tabId('location')} tabindex={activeTab === 'location' ? 0 : -1} inert={activeTab !== 'location'}>
          <dl class="location-details">
            <div><dt>{tr('Locality', $language)}</dt><dd>{locality || tr('Location unavailable', $language)}</dd></div>
            <div><dt>{tr('Precision', $language)}</dt><dd>{tr(precision, $language)}</dd></div>
            {#if record.evidence?.sourceLocationRole === 'aphis_mailing_locality'}<div><dt>{tr('Location role', $language)}</dt><dd>{tr('APHIS mailing locality: approximate locality, not an operating-site location', $language)}</dd></div>{/if}
            {#if record.lat !== null && record.lon !== null}<div><dt>{tr('Coordinates', $language)}</dt><dd>{coordinate(record.lat)}, {coordinate(record.lon)}</dd></div>{/if}
            {#if method}<div><dt>{tr('Location method', $language)}</dt><dd>{method}</dd></div>{/if}
            {#if geometry?.provider}<div><dt>{tr('Geocoding provider', $language)}</dt><dd>{geometry.provider}</dd></div>{/if}
            {#if confidence !== null || geometry?.confidence_band}<div><dt>{tr('Geocoding confidence', $language)}</dt><dd>{#if confidence !== null}{confidence} ({tr('provider score', $language)}){/if}{#if geometry?.confidence_band}{confidence !== null ? ' · ' : ''}{translatedGenerated(geometry.confidence_band)}{/if}</dd></div>{/if}
          </dl>
          {#if externalMapHref}
            <a class="record-action tab-action" href={externalMapHref} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">
              {tr('Get directions', $language)}
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg>
            </a>
          {/if}
        </div>
        <div class="record-tab-content" class:inactive={activeTab !== 'classification'} role="tabpanel" id={panelId('classification')} aria-labelledby={tabId('classification')} tabindex={activeTab === 'classification' ? 0 : -1} inert={activeTab !== 'classification'}>
          <ClassificationSummary {record} presentation="details" inlineDetails showReferences={false} />
        </div>
        <div class="record-tab-content" class:inactive={activeTab !== 'source'} role="tabpanel" id={panelId('source')} aria-labelledby={tabId('source')} tabindex={activeTab === 'source' ? 0 : -1} inert={activeTab !== 'source'}>
          {#if hasSourceFactRows || volumeCodebooks.length}
            <section class="record-section source-facts">
              <svelte:element this={example ? 'h4' : 'h2'}>{tr('Source facts', $language)}</svelte:element>
              {#if hasSourceFactRows}
                <dl>
                  {#if sourceFacts?.alternateNames?.length}<div><dt>{tr('Also known as', $language)}</dt><dd>{sourceFacts.alternateNames.join(' · ')}</dd></div>{/if}
                  {#if sourceFacts?.establishmentId}<div><dt>{tr('Establishment ID', $language)}</dt><dd>{sourceFacts.establishmentId}</dd></div>{/if}
                  {#if sourceFacts?.establishmentNumber}<div><dt>{tr('Establishment number', $language)}</dt><dd>{sourceFacts.establishmentNumber}</dd></div>{/if}
                  {#if sourceFacts?.grantDate}<div><dt>{tr('Grant date', $language)}</dt><dd>{sourceFacts.grantDate}</dd></div>{/if}
                  {#if slaughteredSpecies.length}<div><dt>{tr('Species slaughtered', $language)}</dt><dd>{slaughteredSpecies.map(([key, value]) => `${sourceFlagLabel(key)}${typeof value === 'string' ? `: ${sourceFlag(value)}` : ''}`).join(', ')}</dd></div>{/if}
                </dl>
              {/if}
              {#if volumeCodebooks.length}
                <p class="codebook-links">{#each volumeCodebooks as href, index (href)}<a {href} target="_blank" rel="noopener noreferrer">{sourceLinkLabel(href, tr('Source codebook', $language), tr('Download codebook', $language))}{volumeCodebooks.length > 1 ? ` ${index + 1}` : ''}</a>{/each}</p>
              {/if}
            </section>
          {/if}
          <section class="record-section source-review">
            {#if example}
              <h4>{tr('Source and review', $language)}</h4>
            {:else}
              <h2>{tr('Source and review', $language)}</h2>
            {/if}
            <dl>
              {#if record.source}<div><dt>{tr('Source', $language)}</dt><dd>{record.source}</dd></div>{/if}
              <div><dt>{tr('Source origin', $language)}</dt><dd>{record.evidence?.sourceType === 'user_submitted' ? tr('Community-submitted', $language) : record.evidence?.sourceType === 'secondary' ? tr('Secondary source', $language) : tr('Government-sourced', $language)}</dd></div>
            </dl>
            {#if directSourceUrl}
              <a class="record-action tab-action" href={directSourceUrl} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">
                {sourceLinkLabel(directSourceUrl, tr('Open source', $language), tr('Download source', $language))}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg>
              </a>
            {/if}
          </section>
        </div>
      {#if profile === 'official' && !example}
        <div class="record-tab-content" class:inactive={activeTab !== 'contributions'} role="tabpanel" id={panelId('contributions')} aria-labelledby={tabId('contributions')} tabindex={activeTab === 'contributions' ? 0 : -1} inert={activeTab !== 'contributions'}>
          {#if !contributionCount?.exact || contributionCount.count > 0}<p><a href={contributeToRecordHref}>{tr('Add a contribution', $language)}</a></p>{/if}
          {#key `${currentRelease}:${record.id}`}
            <ContributionFeed facilityId={record.id} releaseId={currentRelease} initial={initialContributions} oncount={updateContributionCount}>
              {#snippet empty()}
                {@const [before, after] = tr('No one has contributed to this record. Be the first one to {contribute_here}.', $language).split('{contribute_here}')}
                {before}<a href={contributeToRecordHref}>{tr('contribute here', $language)}</a>{after}
              {/snippet}
            </ContributionFeed>
          {/key}
        </div>
      {/if}
      </div>
      <footer class="record-id"><span>{`${tr('Record ID', $language)} · `}</span>{record.id}</footer>
    {/if}
  </section>
  </div>
</div>
<style>
  .slaughter-estimate, .processing-estimate { margin: .3rem 0 .5rem; line-height: 1.55; }
  .record-layout {
    --record-action: #faf8f1;
    --record-action-hover: #e8e5db;
    width: min(calc(100% - 2rem), 45rem);
    margin: 1rem auto 2rem;
    container-type: inline-size;
  }
  .public-record {
    --record-padding: clamp(1rem, 4vw, 2.5rem);
    padding: var(--record-padding);
    border: 1px solid var(--line);
    color: var(--ink);
    font: .9375rem/1.5 var(--ui-font);
  }
  .public-record { display: flex; flex-direction: column; }
  .record-layout:not(.example) .public-record { padding-block-start: .65rem; }
  .public-record.paper-surface { container-type: inline-size; }
  .record-layout:not(.embedded, .example) .public-record.paper-surface { min-block-size: calc(100cqi * 297 / 210); }
  .record-navigation {
    --record-action: #0a0a0a;
    --record-action-hover: #242424;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .5rem;
    margin-bottom: .65rem;
  }
  .record-layout.embedded {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-block-size: 0;
    width: 100%;
    margin: 0;
  }
  .map-record-scroll {
    display: block;
    flex: 1;
    min-block-size: 0;
    overflow: auto;
    scrollbar-gutter: stable;
    overscroll-behavior: contain;
    background: var(--page-sunken);
  }
  .embedded .record-navigation {
    --record-action: var(--panel);
    --record-action-hover: var(--panel-hover);
    flex: none;
    min-height: var(--map-search-height, 40px);
    box-sizing: border-box;
    align-items: center;
    gap: .25rem;
    margin: 0;
    padding: .25rem .5rem;
    border-block-end: 1px solid var(--line);
    background: var(--panel);
  }
  .embedded .public-record {
    --record-padding: clamp(.75rem, 3cqi, 1.75rem);
    box-sizing: border-box;
    min-block-size: 100%;
    font-size: .84375rem;
  }
  .embedded .record-title { font-size: clamp(1.35rem, 3.6vw, 1.6875rem); }
  .embedded .record-tabs button { font-size: .9em; }
  .result-steps {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 6.5rem);
    gap: .5rem;
    max-inline-size: 100%;
    margin-inline-start: auto;
  }
  .record-action,
  .public-record :global(.location-preview .preview-link > span),
  .public-record :global(:is(.aphis-reports, .connections) button) {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    gap: .45rem;
    padding: .4rem .75rem;
    border: 1px solid #a29a8a;
    border-radius: .25rem;
    background: var(--record-action);
    color: #24221c;
    font-size: .875rem;
    font-weight: 550;
    text-decoration: none;
  }
  .record-navigation .record-action {
    max-inline-size: 100%;
    border-color: var(--line-strong);
    color: #fff;
    overflow-wrap: anywhere;
  }
  .result-steps .record-action { justify-content: center; text-align: center; }
  .result-steps .record-action[aria-disabled="true"] { opacity: .65; cursor: wait; }
  .embedded .result-steps { grid-auto-columns: minmax(0, 1fr); gap: .2rem; }
  .embedded .record-navigation .record-action {
    min-height: 1.875rem;
    gap: .25rem;
    padding: .2rem .4rem;
    border-color: var(--line);
    color: var(--ink);
    font-size: .75rem;
  }
  .embedded .record-navigation .record-action { border-radius: .35rem; }
  .embedded .record-navigation .record-action svg { width: .75rem; height: .75rem; }
  .compact-icon { display: none; }
  @container (max-width: 35rem) {
    .embedded .record-navigation { padding-inline: .25rem; gap: .125rem; }
    .embedded .record-navigation .compact-action { justify-content: center; width: 1.75rem; padding-inline: 0; }
    .embedded .compact-action .compact-icon { display: block; }
    .embedded .compact-action span { display: none; }
    .embedded .record-navigation .open-full-page { width: auto; padding-inline: .45rem; font-weight: 650; text-align: center; }
    .embedded .open-full-page .compact-icon { display: none; }
    .embedded .open-full-page span { display: inline; }
    .embedded .record-navigation :global(.close-record span) { display: none; }
    .embedded .record-navigation :global(.close-record) { min-inline-size: 2rem; }
  }
  .random-record { grid-auto-columns: max-content; }
  @container (max-width: 32rem) {
    .detached-toolbar {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: stretch;
      gap: .375rem;
    }
    .detached-toolbar .random-record {
      grid-column: 1 / -1;
      grid-auto-columns: minmax(0, 1fr);
      gap: inherit;
      margin: 0;
    }
    .detached-toolbar .record-action {
      justify-content: center;
      min-height: 44px;
      padding-inline: .5rem;
      text-align: center;
    }
  }
  .next-page-error { flex-basis: 100%; font-size: .75rem; }
  .record-action:hover,
  .public-record :global(.location-preview .preview-link:hover > span),
  .public-record :global(:is(.aphis-reports, .connections) button:hover:not(:disabled)) { background: var(--record-action-hover); }
  .public-record :global(:is(.aphis-reports, .connections) button:disabled) { opacity: .65; cursor: default; }
  .tab-action { margin-top: .55rem; }
  .record-action svg { width: 1rem; height: 1rem; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .record-title { margin: 0 0 .25rem; font-size: clamp(1.5rem, 4vw, 1.875rem); font-weight: 650; line-height: 1.2; overflow-wrap: anywhere; }
  .record-id {
    margin-block-start: auto;
    padding-block-start: 1rem;
    color: var(--ink-muted);
    font-size: .75rem;
    text-align: end;
    white-space: nowrap;
    overflow-x: auto;
  }
  .record-copy { cursor: pointer; }
  .waiting-preview { height: 12rem; margin: 1rem 0; background: #202421; }
  .record-locality { margin: .15rem 0 .85rem; font-size: 1rem; }
  .classification-overview { margin: 0 0 1rem; }
  .record-tabs { display: flex; border-bottom: 1px solid var(--line); }
  .record-tabs button { position: relative; min-height: 3rem; padding: .55rem 1.1rem; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--ink-muted); overflow-wrap: anywhere; cursor: pointer; }
  .record-tabs button:not(:last-child)::after {
    content: '';
    position: absolute;
    inset-block: .75rem;
    inset-inline-end: 0;
    width: 1px;
    background: var(--line);
  }
  .record-tabs button:hover { color: var(--ink); }
  .record-tabs button[aria-selected="true"] { border-bottom-color: var(--focus); color: var(--ink); font-weight: 650; }
  .record-tabs button:focus-visible { outline-offset: -3px; }
  .contribution-count { position: relative; white-space: nowrap; font-variant-numeric: lining-nums tabular-nums; }
  .contribution-count.has-contributions::after { content: ''; position: absolute; top: -.2em; right: -.35em; width: .4rem; height: .4rem; border-radius: 50%; background: #c82138; }
  .record-tab-panels { display: grid; grid-template-columns: minmax(0, 1fr); }
  .record-tab-content { grid-area: 1 / 1; align-self: start; min-width: 0; padding-top: .75rem; }
  .record-tab-content.inactive { visibility: hidden; }
  .record-tab-content:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .record-tab-content :global(.aphis-reports), .record-tab-content :global(.connections) { margin: 0; padding: 0; border-top: 0; }
  p { color: var(--ink-secondary); }
  .record-section { padding: .45rem 0 .75rem; }
  .record-section + .record-section, .report-facts { border-top: 1px solid var(--line); margin-top: .35rem; padding-top: .8rem; }
  .record-section :is(h2, h3, h4) { margin: 0 0 .35rem; font-size: .9375rem; font-weight: 650; }
  .codebook-links { display:flex;flex-wrap:wrap;gap:0 1rem;margin:0; }
  .codebook-links a { display:inline-flex;align-items:center;min-height:2.75rem; }
  .record-category { margin: .25rem 0; font-size: .875rem; font-weight: 700; }
  .paper-surface .record-category { color: #111; }
  dl { margin: .25rem 0; }
  dl div { display: grid; grid-template-columns: 9rem minmax(0, 1fr); gap: .75rem; padding: .3rem 0; }
  dt { font-weight: 600; }
  dd { margin: 0; overflow-wrap: anywhere; color: var(--ink-secondary); }
  ul { margin: 0; padding-left: 1.1rem; }
  a { color: var(--link); text-underline-offset: .2em; overflow-wrap: anywhere; }
  .sr-only { position: absolute; width: 1px; height: 1px; clip: rect(0, 0, 0, 0); overflow: hidden; white-space: nowrap; }
  .warning { padding: .75rem; border-left: 3px solid var(--focus); background: var(--panel); color: var(--ink); }
  a:focus-visible, button:focus-visible, .record-title:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  @media (max-width: 40rem) {
    .record-layout { width: calc(100% - 1rem); margin-block: .5rem 1rem; }
  }
  @container (max-width: 40rem) {
    .record-tabs button { flex: 1 1 0; min-width: 0; padding-inline: .3rem; }
    dl div { grid-template-columns: 1fr; gap: .15rem; }
  }
  @container (max-width: 32rem) {
    .record-tabs.many-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .record-tabs.many-tabs button:nth-child(3n)::after { content: none; }
    .record-tabs.four-example-tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .record-tabs.four-example-tabs button:nth-child(3)::after { content: ''; }
    .record-tabs.four-example-tabs button:nth-child(2n)::after { content: none; }
  }
  @container (max-width: 23rem) {
    .record-id span { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  }
  .record-layout.example { width: 100%; margin: 0; }
  .example .public-record { --record-padding: clamp(.85rem, 4cqi, 1.25rem); font-size: .875rem; }
  .example .record-title { font-size: clamp(1.125rem, 4.3cqi, 1.375rem); }
  .example .record-locality { margin: .15rem 0 .55rem; font-size: .875rem; }
  .example .classification-overview { margin-bottom: .7rem; }
  .example :global(.location-preview) { height: 6.5rem; margin: .65rem 0 .25rem; }
  .example .record-tabs button { flex: 1 1 0; min-width: 0; min-height: 2.75rem; padding: .35rem .2rem; font-size: .8125rem; }
  .example .record-tab-content.inactive { display: none; }
  .example .record-tab-content { padding-top: .45rem; }
  .example .record-section { padding-bottom: .25rem; }
</style>
