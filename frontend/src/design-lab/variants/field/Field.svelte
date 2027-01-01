<script lang="ts">
  import MapControlIcon from '../../../map/MapControlIcon.svelte';
  import MapStatusStack from '../../../map/MapStatusStack.svelte';
  import MapTip from '../../../map/MapTip.svelte';
  import { completeMapTip, MAP_TIPS_ENABLED, mapTipsStorageKey, readMapTips, resetMapTips, type MapTipId } from '../../../map/mapTips';
  import { MAP_STATUS_CONTEXT, MAP_STATUS_HOSTED, type MapStatus } from '../../../map/status';
  import { getContext } from 'svelte';
  import { tick, untrack, type Snippet } from "svelte";
  import { get, writable } from "svelte/store";
  import OverlayCloseIcon from '../../../app/OverlayCloseIcon.svelte';
  import MapPinLegend from '../../../features/locations/MapPinLegend.svelte';
  import RecordActionIcon from '../../../features/search/RecordActionIcon.svelte';
  import { DEFAULT_SATELLITE_ZOOM, parseMapStyle, readSatelliteZoom, saveMapStyle, saveSatelliteZoom } from '../../../map/mapStyle';
  import { DEFAULT_TERRAIN_MODE, parseTerrainMode, readTerrainMode, saveTerrainMode } from '../../../map/terrain';
  import type {
    DirectionViewProps,
    LabRecord,
    MapDiagnostics,
    Precision,
    LabFilters,
    MapDisplaySettings,
    MapDisplaySettingsRequest,
    SearchScope,
  } from "../../contract";
  import type { RealPreviewFacet } from "../../../api/RealPreviewRepository";
  import { DEFAULT_LAB_STATE } from "../../contract";
  import type { CandidateFacets } from "../../../api/TestReleaseRepository";
  import MapSurface from "../../components/MapSurface.svelte";
  import { popupSelectionOffset } from '../../components/selectionCamera';
  import MapNavigation from "../../components/MapNavigation.svelte";
  import RecordList from "../../components/RecordList.svelte";
  import MobileSearchSheet from "../../components/MobileSearchSheet.svelte";
  import { type SheetSnap } from "../../components/mobileSheet";
  import type { LayoutTuning } from "../../components/mapDebug";
  import RecordDetail from "../../../app/RecordDetail.svelte";
  import PublicRecord from "../../../app/PublicRecord.svelte";
  import FloatingRecordViewer, { type ViewerFrame } from "./FloatingRecordViewer.svelte";
  import PreviewMasthead from "../../../app/PreviewMasthead.svelte";
  import { encodeMapNavigationHash } from "../../state";
  import type { PlaceSuggestion } from "../../../features/placeSearch/placeSearch";
  import { publicReleaseLabel } from "../../../features/locations/releasePresentation";
  import { sourceDisplayName } from '../../../features/locations/sourcePresentation';
  import { CATEGORY_FILTER_LABELS, type CategoryPresentationKey } from "../../../features/locations/categoryPresentation";
  import { classificationLabel } from "../../../features/locations/classificationSummary";
  import { classificationExplanation, recordActivityLabel } from "../../../features/locations/classificationExplanation";
  import type { Location } from '../../../domain/location';
  import { language, tr } from '../../../app/language';
  import { mapHrefFromParams, parseRoute, serializeRoute } from "../../../app/routeState";
  import { neighboringRecordIds, recordResultBrowse, resultRecordHref } from "../../../app/recordResultBrowse";
  import { canSearchRecords, parseSearch, searchSuggestions, publicSearchSuggestions, searchPlaceTerm, searchPlacePrefix, applySearchSuggestion, stateSearchName, type SearchSuggestion } from "../../../features/search/powerSearch";
  import MobileSearchFilters from '../../../features/search/MobileSearchFilters.svelte';
  import { PUBLIC_SEARCH_PAGE_SIZE } from '../../dataMode';
  import MobileSearchRecords from '../../../features/search/MobileSearchRecords.svelte';
  import { FSIS_FILTER_KEYS, FSIS_FILTER_NAMES, FSIS_FILTER_OPTIONS, writeFsisFilters, type FsisFilterKey } from '../../../features/search/fsisFilters';
  import { recordNamePresentation } from '../../../features/locations/recordNamePresentation';
  import { facilityMapZoom } from '../../../features/locations/locationPreview';
  import { DEFAULT_MAP_DISPLAY_SETTINGS, readMapDisplaySettings, saveMapDisplaySettings } from '../../components/mapDisplaySettings';
  let {
    active = true,
    state: mapState,
    records,
    mapRecords,
    coverageOpen = false,
    mode = "synthetic",
    publicReleaseId = null,
    selectedPublicReleaseId = null,
    publicReleaseIdentity = null,
    publicReleaseManifestIdentity = null,
    publicMapMeta = null,
    onMapFeedMeta,
    onCandidatePreviewLabel,
    dataStatus = "ready",
    dataError = "",
    mapStatus = "idle",
    mapError = "",
    mapTruncated = false,
    mapMatchingIds = null,
    mapMatchesStatus = "idle",
    mapMatchesError = "",
    mapMatchesSearchKey = null,
    onRetryMapMatches,
    onRetrySearch,
    resolvePinSummary,
    restoreOverlapId = null,
    onOverlapRestored,
    selectedPinSummary = null,
    mapDiagnostics,
    onMapTiming,
    detailRecord = null,
    detailStatus = "ready",
    detailError = "",
    nextCursor = null,
    pageLoading = false,
    listRefreshing = false,
    searchRefining = false,
    searchRefinementError = false,
    searchRefinementTimedOut = false,
    searchCountPending = false,
    searchMode,
    onLoadMore,
    onMapReference,
    aggregateMemberRecords = [],
    aggregateNextCursor = null,
    aggregateLoading = false,
    aggregateError = "",
    onLoadMoreAggregate,
    onViewportBounds,
    facets = [],
    facetsStatus = "loading",
    candidateFacets = null,
    candidateTotalCount = null,
    releaseOptions = [],
    onreleasechange,
    onStartupSettled,
    dispatch,
  }: DirectionViewProps & {
    active?: boolean;
    selectedPublicReleaseId?: string | null;
    coverageOpen?: boolean;
    mapDiagnostics?: MapDiagnostics;
    facets?: readonly RealPreviewFacet[];
    facetsStatus?: "loading" | "ready" | "error" | "unauthorized";
    candidateFacets?: CandidateFacets | null;
    candidateTotalCount?: number | null;
    listRefreshing?: boolean;
    releaseOptions?: readonly { id: string; label: string }[];
    onreleasechange?(releaseId: string): void;
    onStartupSettled?: (settled: boolean) => void;
  } = $props();
  const candidatePreviewLabel = writable<string | null>(null);
  const categories = [
    "Poultry",
    "Pig",
    "Dairy",
    "Processing",
    "Laboratory",
    "Aquaculture",
  ];
  const precisions: readonly Precision[] = [
    "exact",
    "source_reported",
    "approximate",
    "city",
    "coarse",
    "unmapped",
  ];
  const mapRows = $derived(mapRecords ?? records);
  const recordPool = $derived([
    ...new Map(
      [...records, ...mapRows, ...aggregateMemberRecords].map((record) => [
        record.id,
        record,
      ]),
    ).values(),
  ]);
  const selected = $derived(
    (detailRecord?.id === mapState.selectedId ? detailRecord : null) ??
      recordPool.find((record) => record.id === mapState.selectedId) ??
      null,
  );
  const publicMap = $derived(mode === 'public-release');
  const popupId = $derived(mapState.selectedId);
  const popupLocation = $derived(publicMap && selected?.id === mapState.selectedId && selected?.longitude != null && selected.latitude != null
      ? { longitude: selected.longitude, latitude: selected.latitude } : null);
  const popupRecord = $derived(selected?.id === mapState.selectedId && selected ? {
    name: selected.name, nameProvided: selected.nameProvided, categoryKey: selected.taxonomy?.displayCategory ?? selected.category,
    locality: selected.locality, country: selected.country, activityLabel: recordActivityLabel(selected),
  } : selectedPinSummary?.id === mapState.selectedId ? selectedPinSummary.label : null);
  const popupError = $derived(detailStatus === 'error' || detailStatus === 'unauthorized');
  const popupDescription = $derived.by(() => {
    return selected ? classificationExplanation(selected, label => tr(label, $language), $language).text : null;
  });
  const popupLocality = $derived.by(() => {
    const locality = popupRecord?.locality?.trim();
    const country = popupRecord?.country && countryName(popupRecord.country);
    return [locality !== popupRecord?.country && locality !== country ? locality : '', country].filter(Boolean).join(', ');
  });
  let overlapOpen = $state(false);
  let popupAnchor = $state<{ x: number; y: number } | null>(null);
  let resultsBounds = $state<{ right: number; bottom: number } | null>(null);
  let mapSummary = $state<HTMLElement>();
  let popupNaturalHeight = $state(240);
  let mapWidth = $state(0);
  const workspaceHeight = writable(0);
  // Short landscape views have room for two columns but little room to stack them.
  const shortMapLayout = $derived(mapWidth >= 480 && mapWidth <= 720 && $workspaceHeight < 360);
  const popupWidth = $derived(shortMapLayout ? Math.min(272, mapWidth - 264) : 272);
  const popupInset = $derived(Math.min(12 + popupWidth / 2, mapWidth / 2));
  const popupLeft = $derived(popupAnchor ? Math.max(popupInset, Math.min(mapWidth - popupInset, popupAnchor.x)) : mapWidth / 2);
  const popupSearchEnd = $derived.by(() => searchExpanded && resultsBounds &&
    popupLeft - popupWidth / 2 < resultsBounds.right + 8 ? resultsBounds.bottom + 8 : 8);
  const popupSpaceAbove = $derived(popupAnchor ? popupAnchor.y - 44 - popupSearchEnd : 0);
  const popupSpaceBelow = $derived(popupAnchor ? $workspaceHeight - popupAnchor.y - 24 : 0);
  const popupBelow = $derived(Boolean(popupAnchor && popupSearchEnd > 8 &&
    popupAnchor.y + 12 >= popupSearchEnd && popupSpaceAbove < 192 && popupSpaceBelow > popupSpaceAbove));
  const popupTop = $derived(popupAnchor ? popupAnchor.y + (popupBelow ? 12 : -44) : null);
  const popupMaxHeight = $derived(popupBelow ? popupSpaceBelow : popupSpaceAbove);
  const popupFocusOffset = $derived(popupSelectionOffset($workspaceHeight, Math.max(76, popupSearchEnd), popupNaturalHeight));
  const popupVisible = $derived(Boolean(popupAnchor || (selected?.id === popupId && selected?.latitude === null && selected?.longitude === null)));
  const mapStyle = $derived(mapState.mapStyle ?? (mapState.basemap === 'satellite' ? 'satellite' : 'automatic'));
  const automaticBasemap = $derived(publicMap && mapStyle === 'automatic');
  let satelliteZoom = $state(readSatelliteZoom());
  let terrainMode = $state(readTerrainMode());
  const facilityPageHref = $derived(selected ? serializeRoute({
    kind: 'record', facilityId: selected.id,
    ...(mode === 'public-release' ? { profile: 'official', ...(publicReleaseId ? { releaseId: publicReleaseId } : {}) } : {}),
  }) : null);
  const aggregateRecords = $derived(
    mapState.aggregateMemberIds === null
      ? records
      : recordPool.filter((record) =>
          mapState.aggregateMemberIds!.includes(record.id),
        ),
  );
  const aggregateOpen = $derived(mapState.aggregateMemberIds !== null);
  const aggregateRequestedCount = $derived(
    mapState.aggregateMemberIds?.length ?? 0,
  );
  const aggregateContext = $derived(aggregateContextFor(aggregateRecords));
  const mapped = $derived(
    mapRows.filter(
      (record) => record.latitude !== null && record.longitude !== null,
    ),
  );
  const resultCount = $derived(aggregateRecords.length);
  let fitResultsRequest = $state(0);
  const workspaceOpen = $derived(mapState.listOpen || Boolean(mapState.selectedId) || aggregateOpen);
  let fieldElement = $state<HTMLElement>();
  const searchInputElement = () => fieldElement?.querySelector<HTMLInputElement>('#field-search');
  const railWidth = writable<number | null>(null);
  const layoutTuning = writable<LayoutTuning>({ panelWidthPercent: 100 / 3, rowPadding: 16, typeScale: 1, mobileSheetPercent: 60, mobileExpandedPercent: 90 });
  const sheetHeight = writable(56);
  const detailMapPreview = writable(false);
  const mobileLayout = writable(false);
  let phoneSearchOpen = $state(false);
  const statusTracker = getContext<MapStatus | undefined>(MAP_STATUS_CONTEXT);
  const hostedStatus = getContext<boolean | undefined>(MAP_STATUS_HOSTED) ?? false;
  const loadingNotice = statusTracker?.loadingNotice ?? writable(null), warningNotice = statusTracker?.warningNotice ?? writable(null);
  let recordDrawer = $state<(NonNullable<ReturnType<typeof resultBrowseContext>> & { id: string; searchKey: string }) | null>(null);
  let legendOpen = $state(false);
  let headerMenuOpen = $state(false);
  let completedTips = $state.raw(MAP_TIPS_ENABLED ? readMapTips() : new Set<MapTipId>());
  let tipPinAnchor = $state<{ x: number; y: number } | null>(null);
  let offeredTip = $state<MapTipId | null>(null);
  function finishTip(tip: MapTipId) {
    if (MAP_TIPS_ENABLED && publicMap && !completedTips.has(tip)) completedTips = completeMapTip(tip, completedTips);
  }
  function syncTipPreference(event: StorageEvent) {
    if (event.key === mapTipsStorageKey) completedTips = readMapTips();
  }
  function resetTips() {
    completedTips = resetMapTips();
  }
  function dismissTip(tip: MapTipId, event: MouseEvent) {
    finishTip(tip);
    if (event.detail !== 0) return;
    const selectors: Record<MapTipId, string> = {
      search: '.search-toggle', pin: '.maplibregl-canvas', filters: '.public-filter-button',
      'result-location': '.show-on-map', 'record-preview': '.full-record',
      'full-record': '.summary-record-link', legend: '.legend-trigger',
    };
    const scope = phoneSearchOpen ? fieldElement?.querySelector('.phone-search') : fieldElement;
    scope?.querySelector<HTMLElement>(selectors[tip])?.focus({ preventScroll: true });
  }
  let legendTrigger = $state<HTMLButtonElement>();
  let legendClose = $state<HTMLButtonElement>();
  const searchExpanded = $derived(phoneSearchOpen || (!overlapOpen && (publicMap ? mapState.listOpen : workspaceOpen && !mapState.selectedId)));
  const resultsHidden = $derived(publicMap ? !mapState.listOpen : Boolean(mapState.selectedId) || !workspaceOpen);
  const searchWidthPercent = $derived($layoutTuning.panelWidthPercent);
  const searchDockWidth = $derived(publicMap ? Math.min(368, Math.max(0, mapWidth - (shortMapLayout ? popupWidth + 48 : 24)))
    : Math.min(Math.max(448, $railWidth ?? mapWidth * searchWidthPercent / 100), mapWidth));
  const stackSearchPopup = $derived(mapWidth < searchDockWidth + popupWidth + 36);
  let recordPanel = $state<HTMLElement>();
  let recordViewerFrame = $state<ViewerFrame>();
  let recordOpener: HTMLAnchorElement | null = null;
  const drawerResultIndex = $derived(recordDrawer?.ids.indexOf(recordDrawer.id) ?? -1);
  let drawerPageRequest = $state<symbol | null>(null);
  let drawerPageError = $state(false);
  $effect(() => {
    if (recordDrawer && (!active || recordDrawer.releaseIdentity !== publicReleaseIdentity || mapState.selectedId)) clearRecordPanel();
  });
  let visualViewport = $state({ top: 0, height: 0 });
  // Only the search overlay follows the keyboard. Keep the underlying map's
  // canvas size until the keyboard finishes closing, including after blur.
  let searchMapViewport = $state.raw<{ width: number; height: number; workspace: number } | undefined>();
  const resultsSheetSnap = writable<SheetSnap>('middle');
  const detailSheetSnap = writable<SheetSnap>('middle');
  const mobileFiltersOpen = writable(false);
  let filterResultsScrollTop = 0;
  $effect(() => {
    if (!active && get(mobileFiltersOpen)) mobileFiltersOpen.set(false);
  });
  let previousResultsOpen = $state(false);
  const detailCollapsed = $derived((publicMap && Boolean(mapState.selectedId)) || $detailMapPreview || ($mobileLayout && Boolean(mapState.selectedId) && $detailSheetSnap === 'collapsed'));
  const showingDetail = $derived(Boolean(mapState.selectedId) && !detailCollapsed);
  function measureWorkspace(node: HTMLDivElement) {
    const measure = () => {
      mapWidth = node.clientWidth;
      mobileLayout.set(matchMedia('(max-width:40rem)').matches);
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      if (visualViewport.top !== top || visualViewport.height !== height) visualViewport = { top, height };
      const available = Math.max(0, top + height - node.getBoundingClientRect().top);
      if (searchMapViewport && (window.innerWidth !== searchMapViewport.width
        || !phoneSearchOpen && height >= searchMapViewport.height - 1)) searchMapViewport = undefined;
      // Before the keyboard arrives, still settle fonts/header layout normally.
      if (searchMapViewport && height >= searchMapViewport.height - 1) searchMapViewport.workspace = available;
      workspaceHeight.set(searchMapViewport?.workspace ?? available);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    let disposed = false;
    void tick().then(() => {
      if (disposed) return;
      // Svelte actions run before sibling insertion is complete.
      if (node.previousElementSibling) observer.observe(node.previousElementSibling);
      measure();
    });
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', measure);
    measure();
    return { destroy() { disposed = true; observer.disconnect(); window.removeEventListener('resize', measure); window.visualViewport?.removeEventListener('resize', measure); window.visualViewport?.removeEventListener('scroll', measure); } };
  }
  function measureResults(node: HTMLElement) {
    const workspace = node.closest('.workspace');
    if (!workspace) return;
    const measure = () => {
      if (!node.offsetHeight) { resultsBounds = null; return; }
      const bounds = node.getBoundingClientRect();
      const frame = workspace.getBoundingClientRect();
      resultsBounds = { right: bounds.right - frame.left, bottom: bounds.bottom - frame.top };
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(workspace);
    measure();
    return { destroy: () => observer.disconnect() };
  }
  function measurePopup(node: HTMLElement) {
    const measure = () => { popupNaturalHeight = node.scrollHeight + 2; };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return { destroy: () => observer.disconnect() };
  }
  function fitFilterViewport(node: HTMLDivElement) {
    let frame = 0;
    const disclosure = node.closest('details');
    const measure = () => {
      frame = 0;
      if (!disclosure?.open) return;
      const viewportBottom = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
      const bottom = Math.min(viewportBottom, sheet?.getBoundingClientRect().bottom ?? viewportBottom);
      node.style.setProperty('--filter-available-height', `${Math.max(0, bottom - node.getBoundingClientRect().top)}px`);
    };
    const schedule = () => { if (frame) cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    const workspace = node.closest('.workspace');
    const map = workspace?.querySelector('.map-stage');
    const search = node.closest('.search-tools');
    const sheet = node.closest('.results');
    if (map) observer.observe(map);
    if (search) observer.observe(search);
    if (sheet) observer.observe(sheet);
    disclosure?.addEventListener('toggle', schedule);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    schedule();
    return { destroy() { if (frame) cancelAnimationFrame(frame); observer.disconnect(); disclosure?.removeEventListener('toggle', schedule); window.removeEventListener('resize', schedule); window.visualViewport?.removeEventListener('resize', schedule); window.visualViewport?.removeEventListener('scroll', schedule); } };
  }
  function updateLayoutTuning(value: LayoutTuning) {
    layoutTuning.set({
      panelWidthPercent: Math.max(25, Math.min(55, value.panelWidthPercent)),
      rowPadding: Math.max(10, Math.min(22, value.rowPadding)),
      typeScale: Math.max(.9, Math.min(1.15, value.typeScale)),
      mobileSheetPercent: Math.max(35, Math.min(65, value.mobileSheetPercent ?? 60)),
      mobileExpandedPercent: Math.max(75, Math.min(95, value.mobileExpandedPercent ?? 90)),
    });
    railWidth.set(null);
  }
  function resetLayoutTuning() {
    layoutTuning.set({ panelWidthPercent: 100 / 3, rowPadding: 16, typeScale: 1, mobileSheetPercent: 60, mobileExpandedPercent: 90 });
    railWidth.set(null);
  }
  function boundedRailWidth(width: number) {
    const available = Math.max(0, mapWidth - 48);
    const minimum = Math.min(448, available);
    const searchMaximum = available * .55;
    const maximum = Math.max(minimum, Math.floor(searchMaximum));
    return Math.max(minimum, Math.min(maximum, width));
  }
  function resizeRail(event: PointerEvent) {
    const startX = event.clientX;
    const startWidth = event.currentTarget instanceof HTMLElement ? event.currentTarget.closest('.results')?.getBoundingClientRect().width ?? 448 : 448;
    const resize = (move: PointerEvent) => { railWidth.set(boundedRailWidth(startWidth + move.clientX - startX)); };
    const stop = () => { window.removeEventListener('pointermove', resize); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', resize); window.addEventListener('pointerup', stop, { once: true });
  }
  function resizeRailKey(event: KeyboardEvent) {
    const width = event.key === 'ArrowRight' ? searchDockWidth + 24
      : event.key === 'ArrowLeft' ? searchDockWidth - 24
      : event.key === 'Home' ? 448
      : event.key === 'End' ? mapWidth : null;
    if (width === null) return;
    event.preventDefault();
    railWidth.set(boundedRailWidth(width));
  }
  const activeFilters = $derived(
    (mapState.query.trim() ? 1 : 0) +
    (mapState.sourceId ? 1 : 0) +
    (mapState.searchScope ? 1 : 0) +
    mapState.filters.categories.length + mapState.filters.precisions.length + mapState.filters.countries.length + mapState.filters.sources.length + mapState.filters.activities.length,
  );
  function toggleCandidateFilter(field: 'countries' | 'sources' | 'categories' | 'activities', value: string, checked: boolean) {
    const current = mapState.filters[field];
    dispatch({ type: 'filters', value: { ...mapState.filters, [field]: checked ? [...new Set([...current, value])] : current.filter(item => item !== value) } });
    dispatch({ type: 'results' });
  }
  const precisionLabel = (record: LabRecord) =>
    mode === "real-preview"
      ? record.sourceId === 'us.fsis' && record.coordinatePrecision === 'source-provided'
        ? 'Source-provided coordinates'
        : record.precision === "city"
        ? "Approximate city location · not a facility point"
        : record.precision === "exact"
          ? "Numeric source coordinate · pending review"
          : record.precision === "approximate" &&
              record.coordinatePrecision === "source-precision-unknown"
            ? "Approximate source coordinate · precision unknown"
            : record.precision === "approximate"
              ? "Approximate source coordinate · pending review"
              : record.precision === "coarse"
                ? "City or postal · no approved map geometry"
                : "Unmapped · list only"
      : record.precision === 'source_reported' ? 'Source-provided coordinates'
        : record.precision === 'approximate' ? 'Approximate location · not an exact facility point'
          : record.precision === 'exact' ? 'Exact location shown from an approved source coordinate'
            : `${record.precision} precision`;
  function category(value: string, checked: boolean) {
    dispatch({
      type: "filters",
      value: {
        ...mapState.filters,
        categories: checked
          ? [...mapState.filters.categories, value]
          : mapState.filters.categories.filter((item) => item !== value),
      },
    });
    dispatch({ type: 'results' });
  }
  function precision(value: Precision, checked: boolean) {
    dispatch({
      type: "filters",
      value: {
        ...mapState.filters,
        precisions: checked
          ? [...mapState.filters.precisions, value]
          : mapState.filters.precisions.filter((item) => item !== value),
      },
    });
    dispatch({ type: 'results' });
  }
  const sources = $derived(
    [...new Set(facets.map((facet) => facet.sourceId))].sort(),
  );
  let selectionOrigin: HTMLElement | null = null;
  let selectionOriginRecordId: string | null = null;
  const searchToggle = writable<HTMLButtonElement | undefined>(undefined);
  const debugOpen = writable(false);
  let debugPanel = $state<Snippet<[() => void]>>();
  function receiveDebugPanel(panel: Snippet<[() => void]> | undefined) {
    debugPanel = panel;
    if (!panel) debugOpen.set(false);
  }
  const initialSelectedId = (() => {
    if (typeof location === "undefined") return null;
    const route = new URLSearchParams(location.hash.split("?")[1] ?? "");
    return route.get("focus") === "selected" ? route.get("selected") : null;
  })();
  let initialSelectionFlightHandled = false;
  const placeSuggestions = writable<readonly PlaceSuggestion[]>([]);
  const placesExpanded = writable(false);
  let searchDraft = $state('');
  let composingSearch = $state(false);
  let shortQuery = $state(false);
  let searchFocused = $state(false);
  type SearchBasis = { filters: LabFilters; searchScope: SearchScope };
  let automaticSearch = $state<{ text: string; key: string; basis: SearchBasis } | null>(null);
  const selectionKey = (query: string, filters: LabFilters, scope: SearchScope) =>
    JSON.stringify([query, mapState.sourceId, filters, scope]);
  const currentAutomaticSearch = $derived(automaticSearch?.key === selectionKey(mapState.query, mapState.filters, mapState.searchScope)
    ? automaticSearch : null);
  const committedInput = $derived(currentAutomaticSearch?.text ?? mapState.query);
  const pendingTextSearch = $derived(searchDraft.trim() !== committedInput && canSearchRecords(searchDraft));
  $effect(() => { searchDraft = committedInput; });
  $effect(() => {
    if (!active || !$mobileLayout) phoneSearchOpen = false;
  });
  const jumpTarget = writable<{
    id: number;
    longitude: number;
    latitude: number;
    zoom?: number | undefined;
    offset?: [number, number] | undefined;
  } | null>(null);
  let jumpSequence = 0;
  const mapCameraPitch = writable(0);
  const mapControlsReady = writable(false);
  const mapDisplaySettings = writable<MapDisplaySettings>(readMapDisplaySettings());
  const displaySettingsRequest = writable<MapDisplaySettingsRequest | null>(null);
  let displayRequestSequence = 0;
  function changeMapDisplay(patch: Partial<MapDisplaySettings>) {
    saveMapDisplaySettings(patch);
    displaySettingsRequest.set({ id:++displayRequestSequence, patch });
  }
  function resetMapSettings() {
    changeMapDisplay(DEFAULT_MAP_DISPLAY_SETTINGS);
    terrainMode = DEFAULT_TERRAIN_MODE;
    saveTerrainMode(terrainMode);
    if (!publicMap) return;
    satelliteZoom = DEFAULT_SATELLITE_ZOOM;
    saveSatelliteZoom(satelliteZoom);
    saveMapStyle('automatic');
    dispatch({ type: 'map-style', value: 'automatic' });
  }
  function receiveMapDisplaySettings(snapshot: MapDisplaySettings) {
    mapDisplaySettings.set(snapshot);
  }
  let cameraRequestSequence = 0;
  const cameraViewRequest = writable<{ id: number; enable3d: boolean } | null>(null);
  function toggleMapCameraView() {
    cameraViewRequest.set({ id: ++cameraRequestSequence, enable3d: $mapCameraPitch <= 0.5 });
  }
  let placeSearchGeneration = 0;
  let placeSearchModule: Promise<typeof import("../../../features/placeSearch/placeSearch")> | undefined;
  // The gazetteer is lazy and local: typing a place never contacts a geocoder.
  $effect(() => {
    const query = (publicMap && (searchFocused || phoneSearchOpen) ? searchDraft : committedInput).trim();
    placesExpanded.set(false);
    placeSuggestions.set([]);
    if (!active || (!publicMap && !mapState.listOpen) || query.length < 2 || aggregateOpen) {
      placeSuggestions.set([]);
      return;
    }
    const generation = ++placeSearchGeneration;
    placeSearchModule ??= import("../../../features/placeSearch/placeSearch");
    void placeSearchModule.then(({ searchPlaces }) => {
      if (generation === placeSearchGeneration) {
        placeSuggestions.set(publicMap ? searchPlaces(searchPlaceTerm(query), 2) : searchPlaces(query, 5));
      }
    }).catch(() => {
      if (generation === placeSearchGeneration) placeSuggestions.set([]);
    });
    return () => { placeSearchGeneration++; };
  });
  let hadSelection = false;
  let activeSelectionId: string | null = null;
  let pendingRailFocusId: string | null = null;
  function selectionSheetSnap(): SheetSnap {
    const expanded = hadSelection && mapState.selectedId
      ? !get(detailMapPreview) && get(detailSheetSnap) === 'expanded'
      : mapState.listOpen && get(resultsSheetSnap) === 'expanded';
    return expanded ? 'expanded' : 'middle';
  }
  $effect(() => {
    if (mapState.selectedId) {
      if (activeSelectionId !== mapState.selectedId) {
        detailSheetSnap.set(selectionSheetSnap());
        detailMapPreview.set(false);
        activeSelectionId = mapState.selectedId;
        pendingRailFocusId = mapState.selectedId;
      }
      hadSelection = true;
      // A Forward navigation can restore the dossier without calling
      // selectRecord again. Keep its row as the dismissal fallback.
      selectionOriginRecordId ??= mapState.selectedId;
      // Wait for evidence loading to finish: the loading and ready rails are
      // separate branches, so focusing the loading close button would leave
      // focus on BODY when that branch is replaced.
      if (pendingRailFocusId === mapState.selectedId && (publicMap ? !overlapOpen && (popupRecord || popupError) : detailStatus !== "loading")) {
        const id = mapState.selectedId;
        void tick().then(() => {
          if (mapState.selectedId === id) {
            const close = publicMap ? mapSummary : document.querySelector<HTMLButtonElement>(".dossier-header .detail-close");
            if (close) {
              close.focus({ preventScroll: true });
              pendingRailFocusId = null;
            }
          }
        });
      }
    } else if (hadSelection) {
      hadSelection = false;
      activeSelectionId = null;
      pendingRailFocusId = null;
      void tick().then(() => {
        const restoredRow = selectionOriginRecordId
          ? [...document.querySelectorAll<HTMLElement>("[data-record-id]")]
              .find((item) => item.dataset.recordId === selectionOriginRecordId && item.getClientRects().length)
          : null;
        const restoredRecord = restoredRow?.matches('a, button') ? restoredRow : restoredRow?.querySelector<HTMLElement>('button, a');
        const target = selectionOrigin?.isConnected && selectionOrigin.getClientRects().length
          ? selectionOrigin
          : restoredRecord ?? (publicMap ? $searchToggle : matchMedia('(max-width:40rem)').matches ? document.querySelector<HTMLButtonElement>('.mobile-sheet-handle') : $searchToggle);
        const focused = document.activeElement;
        const editingSearch = focused instanceof HTMLElement && focused.isConnected && focused.closest('.search-tools');
        if (!editingSearch) target?.focus();
        selectionOrigin = null;
        selectionOriginRecordId = null;
      });
    }
  });
  let listContent = $state<HTMLDivElement>();
  let phoneResults = $state<HTMLElement>();
  let resultSelection = $state<{ id: string; phoneSearch: boolean; scrollTop: number } | null>(null);
  function selectMapPin(id: string) {
    finishTip('pin');
    selectRecord(id);
  }
  function selectRecord(id: string, keepResults = false) {
    clearRecordPanel();
    resultSelection = null;
    if (!mapState.selectedId) previousResultsOpen = mapState.listOpen || aggregateOpen;
    detailSheetSnap.set(selectionSheetSnap());
    detailMapPreview.set(false);
    autocompleteOpen.set(false);
    mobileFiltersOpen.set(false);
    selectionOrigin = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
    selectionOriginRecordId = selectionOrigin?.closest<HTMLElement>('[data-record-id]')?.dataset.recordId ?? null;
    dispatch({ type: "select", value: id, ...(publicMap ? { listOpen: keepResults } : {}) });
  }
  function jumpToLocation(longitude: number, latitude: number, zoom?: number, offset?: [number, number]) {
    jumpTarget.set({ id: ++jumpSequence, longitude, latitude, zoom, offset });
  }
  async function jumpBesideResults(id: string, longitude: number, latitude: number, precision?: string) {
    await tick();
    if (!active || mapState.selectedId !== id) return;
    const stage = fieldElement?.querySelector('.map-stage');
    const height = stage?.clientHeight ?? $workspaceHeight;
    const results = fieldElement?.querySelector('.results:not(.rail-collapsed)');
    const resultsBottom = stage && results ? results.getBoundingClientRect().bottom - stage.getBoundingClientRect().top : 0;
    const offset: [number, number] = [
      stackSearchPopup ? 0 : Math.max(0, Math.round(searchDockWidth + popupWidth / 2 + 28 - mapWidth / 2)),
      stackSearchPopup ? Math.round(Math.max(resultsBottom + 48, height * .45) - height / 2)
        : shortMapLayout ? Math.round(height * .33) : 0,
    ];
    jumpToLocation(longitude, latitude, facilityMapZoom(precision), offset[0] || offset[1] ? offset : undefined);
  }
  $effect(() => {
    if (!active || initialSelectionFlightHandled || !initialSelectedId || detailStatus !== "ready" || detailRecord?.id !== initialSelectedId) return;
    initialSelectionFlightHandled = true;
    if (detailRecord.latitude != null && detailRecord.longitude != null) {
      jumpToLocation(detailRecord.longitude, detailRecord.latitude, facilityMapZoom(detailRecord.precision));
    }
  });
  function selectSearchRecord(id: string, fromPhone = false, scrollTop = listContent?.scrollTop ?? 0) {
    finishTip('result-location');
    if (searchFocused) searchInputElement()?.blur();
    const record = recordPool.find((item) => item.id === id);
    selectRecord(id, true);
    if (record?.latitude !== null && record?.longitude !== null &&
        record?.latitude !== undefined && record?.longitude !== undefined) {
      if (publicMap) void jumpBesideResults(id, record.longitude, record.latitude, record.precision);
      else jumpToLocation(record.longitude, record.latitude, facilityMapZoom(record.precision));
    }
    resultSelection = { id, phoneSearch: fromPhone, scrollTop };
    if (fromPhone) void tick().then(() => { if (listContent) listContent.scrollTop = scrollTop; });
  }
  function selectPlace(place: PlaceSuggestion) {
    // Natural Earth supplies a city-centre navigation point, not a facility.
    jumpToLocation(place.longitude, place.latitude);
    if (publicMap) {
      autocompleteOpen.set(false);
      searchDraft = mapState.query;
      searchInputElement()?.blur();
    }
    // Keep the drawer in the hit-test tree until this pointer click finishes.
    if (!publicMap) setTimeout(() => dispatch({ type: "list", value: false }), 0);
  }
  function dismissSelection() {
    detailMapPreview.set(false);
    if (publicMap) {
      dispatch({ type: mapState.listOpen || previousResultsOpen ? 'results' : 'close-workspace' });
      return;
    }
    dispatch({ type: "results" });
    if (!previousResultsOpen) dispatch({ type: 'list', value:false });
  }
  function changeMobileSheet(next: SheetSnap) {
    if($mobileFiltersOpen) mobileFiltersOpen.set(false);
    if (mapState.selectedId) {
      detailMapPreview.set(false);
      detailSheetSnap.set(next);
    } else if (next === 'collapsed') collapseMobileSearch();
    else { resultsSheetSnap.set(next); dispatch({ type:'list', value:true }); }
  }
  function openMobileSearch() {
    if ($detailMapPreview && mapState.selectedId) {
      detailMapPreview.set(false);
      detailSheetSnap.set('middle');
      void tick().then(() => document.querySelector<HTMLButtonElement>('.dossier .detail-close')?.focus());
      return;
    }
    if (!mapState.listOpen) resultsSheetSnap.set('middle');
    dispatch({ type: 'list', value: true });
  }
  function openSearchResults() {
    mobileFiltersOpen.set(false);
    const expanded = mapState.selectedId ? get(detailSheetSnap) === 'expanded' : mapState.listOpen && get(resultsSheetSnap) === 'expanded';
    resultsSheetSnap.set(expanded ? 'expanded' : 'middle');
    detailMapPreview.set(false);
    dispatch({type:'results'});
  }
  function collapseMobileSearch() {
    autocompleteOpen.set(false);
    if ($filterDisclosure) $filterDisclosure.open = false;
    dispatch({ type: 'list', value: false });
  }
  async function showSelectedOnMap() {
    if (!selected || selected.latitude === null || selected.longitude === null) return;
    const record = selected;
    detailMapPreview.set(true);
    detailSheetSnap.set('collapsed');
    await tick();
    document.querySelector<HTMLButtonElement>(matchMedia('(max-width:40rem)').matches ? '.mobile-sheet-handle' : '.search-toggle')?.focus({ preventScroll: true });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (mapState.selectedId === record.id && record.longitude !== null && record.latitude !== null) {
        jumpToLocation(record.longitude, record.latitude, facilityMapZoom(record.precision));
      }
    }));
  }
  function aggregateContextFor(items: readonly LabRecord[]) {
    const mostFrequent = (values: readonly string[]) => {
      const counts = new Map<string, number>();
      for (const value of values) {
        if (value.trim()) counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      return (
        [...counts].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
        )[0]?.[0] ?? null
      );
    };
    const locality = mostFrequent(items.map((item) => item.locality));
    const country = mostFrequent(items.map((item) => item.country));
    const sources = [
      ...new Set(
        items.flatMap((item) => (item.sourceId ? [item.sourceId] : [])),
      ),
    ].sort();
    const precision = new Set(items.map((item) => item.precision));
    const treatment =
      precision.size === 1 && precision.has("city")
        ? "Administrative city reference · approximate, not a facility point"
        : precision.size === 1 && precision.has("coarse")
          ? "Coarse area reference · no approved facility geometry"
          : "Approximate location reference · not a facility pin";
    return {
      locality,
      place:
        [locality, country].filter(Boolean).join(", ") ||
        "Approximate area reference",
      treatment,
      sourceText:
        sources.length === 0
          ? "Source context unavailable"
          : sources.length === 1
            ? sources[0]
            : `${sources.length} source feeds`,
    };
  }
  function closeOverlay() {
    if (mapState.selectedId) {
      dismissSelection();
      return;
    }
    if (aggregateOpen) {
      dispatch({ type: "aggregate", value: null });
      return;
    }
    if (mapState.listOpen) dispatch({ type: "list", value: false });
  }
  function onKeydown(event: KeyboardEvent) {
    if (!active || event.defaultPrevented) return;
    if (document.querySelector('#shared-language-menu, #shared-tools-menu')) return;
    if (event.key === 'Escape' && legendOpen && !phoneSearchOpen) {
      event.preventDefault();
      toggleLegend();
      return;
    }
    if(event.key==='Escape'&&$mobileFiltersOpen){event.preventDefault();closeMobileFilters();return;}
    if($mobileFiltersOpen)return;
    const target = event.target;
    const editing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    if (recordDrawer && event.key === 'Escape' && !phoneSearchOpen
      && (!searchExpanded || (target instanceof Node && recordPanel?.contains(target)))) {
      if (editing || event.isComposing) return;
      event.preventDefault();
      closeRecordPanel();
      return;
    }
    if (event.key === "/" && !editing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!publicMap) openMobileSearch();
      void tick().then(() => searchInputElement()?.focus());
      return;
    }
    if (event.key === 'Escape' && phoneSearchOpen) {
      event.preventDefault();
      closePublicSearch();
      return;
    }
    if (event.key === "Escape" && $autocompleteOpen) {
      event.preventDefault(); autocompleteOpen.set(false); return;
    }
    if (event.key === "Escape" && $filterDisclosure?.open) {
      event.preventDefault();
      if ($filterDisclosure) { $filterDisclosure.open = false; $filterDisclosure.querySelector('summary')?.focus(); }
      return;
    }
    if (event.key === 'Escape' && $debugOpen) return;
    if (event.key === "Escape" && (mapState.selectedId || aggregateOpen || mapState.listOpen)) {
      event.preventDefault();
      if (publicMap && mapState.selectedId) dismissSelection();
      else if (publicMap && searchExpanded) closePublicSearch();
      else closeOverlay();
    }
  }
  function browseAggregate() {
    if (!aggregateContext.locality) return;
    dispatch({ type: "aggregate", value: null });
    dispatch({ type: "query", value: aggregateContext.locality });
    dispatch({ type: "list", value: true });
  }
  const databaseHref = $derived(
    (() => {
      const q = new URLSearchParams();
      const viewport = mapState.viewport;
      if (mode === "real-preview" || mode === "candidate-preview") q.set("f1a", "field");
      if (mode === "public-release" && selectedPublicReleaseId) q.set("release_id", selectedPublicReleaseId);
      if (mapState.sourceId) q.set("source", mapState.sourceId);
      for (const value of mapState.filters.categories) q.append('category', value);
      for (const value of mapState.filters.precisions) q.append('precision', value);
      for (const value of mapState.filters.countries) q.append('country', value);
      for (const value of mapState.filters.sources) q.append('source_filter', value);
      for (const value of mapState.filters.activities) q.append('activity', value);
      writeFsisFilters(q, mapState.filters.fsis);
      if (mapState.searchScope) q.set('us_state', mapState.searchScope.code);
      if (mapState.selectedId) q.set("selected", mapState.selectedId);
      q.set("lat", String(viewport.centerLat));
      q.set("lon", String(viewport.centerLon));
      q.set("z", String(viewport.zoom));
      if (viewport.pitch) q.set("pitch", String(viewport.pitch));
      if (viewport.bearing) q.set("bearing", String(viewport.bearing));
      if (!mapState.listOpen) q.set("list", "closed");
      if (publicMap && mapState.mapStyle) q.set("basemap", mapState.mapStyle);
      else if (mapState.basemap !== "vector") q.set("basemap", mapState.basemap);
      return `#/database?${q}`;
    })(),
  );
  const mapHref = $derived(encodeMapNavigationHash(databaseHref, mode === "public-release" ? undefined : mapState.scenario));
  const copyMapHref = $derived.by(() => {
    if (!publicMap) return undefined;
    const params = new URLSearchParams(mapHref.split('?')[1]);
    params.set('basemap', mapStyle);
    if (mapState.listOpen) params.set('list', 'open');
    return mapHrefFromParams(params, publicReleaseId ?? undefined, mapState.selectedId ?? undefined);
  });
  const searchResultsMapHref = $derived.by(() => {
    const params = new URLSearchParams(mapHref.split('?')[1]);
    params.delete('overlap');
    params.set('list', 'open');
    return mapHrefFromParams(params, publicReleaseId ?? undefined);
  });
  const canBrowseResults = $derived(publicMap && Boolean(publicReleaseId && publicReleaseIdentity) && dataStatus === "ready" && !listRefreshing);
  const browseSearchKey = $derived(JSON.stringify([mapState.query, mapState.sourceId, mapState.filters, mapState.searchScope]));
  let phoneRecordLimit = $state(PUBLIC_SEARCH_PAGE_SIZE);
  $effect(() => { void browseSearchKey; phoneRecordLimit = PUBLIC_SEARCH_PAGE_SIZE; });
  const phoneRecords = $derived(records.slice(0, phoneRecordLimit));
  const canOfferTips = $derived(MAP_TIPS_ENABLED && active && publicMap && !!publicReleaseIdentity && !headerMenuOpen &&
    !legendOpen && !recordDrawer && !overlapOpen && !aggregateOpen && !shortQuery);
  const canFindTipPin = $derived(canOfferTips && $mapControlsReady && !searchExpanded && !popupId
    && completedTips.has('legend') && completedTips.has('search') && !completedTips.has('pin'));
  const nextTip = $derived.by((): MapTipId | null => {
    if (!canOfferTips || $mobileFiltersOpen) return null;
    if (!completedTips.has('legend')) return $mapControlsReady && !phoneSearchOpen ? 'legend' : null;
    if (popupId) return !phoneSearchOpen && popupRecord && popupVisible && !popupError
      && (popupTop === null || popupMaxHeight >= 170) && !completedTips.has('full-record') ? 'full-record' : null;
    if (searchExpanded) {
      if (phoneSearchOpen && visualViewport.height < 340) return null;
      if (!completedTips.has('filters')) return 'filters';
      const displayed = phoneSearchOpen ? phoneRecords : aggregateRecords;
      if (!canBrowseResults || !displayed.length) return null;
      if (!completedTips.has('result-location') && displayed.some(record => record.latitude != null && record.longitude != null)) return 'result-location';
      return completedTips.has('record-preview') ? null : 'record-preview';
    }
    if (!completedTips.has('search')) return 'search';
    if (canFindTipPin && tipPinAnchor) return 'pin';
    return null;
  });
  $effect(() => {
    const tip = nextTip;
    if (!tip) return;
    const timer = setTimeout(() => { offeredTip = tip; }, tip === 'full-record' ? 220 : 650);
    return () => { clearTimeout(timer); offeredTip = null; };
  });
  const visibleTip = $derived(offeredTip === nextTip ? offeredTip : null);
  const loadedDrawerNext = $derived.by(() => {
    if (!recordDrawer || recordDrawer.searchKey !== browseSearchKey || aggregateOpen) return undefined;
    const index = records.findIndex(row => row.id === recordDrawer?.id);
    return index >= 0 ? records[index + 1]?.id : undefined;
  });
  const canExtendDrawer = $derived(Boolean(recordDrawer && recordDrawer.searchKey === browseSearchKey
    && !aggregateOpen && !listRefreshing && (loadedDrawerNext || (nextCursor && onLoadMore))));
  function searchResultHref(id: string): string | undefined {
    if (!canBrowseResults || !publicReleaseId) return undefined;
    return resultRecordHref(id, publicReleaseId, searchResultsMapHref);
  }
  function isPlainLinkClick(event: MouseEvent) {
    return event.button === 0 && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  }
  function resultBrowseContext(id: string, fromPhone: boolean, scrollTop?: number) {
    if (!canBrowseResults || !publicReleaseId || !publicReleaseIdentity) return;
    const ids = [...new Set((fromPhone ? phoneRecords : aggregateRecords).map(record => record.id))];
    if (!ids.includes(id)) return;
    return {
      ids, releaseId: publicReleaseId, releaseIdentity: publicReleaseIdentity, returnMapHref: searchResultsMapHref, phoneSearch: fromPhone,
      scrollTop: scrollTop ?? (fromPhone ? phoneResults : listContent)?.scrollTop ?? 0,
    };
  }
  function rememberResults(id: string, event: MouseEvent, fromPhone: boolean, scrollTop: number) {
    if (!isPlainLinkClick(event)) return;
    const context = resultBrowseContext(id, fromPhone, scrollTop);
    if (context) recordResultBrowse.set(context);
  }
  function openResultPanel(id: string, event: MouseEvent, fromPhone = false) {
    if (!isPlainLinkClick(event)) return;
    const context = resultBrowseContext(id, fromPhone);
    if (!context) return;
    if ($mobileLayout) {
      finishTip('record-preview');
      finishTip('full-record');
      recordResultBrowse.set(context);
      return;
    }
    openRecordPanel(id, event, context, true);
  }
  function openPinPanel(id: string, event: MouseEvent) {
    if (!isPlainLinkClick(event) || !publicReleaseId || !publicReleaseIdentity) return;
    const results = resultBrowseContext(id, false);
    const context = results ?? {
      ids: [id], releaseId: publicReleaseId, releaseIdentity: publicReleaseIdentity,
      returnMapHref: mapHref, phoneSearch: false, scrollTop: listContent?.scrollTop ?? 0,
    };
    // A map pin can be outside the loaded results. Open that verified record
    // without paging through an unrelated search sequence.
    openRecordPanel(id, event, context, mapState.listOpen, results ? browseSearchKey : '');
  }
  function openRecordPanel(id: string, event: MouseEvent, context: NonNullable<ReturnType<typeof resultBrowseContext>>, keepResults: boolean, searchKey = browseSearchKey) {
    const fromPhone = context.phoneSearch;
    finishTip('record-preview');
    event.preventDefault();
    legendOpen = false;
    recordOpener = event.currentTarget instanceof HTMLAnchorElement ? event.currentTarget : null;
    autocompleteOpen.set(false);
    if (fromPhone) closePhoneSearch();
    else searchInputElement()?.blur();
    if (fromPhone || mapState.selectedId) dispatch({ type: keepResults ? 'results' : 'close-workspace' });
    pendingRecordScroll = null;
    recordDrawer = { ...context, id, searchKey };
    void tick().then(() => {
      if (recordDrawer?.id !== id || !recordPanel) return;
      resetRecordScroll();
      if (fromPhone && listContent) listContent.scrollTop = context.scrollTop;
      recordPanel.querySelector<HTMLElement>('[data-close-record]')?.focus({ preventScroll: true });
    });
  }
  function toggleLegend() {
    legendOpen = !legendOpen;
    if (legendOpen) {
      finishTip('legend');
      clearRecordPanel();
    }
    void tick().then(() => (legendOpen ? legendClose : legendTrigger)?.focus({ preventScroll: true }));
  }
  function clearRecordPanel() {
    recordDrawer = null;
    recordOpener = null;
    pendingRecordScroll = null;
    cancelAnimationFrame(drawerCameraFrame);
    drawerPageRequest = null;
    drawerPageError = false;
  }
  function closeRecordPanel() {
    const context = recordDrawer;
    const opener = recordOpener;
    clearRecordPanel();
    void tick().then(() => {
      const scroller = context?.phoneSearch && phoneSearchOpen ? phoneResults : listContent;
      if (scroller && context) scroller.scrollTop = context.scrollTop;
      const row = context && scroller?.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(context.id)}"] a`);
      const resultLink = opener?.isConnected ? opener : row;
      const target = searchExpanded && resultLink?.getClientRects().length ? resultLink : get(searchToggle);
      target?.focus({ preventScroll: true });
    });
  }
  let pendingRecordScroll: string | null = null;
  let drawerCameraFrame = 0;
  function centerLoadedDrawerRecord(record: Location) {
    const { id, lon, lat, evidence } = record;
    if (recordDrawer?.id !== id || lon === null || lat === null) return;
    cancelAnimationFrame(drawerCameraFrame);
    drawerCameraFrame = requestAnimationFrame(() => {
      drawerCameraFrame = requestAnimationFrame(() => {
        if (recordDrawer?.id === id) jumpToLocation(lon, lat, facilityMapZoom(evidence?.displayPrecision));
      });
    });
  }
  function snapToRecord() {
    if (!pendingRecordScroll || !recordDrawer || $mobileFiltersOpen) return;
    const scroller = recordDrawer.phoneSearch && phoneSearchOpen ? phoneResults : listContent;
    const row = scroller?.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(pendingRecordScroll)}"]`);
    if (!scroller || !row?.getClientRects().length) return;
    scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    pendingRecordScroll = null;
  }
  function stepRecordPanel(href: string) {
    const route = parseRoute(href);
    if (!recordDrawer || route.kind !== 'record' || !recordDrawer.ids.includes(route.facilityId)) return;
    showDrawerResult(route.facilityId);
  }
  function resetRecordScroll() {
    recordPanel?.querySelector('.map-record-scroll')?.scrollTo({ top: 0, left: 0 });
  }
  function showDrawerResult(id: string) {
    if (!recordDrawer) return;
    drawerPageError = false;
    recordDrawer.id = id;
    resetRecordScroll();
    pendingRecordScroll = id;
    void tick().then(snapToRecord);
  }
  async function loadNextDrawerResult() {
    const drawer = recordDrawer;
    if (!drawer || !canExtendDrawer || drawerPageRequest || pageLoading) return;
    const from = drawer.id;
    const request = Symbol();
    drawerPageRequest = request;
    drawerPageError = false;
    const isCurrent = () => drawerPageRequest === request && recordDrawer === drawer && drawer.id === from && drawer.searchKey === browseSearchKey;
    try {
      if (!loadedDrawerNext) await onLoadMore?.();
      if (!isCurrent()) return;
      const next = loadedDrawerNext;
      if (!next) { drawerPageError = dataStatus === 'error' || dataStatus === 'unauthorized'; return; }
      drawer.ids = records.map(row => row.id);
      if (drawer.phoneSearch) phoneRecordLimit = records.length;
      showDrawerResult(next);
    } catch {
      if (isCurrent()) drawerPageError = true;
    } finally {
      if (drawerPageRequest === request) drawerPageRequest = null;
    }
  }
  function showDrawerRecordOnMap(record: Location) {
    if (!recordDrawer || record.id !== recordDrawer.id || record.lat === null || record.lon === null) return;
    const fromPhone = phoneSearchOpen;
    const scrollTop = (fromPhone ? phoneResults : listContent)?.scrollTop ?? 0;
    if (fromPhone) {
      closePhoneSearch();
      dispatch({ type: 'list', value: true });
    }
    selectRecord(record.id, true);
    void jumpBesideResults(record.id, record.lon, record.lat, record.evidence?.displayPrecision);
    resultSelection = { id: record.id, phoneSearch: fromPhone, scrollTop };
    if (fromPhone) void tick().then(() => { if (listContent) listContent.scrollTop = scrollTop; });
  }
  function rememberStandaloneRecord(event: MouseEvent) {
    if (!recordDrawer || !isPlainLinkClick(event)) return;
    const { id: _id, searchKey: _searchKey, ...context } = recordDrawer;
    recordResultBrowse.set(context);
  }
  $effect(() => {
    if (!active || !canBrowseResults) return;
    const browse = untrack(() => get(recordResultBrowse));
    if (!browse || !location.hash.startsWith('#/map')) return;
    recordResultBrowse.set(null);
    if (browse.releaseIdentity !== publicReleaseIdentity || browse.returnMapHref !== searchResultsMapHref) return;
    if (browse.phoneSearch && $mobileLayout) {
      searchDraft = committedInput;
      phoneSearchOpen = true;
    }
    void tick().then(() => {
      const scroller = browse.phoneSearch && $mobileLayout ? phoneResults : listContent;
      if (scroller) scroller.scrollTop = browse.scrollTop;
    });
  });
  function overlapRecordHref(facilityId: string, groupId: string) {
    const params = new URLSearchParams(mapHref.split('?')[1]);
    params.set('overlap', groupId);
    return serializeRoute({ kind: 'record', facilityId, profile: 'official',
      ...(publicReleaseId ? { releaseId: publicReleaseId } : {}), returnMapHref: `#/map?${params}` });
  }

  const autocompleteOpen = writable(false);
  const suggestionIndex = writable(-1);
  const filterDisclosure = writable<HTMLDetailsElement | undefined>(undefined);
  let beforeFilterSnap: SheetSnap | null = null;
  function filterToggled() {
    if ($filterDisclosure?.open) {
      autocompleteOpen.set(false);
      if ($mobileLayout && beforeFilterSnap === null) {
        beforeFilterSnap = $resultsSheetSnap;
        resultsSheetSnap.set('expanded');
      }
    } else if (beforeFilterSnap !== null) {
      resultsSheetSnap.set(beforeFilterSnap);
      beforeFilterSnap = null;
    }
  }
  const suggestions = $derived(publicMap
    ? publicSearchSuggestions(searchDraft, candidateFacets, $language, $placeSuggestions)
    : searchSuggestions(mapState.query, candidateFacets, $language, 5, false));
  const showSearchSuggestions = $derived(!$mobileFiltersOpen && $autocompleteOpen && !shortQuery && suggestions.length > 0);
  const showPhoneMatches = $derived(!shortQuery && !$mobileFiltersOpen);
  $effect(() => {
    const draft = searchDraft.trim();
    if (!active || !publicMap || !searchFocused || composingSearch || !$autocompleteOpen || $suggestionIndex >= 0
      || draft === committedInput || (draft && !pendingTextSearch)) return;
    const timer = setTimeout(() => applyParsedSearch(true), 500);
    return () => clearTimeout(timer);
  });
  const publicResultsStatus = $derived.by(() => {
    if (listRefreshing || dataStatus === 'loading') return tr(resultCount ? 'Searching · showing previous results' : 'Searching…', $language);
    if (searchRefining) return tr('{count} shown · searching for similar matches…', $language).replace('{count}', new Intl.NumberFormat($language).format(resultCount));
    if (searchCountPending) return tr('{count} shown · counting matches…', $language).replace('{count}', new Intl.NumberFormat($language).format(resultCount));
    const total = candidateTotalCount ?? resultCount;
    const label = candidateTotalCount === null ? '{count} records loaded' : total === 1 ? '{count} matching record' : '{count} matching records';
    return `${tr('Results:', $language)} ${tr(label, $language).replace('{count}', new Intl.NumberFormat($language).format(total))}`;
  });
  const countries = $derived(new Intl.DisplayNames([$language], { type: 'region' }));
  function countryName(value: string) { try { return countries.of(value) ?? value; } catch { return value; } }
  function sourceName(value: string) { return sourceDisplayName(value, candidateFacets?.sources.find(facet => facet.value === value)?.label); }
  function categoryName(value: string) { return tr(CATEGORY_FILTER_LABELS[value as CategoryPresentationKey] ?? value, $language); }
  function removeFilter(field: Exclude<keyof LabFilters, 'fsis'>, value: string) {
    dispatch({ type: 'filters', value: { ...mapState.filters, [field]: mapState.filters[field].filter(item => item !== value) } });
    dispatch({ type: 'results' });
  }
  function applyParsedSearch(automatic = false) {
    const input = (publicMap ? searchDraft : mapState.query).trim();
    // Reinterpret an edited phrase from the filters that preceded it, so a
    // pause midway through typing cannot leave an unwanted state or activity.
    const basis = currentAutomaticSearch?.basis ?? { filters: mapState.filters, searchScope: mapState.searchScope };
    const parsed = parseSearch(input, basis.filters, candidateFacets, $language, publicMap);
    if (parsed.query && publicMap && !canSearchRecords(parsed.query)) {
      shortQuery = true;
      return;
    }
    const scope = parsed.scope === undefined
      ? (parsed.filters.countries !== basis.filters.countries ? null : basis.searchScope) : parsed.scope;
    automaticSearch = automatic && input !== parsed.query
      ? { text: input, key: selectionKey(parsed.query, parsed.filters, scope), basis }
      : null;
    submitSearch({ ...parsed, scope }, automatic, automaticSearch?.text ?? parsed.query);
  }
  function closePhoneSearch() {
    phoneSearchOpen = false;
    mobileFiltersOpen.set(false);
    autocompleteOpen.set(false);
    searchInputElement()?.blur();
  }
  function closePublicSearch() {
    searchDraft = committedInput;
    if (phoneSearchOpen) closePhoneSearch();
    closeWorkspace();
    void tick().then(() => get(searchToggle)?.focus({ preventScroll: true }));
  }
  function focusSearch() {
    searchFocused = true;
    if (publicMap) {
      finishTip('search');
      if ($mobileLayout && !searchMapViewport) searchMapViewport = {
        width: window.innerWidth, height: window.visualViewport?.height ?? window.innerHeight,
        workspace: Math.max(0, (window.visualViewport?.offsetTop ?? 0) + (window.visualViewport?.height ?? window.innerHeight)
          - (fieldElement?.querySelector('.workspace')?.getBoundingClientRect().top ?? 0)),
      };
      if (searchMapViewport) workspaceHeight.set(searchMapViewport.workspace);
      phoneSearchOpen = $mobileLayout;
      if (phoneSearchOpen) mobileFiltersOpen.set(false);
      else if (!mapState.listOpen || mapState.selectedId) openSearchResults();
    } else if (mapState.selectedId) openSearchResults();
    else if (!$mobileLayout) openMobileSearch();
    autocompleteOpen.set(true);
    suggestionIndex.set(-1);
  }
  function blurSearch(event: FocusEvent) {
    searchFocused = false;
    if (!phoneSearchOpen && (!(event.relatedTarget instanceof HTMLElement) || !event.relatedTarget.closest('.search-autocomplete'))) {
      autocompleteOpen.set(false);
    }
  }
  function submitSearch(selection: ReturnType<typeof parseSearch>, keepTyping = false, input = selection.query) {
    if (publicMap && selection.query && !canSearchRecords(selection.query)) {
      shortQuery = true;
      return;
    }
    shortQuery = false;
    if (searchDraft.trim()) finishTip('search');
    if (publicMap && ((selection.scope?.kind === 'state' && selection.scope.code !== mapState.searchScope?.code) || (selection.filters.countries !== mapState.filters.countries && selection.filters.countries.length))) fitResultsRequest += 1;
    mobileFiltersOpen.set(false);
    detailMapPreview.set(false);
    dispatch({ type: 'search', value: selection });
    searchDraft = input;
    if (!keepTyping) {
      if (publicMap) closePhoneSearch();
      else autocompleteOpen.set(false);
    }
  }
  function applySuggestion(suggestion: SearchSuggestion | PlaceSuggestion) {
    automaticSearch = null;
    if (suggestion.kind === 'place') {
      const prefix = parseSearch(searchPlacePrefix(searchDraft), mapState.filters, candidateFacets, $language);
      submitSearch({ query: [prefix.query, suggestion.name].filter(Boolean).join(' '), filters: prefix.filters, scope: null });
      jumpToLocation(suggestion.longitude, suggestion.latitude);
    } else submitSearch(applySearchSuggestion(suggestion, mapState.filters, candidateFacets, $language));
  }
  function editSearch(value: string) {
    searchDraft = value;
    shortQuery = false;
    autocompleteOpen.set(true);
    suggestionIndex.set(-1);
    if (!publicMap) dispatch({ type: 'search', value: { query: value, filters: mapState.filters } });
  }
  function clearSearchInput() {
    editSearch('');
    if (mapState.query || currentAutomaticSearch) applyParsedSearch(true);
    void tick().then(() => searchInputElement()?.focus());
  }
  function clearSearch() {
    dispatch({ type: 'reset-filters' });
    dispatch({ type: 'results' });
    autocompleteOpen.set(false);
  }
  function chooseSource(value: string | null) {
    dispatch({ type: 'source', value });
    dispatch({ type: 'results' });
  }
  function closeWorkspace() {
    mobileFiltersOpen.set(false);
    autocompleteOpen.set(false);
    shortQuery = false;
    detailMapPreview.set(false);
    dispatch({ type: 'close-workspace' });
  }
  function clearSearchState() {
    dispatch({ type: 'scope', value: null, preserveWorkspace: true });
  }
  function togglePublicFilters() {
    if ($mobileFiltersOpen) { closeMobileFilters(); return; }
    finishTip('filters');
    filterResultsScrollTop = (phoneSearchOpen ? phoneResults : listContent)?.scrollTop ?? 0;
    autocompleteOpen.set(false);
    mobileFiltersOpen.set(true);
    if (phoneSearchOpen) searchInputElement()?.blur();
  }
  function closeMobileFilters() {
    mobileFiltersOpen.set(false);
    void tick().then(() => {
      const scroller = phoneSearchOpen ? phoneResults : listContent;
      if (scroller) scroller.scrollTop = filterResultsScrollTop;
      snapToRecord();
      fieldElement?.querySelector<HTMLButtonElement>('.public-filter-button')?.focus({ preventScroll: true });
    });
  }
  function updatePublicFilters(value:{filters:LabFilters;sourceId:string|null}, clearScope = false) {
    const clearState = clearScope || (mapState.searchScope?.kind === 'state' && value.filters.countries.length > 0);
    dispatch({type:'search',value:{query:mapState.query,...value,...(clearState ? {scope:null} : {})}});
  }
  function clearPublicFilters() {
    updatePublicFilters({ filters: DEFAULT_LAB_STATE.filters, sourceId: null }, true);
  }
  function showPhoneResults() {
    closePhoneSearch();
    openSearchResults();
  }
  function choosePhoneRecord(id: string) {
    const scrollTop = phoneResults?.scrollTop ?? 0;
    closePhoneSearch();
    dispatch({ type: 'list', value: true });
    selectSearchRecord(id, true, scrollTop);
  }
  function removeFsisFilter(key: FsisFilterKey) {
    const fsis = { ...mapState.filters.fsis };
    delete fsis[key];
    updatePublicFilters({ filters: { ...mapState.filters, fsis }, sourceId: mapState.sourceId });
  }
  const retainedFilterCount=$derived(mapState.filters.categories.length+mapState.filters.countries.length+mapState.filters.sources.length+(mapState.sourceId?1:0)+(mapState.searchScope?1:0)+Object.keys(mapState.filters.fsis ?? {}).length);

</script>

<svelte:window onkeydown={onKeydown} onstorage={MAP_TIPS_ENABLED ? syncTipPreference : undefined} />
{#snippet publicFilterChips()}
  {#if retainedFilterCount}
    <section class="active-search-filters" aria-label={tr('Currently Active', $language)}>
      <h3>{tr('Currently Active', $language)}</h3>
      <div class="filter-chips">
      {#if mapState.searchScope}
        {@const state = stateSearchName(mapState.searchScope.code) ?? mapState.searchScope.code}
        <button class="scope-chip" type="button" aria-label={`${tr('Remove filter', $language)}: ${state}`} onclick={clearSearchState}>{state} <span aria-hidden="true">×</span></button>
      {/if}
      {#each mapState.filters.countries as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${countryName(value)}`} onclick={() => removeFilter('countries', value)}>{countryName(value)} <span aria-hidden="true">×</span></button>{/each}
      {#each mapState.filters.categories as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${categoryName(value)}`} onclick={() => removeFilter('categories', value)}>{categoryName(value)} <span aria-hidden="true">×</span></button>{/each}
      {#each mapState.filters.sources as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${sourceName(value)}`} onclick={() => removeFilter('sources', value)}>{sourceName(value)} <span aria-hidden="true">×</span></button>{/each}
      {#each FSIS_FILTER_KEYS as key (key)}
        {@const option = FSIS_FILTER_OPTIONS[key].find(([code]) => code === mapState.filters.fsis?.[key])}
        {#if option}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${tr(FSIS_FILTER_NAMES[key], $language)}`} onclick={() => removeFsisFilter(key)}>{tr(option[1], $language)} <span aria-hidden="true">×</span></button>{/if}
      {/each}
      {#if mapState.sourceId}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${sourceName(mapState.sourceId)}`} onclick={() => chooseSource(null)}>{sourceName(mapState.sourceId)} <span aria-hidden="true">×</span></button>{/if}
      </div>
    </section>
  {/if}
{/snippet}
{#snippet publicFilters()}
  <div class="public-filter-panel" id="public-map-filters">
    <MobileSearchFilters filters={mapState.filters} sourceId={mapState.sourceId} facets={candidateFacets} {facetsStatus} onchange={updatePublicFilters} activeFilters={publicFilterChips} />
  </div>
{/snippet}
{#snippet publicFilterButton()}
  <button class="public-filter-button" type="button" aria-expanded={$mobileFiltersOpen} aria-controls={$mobileFiltersOpen ? 'public-map-filters' : undefined} onclick={togglePublicFilters}>
    {#if $mobileFiltersOpen}
      {tr('Back to results', $language)}
    {:else}
      {tr('Filters', $language)}{#if retainedFilterCount} <span>{retainedFilterCount}</span>{/if}
      <MapControlIcon kind="filters" />
    {/if}
  </button>
{/snippet}
{#snippet publicResultsHeading(showCount: boolean, canExpand = false)}
  <div class="public-results-heading" class:filter-heading={$mobileFiltersOpen}>
    {#if $mobileFiltersOpen}
      <button class="public-filter-button" type="button" onclick={clearPublicFilters}>
        {tr('Clear filters', $language)}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
      </button>
    {:else if showCount}
      <p role="status">
        <span>{publicResultsStatus}</span>
        {#if committedInput && !listRefreshing && dataStatus !== 'loading'}
          <span class="results-query-label" title={committedInput}>{tr('Results for {query}', $language).replace('{query}', () => committedInput)}</span>
        {/if}
      </p>
    {/if}
    <div class="results-actions">
      {#if canExpand && !$mobileFiltersOpen}
        <button class="results-expand" type="button" aria-label={tr($resultsSheetSnap === 'expanded' ? 'Show fewer results' : 'Expand search panel', $language)} onclick={() => resultsSheetSnap.set($resultsSheetSnap === 'expanded' ? 'middle' : 'expanded')}>
          {$resultsSheetSnap === 'expanded' ? tr('Show fewer results', $language) : tr('Expand', $language)}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={$resultsSheetSnap === 'expanded' ? 'm6 9 6 6 6-6' : 'm6 15 6-6 6 6'}/></svg>
        </button>
      {/if}
      {@render publicFilterButton()}
    </div>
  </div>
  {#if showCount && !$mobileFiltersOpen && searchRefinementError && !searchRefinementTimedOut}<p class="search-error search-refinement-error" role="status"><span>{tr('Similar matches are unavailable.', $language)}</span> <span>{tr('Try a longer name or add a country filter.', $language)}</span> <button type="button" onclick={() => onRetrySearch?.()}>{tr('Retry', $language)}</button></p>{/if}
{/snippet}
{#snippet searchInput()}
          <form class="search" role="search" autocomplete="off" onsubmit={(event) => { event.preventDefault(); applyParsedSearch(); }}>
            <div class="query-box">
            <label for="field-search">{tr(mode === "public-release" ? 'Search across public release records' : 'Search across preview records', $language)}</label>
            {#if publicMap || !$mobileLayout}
              <button class="search-toggle" class:search-submit={publicMap && searchExpanded && pendingTextSearch && !composingSearch}
                bind:this={$searchToggle} type={publicMap && searchExpanded ? 'submit' : 'button'}
                aria-label={tr($detailMapPreview ? 'View facility details' : 'Search map', $language)}
                aria-controls={phoneSearchOpen ? 'phone-record-list' : 'field-record-list'}
                onclick={publicMap ? (searchExpanded ? undefined : () => searchInputElement()?.focus()) : openMobileSearch}>
                {#if publicMap && searchExpanded && pendingTextSearch && !composingSearch}
                  {tr('Search', $language)}
                {:else}<RecordActionIcon kind="preview" />{/if}
              </button>
            {:else}<RecordActionIcon kind="preview" />{/if}
            <input id="field-search" type={publicMap ? 'text' : 'search'} inputmode={publicMap ? 'search' : undefined} role="combobox" autocomplete="off" spellcheck="false" aria-autocomplete="list" aria-haspopup="listbox" maxlength="120" enterkeyhint="search" placeholder={tr(publicMap ? searchDockWidth < 240 ? 'Search map' : 'Name, place, or ID' : !workspaceOpen ? 'Search map' : 'Name, activity, source, or place', $language)}
              value={publicMap ? searchDraft : mapState.query} aria-invalid={shortQuery || undefined} aria-describedby={shortQuery && !$mobileFiltersOpen ? 'search-query-hint' : undefined} aria-activedescendant={showSearchSuggestions && suggestions[$suggestionIndex] ? `field-suggestion-${$suggestionIndex}` : undefined} aria-expanded={showSearchSuggestions} aria-controls={showSearchSuggestions ? 'search-suggestions' : undefined} onfocus={focusSearch} onblur={blurSearch} oninput={(event) => editSearch(event.currentTarget.value)} oncompositionstart={() => { composingSearch = true; }} oncompositionend={() => { composingSearch = false; }} onkeydown={(event) => {
                if (event.isComposing) return;
                if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length && !shortQuery) {
                  event.preventDefault();
                  autocompleteOpen.set(true);
                  suggestionIndex.update(index => index === -1 ? (event.key === 'ArrowDown' ? 0 : suggestions.length - 1) : (index + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
                  void tick().then(() => fieldElement?.querySelector(`#field-suggestion-${$suggestionIndex}`)?.scrollIntoView({ block: 'nearest' }));
                }
                if (event.key === 'Enter' && showSearchSuggestions && suggestions[$suggestionIndex]) { event.preventDefault(); applySuggestion(suggestions[$suggestionIndex]!); }
              }} />
            {#if publicMap && searchDraft && searchExpanded}<button class="clear-query" type="button" aria-label={tr('Clear search', $language)} onclick={clearSearchInput}>{tr('Clear', $language)}</button>{/if}
            </div>
          </form>
{/snippet}
{#snippet searchSuggestionsPanel(inline = false)}
          {#if shortQuery}<p class="search-autocomplete query-hint" id="search-query-hint" role="status">{tr('Enter at least 3 letters or numbers.', $language)}</p>
          {:else if showSearchSuggestions}<div id="search-suggestions" class="search-autocomplete" class:inline-suggestions={inline} role="listbox" aria-label={tr('Search suggestions', $language)}>
            {#each suggestions as suggestion, index (`${suggestion.kind}:${suggestion.kind === 'place' ? suggestion.id : suggestion.value}`)}
              <button id={`field-suggestion-${index}`} role="option" aria-selected={$suggestionIndex === index} tabindex="-1" type="button" onmousedown={(event) => event.preventDefault()} onclick={() => applySuggestion(suggestion)}><strong>{suggestion.label}</strong><small>{tr(suggestion.kind === 'country' ? 'Country' : suggestion.kind === 'state' ? 'State' : suggestion.kind === 'place' ? 'City' : suggestion.kind === 'category' ? 'Category' : suggestion.kind === 'source' ? 'Source' : 'Volume', $language)}</small></button>
            {/each}
          </div>{/if}

{/snippet}
{#snippet inlineSearchSuggestions()}
  {@render searchSuggestionsPanel(true)}
{/snippet}
{#snippet noSearchResults()}
  <div class="list-empty">
    <p role="status">{tr('No records match this search and these filters.', $language)}</p>
    {#if publicMap && retainedFilterCount}<button class="public-filter-button" type="button" onclick={clearPublicFilters}>{tr('Clear filters', $language)}</button>{/if}
  </div>
{/snippet}
{#snippet mapTools()}
  {@const sizeText = `${Math.round($mapDisplaySettings.pinScale * 100)}%`}
  <section class="map-tool-settings">
    {#if publicMap}
      <label>{tr('Map layer behavior', $language)}
        <select aria-label={tr('Map layer behavior', $language)} value={mapStyle} onchange={(event) => {
          const value = parseMapStyle(event.currentTarget.value);
          if (value) {
            saveMapStyle(value);
            dispatch({ type: 'map-style', value });
          }
        }}>
          <option value="automatic">{tr('Transition Automatically', $language)}</option>
          <option value="vector">{tr('Street view only', $language)}</option>
          <option value="satellite">{tr('Satellite view only', $language)}</option>
        </select>
      </label>
      {#if automaticBasemap}
        <label class="size-label" for="satellite-switch-zoom"><span>{tr('Switch to satellite at zoom level', $language)}</span><output for="satellite-switch-zoom">{satelliteZoom}</output></label>
        <input id="satellite-switch-zoom" type="range" aria-label={tr('Switch to satellite at zoom level', $language)} min="4" max="18" step="0.5" value={satelliteZoom} oninput={event => {
          satelliteZoom = event.currentTarget.valueAsNumber;
          saveSatelliteZoom(satelliteZoom);
        }} />
      {/if}
    {/if}
    <label class="size-label" for="map-pin-size"><span>{tr('Icon size', $language)}</span><output for="map-pin-size">{sizeText}</output></label>
    <input id="map-pin-size" type="range" aria-label={tr('Icon size', $language)} aria-valuetext={sizeText} disabled={!$mapControlsReady} min="0.6" max="1.6" step="0.01" value={$mapDisplaySettings.pinScale} oninput={event => changeMapDisplay({ pinScale: event.currentTarget.valueAsNumber })} />
    <label>{tr('3D & Terrain', $language)}
      <select aria-label={tr('3D & Terrain', $language)} value={terrainMode} onchange={event => {
        terrainMode = parseTerrainMode(event.currentTarget.value);
        saveTerrainMode(terrainMode);
      }}>
        <option value="disabled">{tr('Disable', $language)}</option>
        <option value="always">{tr('Always enabled', $language)}</option>
        <option value="automatic">{tr('Automatic', $language)}</option>
      </select>
    </label>
  </section>
{/snippet}
{#snippet mapTip(tip: MapTipId)}
  <MapTip {tip} ondismiss={event => dismissTip(tip, event)} />
{/snippet}
{#snippet resultTips()}
  {#if visibleTip === 'filters' || visibleTip === 'result-location' || visibleTip === 'record-preview'}
    <div class="results-tip">{@render mapTip(visibleTip)}</div>
  {/if}
{/snippet}
<section class="field-view" bind:this={fieldElement}>
  {#if active}<div class="field-masthead" inert={phoneSearchOpen}><PreviewMasthead privateTools={mode === "real-preview" || mode === "candidate-preview"} publicReleaseLabel={mode === "candidate-preview" ? $candidatePreviewLabel : publicReleaseLabel(publicMapMeta?.releaseId, publicMapMeta?.releaseLabel)} releaseDescription={mode === "candidate-preview" && $candidatePreviewLabel ? 'Configured private candidate release.' : null} {releaseOptions} selectedReleaseId={mode === "public-release" ? selectedPublicReleaseId : null} {...(onreleasechange ? { onreleasechange } : {})} current="map" {mapHref} {databaseHref} {copyMapHref} {debugPanel} ondebugchange={(open) => debugOpen.set(open)} onmenuopenchange={open => headerMenuOpen = open} mapControlsReady={$mapControlsReady} mapDisplaySettings={$mapDisplaySettings} onmapdisplaychange={changeMapDisplay} onresetmapsettings={resetMapSettings} onresetmaptips={MAP_TIPS_ENABLED && publicMap ? resetTips : undefined} {mapTools} /></div>{/if}
  <div class="workspace" use:measureWorkspace class:public-map={publicMap} class:workspace-open={workspaceOpen && !detailCollapsed} class:stacked-popup={publicMap && stackSearchPopup && Boolean(mapState.selectedId)} class:detail-active={showingDetail} class:mobile-discovery={$mobileLayout&&mode==='public-release'} class:keyboard-map-held={Boolean(searchMapViewport)} style:--mobile-sheet-height={`${$sheetHeight}px`} style:--visual-workspace-height={`${$workspaceHeight}px`} style:--workspace-width={$railWidth === null ? `${searchWidthPercent}vw` : `${$railWidth}px`} style:--search-dock-width={`${searchDockWidth}px`} style:--result-row-padding={`${$layoutTuning.rowPadding}px`} style:--result-type-scale={$layoutTuning.typeScale}>
    {#if active && !hostedStatus}<MapStatusStack loading={$loadingNotice} warning={$warningNotice} />{/if}
    <main class="map-stage" inert={phoneSearchOpen} aria-label={tr('Investigative map field', $language)}>
    {#if mode === "synthetic" && mapState.scenario === "loading"}<div class="status" role="status">
        {tr('Loading records…', $language)}
      </div>{:else if mode === "synthetic" && mapState.scenario === "error"}<div
        class="status"
        role="alert"
      >
        {tr('Records unavailable. No live fallback was attempted.', $language)}
      </div>{:else}<MapSurface
        {active}
        {onStartupSettled}
        records={mapped}
        state={mapState}
        {automaticBasemap}
        {satelliteZoom}
        {terrainMode}
        {popupLocation}
        popupFocusOffset={publicMap ? popupFocusOffset : [0, 0]}
        onPopupAnchor={(point) => { popupAnchor = point; }}
        onTipPinAnchor={canFindTipPin ? point => { tipPinAnchor = point; } : undefined}
        {mode}
        {publicReleaseId}
        {publicReleaseIdentity}
        {publicReleaseManifestIdentity}
        {onMapFeedMeta}
        {...(resolvePinSummary ? { resolvePinSummary } : {})}
        onCandidatePreviewLabel={(label) => { candidatePreviewLabel.set(label); onCandidatePreviewLabel?.(label); }}
        {mapStatus}
        {mapError}
        {mapTruncated}
        {mapDiagnostics}
        {mapMatchingIds}
        {mapMatchesStatus}
        {mapMatchesError}
        {mapMatchesSearchKey}
        {searchMode}
        {fitResultsRequest}
        searchScope={mapState.searchScope}
        jumpTarget={$jumpTarget}
        cameraViewRequest={$cameraViewRequest}
        displaySettingsRequest={$displaySettingsRequest}
        onDisplaySettingsChange={receiveMapDisplaySettings}
        onCameraPitchChange={(pitch) => { mapCameraPitch.set(pitch); }}
        onMapControlsReady={(ready) => { mapControlsReady.set(ready); }}
        debugOpen={$debugOpen}
        onDebugPanel={receiveDebugPanel}
        layoutTuning={$layoutTuning}
        onLayoutTuningChange={updateLayoutTuning}
        onLayoutTuningReset={resetLayoutTuning}
        searchDiagnostics={{ total: candidateTotalCount, shown: resultCount, listStatus: dataStatus, matchesStatus: mapMatchesStatus, matchingMappedCount: mapMatchingIds?.length ?? null, scope: mapState.searchScope?.kind ?? null }}
        referenceLoading={aggregateLoading}
        onmaptiming={(timing) => onMapTiming?.(timing)}
        onselect={selectMapPin}
        onOverlapOpenChange={(open) => { if (open) clearRecordPanel(); overlapOpen = open; }}
        {overlapRecordHref} {restoreOverlapId} {...(onOverlapRestored ? { onOverlapRestored } : {})}
        onaggregate={(ids) => dispatch({ type: "aggregate", value: ids })}
        onreference={(key, sourceId) => onMapReference?.(key, sourceId)}
        onbasemap={(value) => {
          if (publicMap && !automaticBasemap) dispatch({ type: 'map-style', value: value === 'satellite' ? 'satellite' : 'vector' });
          else dispatch({ type: "basemap", value });
        }}
        onviewport={(value) => dispatch({ type: "viewport", value })}
        onbounds={(bounds) => onViewportBounds?.(bounds)}
      />{/if}
    {#if (mode === "synthetic" && (mapState.scenario === "empty" || (mapState.scenario !== "loading" && mapState.scenario !== "error" && records.length === 0))) || (mode !== "synthetic" && dataStatus === "empty" && !searchRefining && !searchRefinementError)}<div
        class="status"
        role="status"
      >
        {tr('No records match this search and these filters.', $language)}
      </div>{/if}
    {#if mode !== "synthetic" && dataStatus === "error" && mode !== "public-release"}<div
        class="status"
        role="alert"
      >
        {dataError}
      </div>{:else if mode !== "synthetic" && dataStatus === "unauthorized"}<div
        class="status"
        role="alert"
      >
        {dataError}
      </div>{/if}
    {#if visibleTip === 'pin' && tipPinAnchor}
      {@const tipLeft = Math.max(8, Math.min(mapWidth - 232, tipPinAnchor.x - 112))}
      <div class="pin-tip" style:left={`${tipLeft}px`} style:top={`${tipPinAnchor.y - 40}px`}
        style:--pin-tip-arrow={`${tipPinAnchor.x - tipLeft}px`}>
        {@render mapTip('pin')}
      </div>
    {/if}
    {#if active && publicMap && popupId && popupVisible && !overlapOpen && (popupRecord || popupError) && (popupTop === null || popupMaxHeight >= 48)}
      <section class="map-summary" class:map-summary-anchored={popupTop !== null} class:map-summary-below={popupBelow} class:landscape-summary={shortMapLayout}
        bind:this={mapSummary} tabindex="-1" aria-label={tr('Location', $language)}
        style:--popup-width={`${popupWidth}px`} style:--popup-x={`${popupLeft}px`} style:--popup-y={popupTop === null ? undefined : `${popupTop}px`}
        style:--popup-height={popupTop === null ? undefined : `${popupMaxHeight}px`}
        style:--popup-arrow={popupAnchor ? `clamp(12px, calc(50% + ${popupAnchor.x - popupLeft}px), 100% - 12px)` : undefined}>
        <button class="summary-close" type="button" aria-label={tr('Close record detail', $language)} onclick={dismissSelection}><OverlayCloseIcon /></button>
        <div class="map-summary-content" use:measurePopup>
        {#if popupError}
          <p role="alert">{tr(detailError, $language)}</p>
        {:else if popupRecord}
          {@const id = popupId}
          {@const origin = resultSelection?.id === id ? resultSelection : null}
          {@const recordHref = (origin && searchResultHref(id)) || serializeRoute({ kind: 'record', facilityId: id, profile: 'official', ...(publicReleaseId ? { releaseId: publicReleaseId } : {}), returnMapHref: mapHref })}
          <strong class="summary-title">{recordNamePresentation(popupRecord, label => tr(label, $language))}</strong>
          <p class="summary-locality">{popupLocality || tr('Location unavailable', $language)}</p>
          <p class="summary-category">{popupRecord.activityLabel ? tr(popupRecord.activityLabel, $language) : categoryName(popupRecord.categoryKey)}</p>
          {#if popupDescription}<p class="popup-description">{popupDescription}</p>{/if}
          <div class="summary-record-actions">
            <a class="summary-record-link" href={recordHref}
              onclick={event => { if (!event.defaultPrevented) finishTip('full-record'); if (origin) rememberResults(id, event, origin.phoneSearch, origin.scrollTop); }}><RecordActionIcon kind="preview" /><span>{tr('Open full record', $language)}</span></a>
            {#if !$mobileLayout}<a class="summary-record-link summary-side-link" href={recordHref}
              onclick={event => openPinPanel(id, event)}>{tr('Open in panel', $language)}</a>{/if}
          </div>
          {#if visibleTip === 'full-record'}{@render mapTip('full-record')}{/if}
        {/if}
        </div>
      </section>
    {/if}
    {#if publicMap && active && !phoneSearchOpen && (!$mobileLayout || !recordDrawer)}
      <div class="map-legend">
        {#if visibleTip === 'legend'}<div class="legend-tip">{@render mapTip('legend')}</div>{/if}
        {#if legendOpen}
          <aside id="map-pin-legend" aria-labelledby="map-pin-legend-title">
            <header><strong id="map-pin-legend-title">{tr('Pin legend', $language)}</strong><button bind:this={legendClose} type="button" aria-label={tr('Close', $language)} onclick={toggleLegend}><OverlayCloseIcon /></button></header>
            <div class="map-legend-content"><MapPinLegend /></div>
          </aside>
        {/if}
        <button bind:this={legendTrigger} class="legend-trigger" type="button" aria-label={tr('Pin legend', $language)} title={tr('Pin legend', $language)} aria-expanded={legendOpen} aria-controls={legendOpen ? 'map-pin-legend' : undefined} onclick={toggleLegend}>
          <MapControlIcon kind="legend" />
        </button>
      </div>
    {/if}
    </main>
    <div class="map-tool-shell" class:search-in-front={phoneSearchOpen}>
      <div class="map-toolbar" class:collapsed-search={publicMap && !searchExpanded} class:phone-search={phoneSearchOpen} class:toolbar-hidden={!publicMap && $mobileLayout && $workspaceHeight - $sheetHeight < 100}
        style:--search-top={phoneSearchOpen ? `${visualViewport.top}px` : undefined}
        style:--search-height={phoneSearchOpen ? `${visualViewport.height}px` : undefined}>
      <div class="search-island">
        <div class="desktop-search search-tools">{#if publicMap || !$mobileLayout}{@render searchInput()}{#if !publicMap}{@render searchSuggestionsPanel()}{/if}{/if}</div>
        {#if publicMap && searchExpanded}
          <button class="public-search-close" type="button" aria-label={tr('Close workspace', $language)} onmousedown={(event) => event.preventDefault()} onclick={closePublicSearch}><OverlayCloseIcon /></button>
        {/if}
      </div>
      {#if visibleTip === 'search'}<div class="search-tip">{@render mapTip('search')}</div>{/if}
      {#if publicMap}
        {#if phoneSearchOpen}
          <section class="phone-search-workspace" id="phone-record-list" aria-label={tr('Search records', $language)}>
          {@render publicResultsHeading(showPhoneMatches || $mobileFiltersOpen)}
          {@render resultTips()}
          {#if $mobileFiltersOpen}
            {@render publicFilters()}
          {/if}
          {#if showPhoneMatches}
            <div class="phone-search-results" bind:this={phoneResults} hidden={$mobileFiltersOpen}>
              {#if mode !== 'public-release' && (dataStatus === 'error' || dataStatus === 'unauthorized')}
                <p class="search-error search-list-recovery" role="alert"><span>{tr(resultCount ? 'Search unavailable · showing previous results' : 'Search unavailable', $language)}</span>{#if onRetrySearch}<button type="button" disabled={listRefreshing} onclick={onRetrySearch}>{tr('Retry', $language)}</button>{/if}</p>
              {/if}
              <MobileSearchRecords fullPage query={mapState.query} records={phoneRecords} selectedId={recordDrawer?.id ?? mapState.selectedId} onselect={choosePhoneRecord} recordhref={searchResultHref} onopenrecord={(id, event) => openResultPanel(id, event, true)} beforeRecords={showSearchSuggestions ? inlineSearchSuggestions : undefined} />
              {#if !listRefreshing && !searchRefining && !searchRefinementError && dataStatus === 'empty'}{@render noSearchResults()}{/if}
              {#if records.length > 0}<button type="button" class="load-more" onclick={showPhoneResults}>{tr('Show results', $language)}</button>{/if}
            </div>
          {:else if !$mobileFiltersOpen}
            {@render searchSuggestionsPanel()}
          {/if}
          </section>
        {/if}
      {/if}
      {#if active && !publicMap}<MapNavigation ready={$mapControlsReady} terrainLocked={terrainMode === 'disabled'} basemap={mapState.basemap} pitch={$mapCameraPitch} onbasemap={(value) => dispatch({type:'basemap',value})} onviewtoggle={toggleMapCameraView} />{/if}
      </div>
    <aside class="results" use:measureResults inert={overlapOpen || phoneSearchOpen} class:rail-collapsed={(publicMap ? resultsHidden : !workspaceOpen) || overlapOpen} class:map-preview={!publicMap && detailCollapsed} class:typing={phoneSearchOpen} style:--results-height={mapState.selectedId && !shortMapLayout ? '32%' : $resultsSheetSnap === 'expanded' ? '78%' : '55%'} id="field-record-list" aria-label={tr('Search, filters, and results', $language)}>
      {#if !publicMap}<div class="mobile-sheet-control"><MobileSearchSheet open={workspaceOpen && !detailCollapsed} snap={mapState.selectedId ? $detailSheetSnap : $resultsSheetSnap} detail={Boolean(mapState.selectedId)} preview={Boolean(mapState.selectedId)} available={$workspaceHeight} middlePercent={$layoutTuning.mobileSheetPercent ?? 60} expandedPercent={$layoutTuning.mobileExpandedPercent ?? 90} onchange={changeMobileSheet} onheight={height => sheetHeight.set(height)} /></div>{/if}
      {#if !publicMap}<button class="rail-resize" type="button" aria-label={tr('Resize search panel', $language)} title={tr('Use left and right arrows to resize', $language)} onpointerdown={resizeRail} onkeydown={resizeRailKey}></button>{/if}
      {#if publicMap && !phoneSearchOpen && searchExpanded}
        {@render publicResultsHeading(true, $mobileLayout && !mapState.selectedId)}
        {@render resultTips()}
        {#if $mobileFiltersOpen}{@render publicFilters()}{/if}
      {:else if !publicMap}
        <header hidden={Boolean(mapState.selectedId) || !workspaceOpen}><strong>{tr('Search records', $language)}</strong><button type="button" aria-label={tr('Close workspace', $language)} onclick={closeWorkspace}>×</button></header>
      {/if}
        <div class="search-tools" id="field-search-content" hidden={resultsHidden || $mobileFiltersOpen}>
          {#if publicMap && !phoneSearchOpen && shortQuery}{@render searchSuggestionsPanel()}{/if}
          {#if $mobileLayout && !publicMap}{@render searchInput()}{@render searchSuggestionsPanel()}{/if}
          {#if !publicMap}
          <div class="filter-chips" aria-label={tr('Search filters', $language)}>
            {#each mapState.filters.countries as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${countryName(value)}`} onclick={() => removeFilter('countries', value)}>{countryName(value)} <span aria-hidden="true">×</span></button>{/each}
            {#each mapState.filters.categories as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${categoryName(value)}`} onclick={() => removeFilter('categories', value)}>{categoryName(value)} <span aria-hidden="true">×</span></button>{/each}
            {#each mapState.filters.sources as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${sourceName(value)}`} onclick={() => removeFilter('sources', value)}>{sourceName(value)} <span aria-hidden="true">×</span></button>{/each}
            {#each mapState.filters.precisions as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${tr(value, $language)}`} onclick={() => removeFilter('precisions', value)}>{tr(value, $language)} <span aria-hidden="true">×</span></button>{/each}
            {#each mapState.filters.activities as value}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${value}`} onclick={() => removeFilter('activities', value)}>{value} <span aria-hidden="true">×</span></button>{/each}
            {#if mapState.sourceId}<button type="button" aria-label={`${tr('Remove filter', $language)}: ${sourceName(mapState.sourceId)}`} onclick={() => chooseSource(null)}>{sourceName(mapState.sourceId)} <span aria-hidden="true">×</span></button>{/if}
          </div>
          <div class="search-toolbar">
          <details class="filters" bind:this={$filterDisclosure} ontoggle={filterToggled}>
            <summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h7m5 0h4M4 17h3m5 0h8M11 4v6M7 14v6"/></svg>{tr('Filters', $language)} {#if activeFilters}<b>{activeFilters}</b>{/if}</summary>
            <div class="filter-sheet" use:fitFilterViewport><div class="filter-scroll">
              {#if mode === "candidate-preview"}
                {#if facetsStatus === "loading"}<small>{tr('Loading filters…', $language)}</small>
                {:else if facetsStatus === "error" || facetsStatus === "unauthorized"}<small role="alert">{tr('Filters are unavailable. Search remains available.', $language)}</small>
                {:else if candidateFacets}
                  <details class="filter-choice"><summary><span>{tr('Country', $language)}</span><span class="choice-value">{mapState.filters.countries.length ? mapState.filters.countries.map(countryName).join(', ') : tr('All countries', $language)}</span></summary><fieldset aria-label="{tr('Country', $language)}">{#each candidateFacets.countries as facet (facet.value)}<label><input type="checkbox" checked={mapState.filters.countries.includes(facet.value)} onchange={(event) => toggleCandidateFilter('countries', facet.value, event.currentTarget.checked)} />{countryName(facet.value)} ({facet.count})</label>{/each}</fieldset></details>
                  <details class="filter-choice"><summary><span>{tr('Source', $language)}</span><span class="choice-value">{mapState.filters.sources.length ? mapState.filters.sources.map(sourceName).join(', ') : tr('All sources', $language)}</span></summary><fieldset aria-label="{tr('Source', $language)}">{#each candidateFacets.sources as facet (facet.value)}<label><input type="checkbox" checked={mapState.filters.sources.includes(facet.value)} onchange={(event) => toggleCandidateFilter('sources', facet.value, event.currentTarget.checked)} />{facet.label ?? facet.value} ({facet.count})</label>{/each}</fieldset></details>
                  <fieldset><legend>{tr('Activity category', $language)}</legend>{#each candidateFacets.categories as facet (facet.value)}<label><input type="checkbox" checked={mapState.filters.categories.includes(facet.value)} onchange={(event) => toggleCandidateFilter('categories', facet.value, event.currentTarget.checked)} />{facet.value in CATEGORY_FILTER_LABELS ? categoryName(facet.value) : tr(classificationLabel(facet.label ?? facet.value), $language)} ({facet.count})</label>{/each}</fieldset>
                  {#if candidateFacets.activities.length}<details class="filter-choice"><summary>{tr('Activity', $language)}</summary><fieldset aria-label="{tr('Activity', $language)}">{#each candidateFacets.activities as facet (facet.value)}<label><input type="checkbox" checked={mapState.filters.activities.includes(facet.value)} onchange={(event) => toggleCandidateFilter('activities', facet.value, event.currentTarget.checked)} />{tr(classificationLabel(facet.label ?? facet.value), $language)} ({facet.count})</label>{/each}</fieldset></details>{/if}
                {/if}
              {:else if mode === "real-preview"}
                <fieldset class="source-filter">
                  <legend>{tr('Source', $language)}</legend>
                  {#if facetsStatus === "loading"}<small>{tr('Loading sources…', $language)}</small>
                  {:else if facetsStatus === "error" || facetsStatus === "unauthorized"}<small role="alert">{tr('Sources unavailable. Search remains available.', $language)}</small>
                  {:else}
                    <label><input type="radio" name="source" checked={mapState.sourceId === null} onchange={() => chooseSource(null)} />{tr('All sources', $language)}</label>
                    {#each sources as value}<label><input type="radio" name="source" checked={mapState.sourceId === value} onchange={() => chooseSource(value)} />{value}</label>{/each}
                  {/if}
                </fieldset>
              {:else}
                <p class="category-key"><i class="poultry"></i>Poultry <i class="pig"></i>Pig <i class="dairy"></i>Dairy <i class="processing"></i>Processing <i class="laboratory"></i>Lab <i class="aquaculture"></i>Aquaculture</p>
                <fieldset><legend>{tr('Category', $language)}</legend>{#each categories as value}<label><input type="checkbox" checked={mapState.filters.categories.includes(value)} onchange={(event) => category(value, event.currentTarget.checked)} />{value}</label>{/each}</fieldset>
                <fieldset><legend>{tr('Location precision', $language)}</legend>{#each precisions as value}<label><input type="checkbox" checked={mapState.filters.precisions.includes(value)} onchange={(event) => precision(value, event.currentTarget.checked)} />{value}</label>{/each}</fieldset>
              {/if}
              </div><footer class="filter-actions"><button type="button" class="clear-filters" onclick={clearSearch}>{tr('Clear filters', $language)}</button><button type="button" class="show-results" onclick={() => { if ($filterDisclosure) $filterDisclosure.open = false; }}>{tr('Show results', $language)}</button></footer>
            </div>
          </details>
          <div class="result-status"><strong class="sr-only">{tr(aggregateOpen ? 'Members' : 'Facility records', $language)}</strong><span role="status" aria-live="polite">{!aggregateOpen && (searchRefining || searchCountPending) ? publicResultsStatus : !aggregateOpen && listRefreshing ? tr(resultCount ? 'Searching · showing previous results' : 'Searching…', $language) : !aggregateOpen && (dataStatus === 'error' || dataStatus === 'unauthorized') && resultCount ? tr('Search unavailable · showing previous results', $language) : !aggregateOpen && (mode === 'candidate-preview' || mode === 'public-release') && candidateTotalCount !== null ? tr('{count} matching records · {shown} shown', $language).replace('{count}', new Intl.NumberFormat($language).format(candidateTotalCount)).replace('{shown}', new Intl.NumberFormat($language).format(resultCount)) : tr('{count} records loaded', $language).replace('{count}', new Intl.NumberFormat($language).format(resultCount))}</span></div>
          </div>
          {/if}
        </div>
      {#if !aggregateOpen && mode !== "synthetic" && mode !== "public-release" && (dataStatus === "unauthorized" || dataStatus === "error")}<p class="search-error search-list-recovery" hidden={resultsHidden || $mobileFiltersOpen} role="alert"><span>{tr(dataError, $language)}</span>{#if onRetrySearch}<button type="button" disabled={listRefreshing} onclick={onRetrySearch}>{tr('Retry', $language)}</button>{/if}</p>{/if}
      <div class="workspace-body" id="field-detail-content" hidden={$mobileFiltersOpen}>
        <div class="list-content" bind:this={listContent} hidden={resultsHidden}>
{#if aggregateOpen}<details
        class="reading-sheet aggregate-sheet"
        aria-labelledby="aggregate-title"
      ><summary>{aggregateContext.place}</summary>
        <button
          type="button"
          class="close"
          aria-label="Close aggregate and return to map"
          onclick={() => dispatch({ type: "aggregate", value: null })}>×</button
        >
        <p class="eyebrow">PRIVATE PREVIEW / MAP REFERENCE</p>
        <p class="aggregate-source">{aggregateContext.sourceText}</p>
        <h2 id="aggregate-title">{aggregateContext.place}</h2>
        <p class="place">{aggregateContext.treatment}</p>
        <dl>
          <div>
            <dt>Mapped members</dt>
            <dd>{aggregateRequestedCount}</dd>
          </div>
          <div>
            <dt>Loaded here</dt>
            <dd>{resultCount} records</dd>
          </div>
          <div>
            <dt>Member access</dt>
            <dd>Bounded to this map response</dd>
          </div>
        </dl>
        <p class="evidence-note">
          Use the Members panel to inspect the loaded records. Selecting a
          member opens its own evidence record.
        </p>
        {#if aggregateContext.locality}<p class="continuation-note">
            This preview has no reference-specific member cursor. Continue
            through the global, paginated search for this locality.
          </p>
          <button
            class="continue-members"
            type="button"
            onclick={browseAggregate}
            >Search all records for {aggregateContext.locality}</button
          >{:else}<p class="continuation-note">
            This preview has no reference-specific member cursor. Only the
            bounded map response is available here.
          </p>{/if}<button
          class="open-members"
          type="button"
          onclick={() => dispatch({ type: "list", value: true })}
          >Open member records</button
        >
      </details>{/if}
        {#if !publicMap && $placeSuggestions.length > 0}
          <section class="place-suggestions" aria-label={tr('Places', $language)}>
            <div class="results-heading"><strong>{tr('Places', $language)}</strong>{#if $placeSuggestions.length > 1}<button class="places-expand" type="button" aria-label={tr('Places', $language)} aria-expanded={$placesExpanded} onclick={() => placesExpanded.update(value => !value)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={$placesExpanded ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'}/></svg></button>{/if}</div>
            <ol>
              {#each $placeSuggestions as place, index (place.id)}
                <li class:extra-place={index > 0 && !$placesExpanded}><button type="button" onclick={(event) => { event.stopPropagation(); selectPlace(place); }}>
                  <strong>{place.label}</strong>
                  <small>{tr('Navigate to city centre · Natural Earth, not a facility location', $language)}</small>
                </button></li>
              {/each}
            </ol>
          </section>
        {/if}

        {#if aggregateOpen}<div class="member-context">
            <strong>{aggregateContext.place}</strong><span
              >{aggregateContext.treatment}</span
            ><small>Source context: {aggregateContext.sourceText}</small>
          </div>
          <p class="member-disclosure" role="status">
            Showing {resultCount} loaded member {resultCount === 1
              ? "record"
              : "records"} from this map reference. Members remain private-preview
            records.
          </p>{/if}{#if publicMap}<MobileSearchRecords fullPage={$mobileLayout} query={mapState.query} records={aggregateRecords} selectedId={recordDrawer?.id ?? mapState.selectedId} onselect={selectSearchRecord} recordhref={searchResultHref} onopenrecord={openResultPanel} beforeRecords={!phoneSearchOpen && !aggregateOpen && showSearchSuggestions ? inlineSearchSuggestions : undefined} />{:else}<RecordList
          records={aggregateRecords}
          selectedId={mapState.selectedId}
          onselect={selectSearchRecord}
        />{/if}{#if !aggregateOpen && !resultCount && !listRefreshing && !searchRefining && !searchRefinementError && (dataStatus === 'empty' || mode === 'synthetic')}{@render noSearchResults()}{/if}{#if aggregateOpen && aggregateLoading && !resultCount}<p class="list-empty" role="status">Loading members…</p>{/if}{#if mode !== "synthetic" && nextCursor && !aggregateOpen}<button
            type="button"
            disabled={pageLoading || listRefreshing}
            class="load-more"
            onclick={() => onLoadMore?.()}
            >{pageLoading ? tr('Loading…', $language) : (mode === 'candidate-preview' || mode === 'public-release') && candidateTotalCount !== null ? tr('Load more ({shown} of {total})', $language).replace('{shown}', String(resultCount)).replace('{total}', String(candidateTotalCount)) : tr('Load more records', $language)}</button
          >{:else if mode === "real-preview" && aggregateOpen && aggregateNextCursor}<button
            type="button"
            disabled={aggregateLoading}
            class="load-more"
            onclick={() => onLoadMoreAggregate?.()}
            >{aggregateLoading
              ? "Loading members…"
              : "Load more members"}</button
          >{/if}{#if aggregateOpen && aggregateError}<p
            role="alert"
            class="search-error"
          >
            {aggregateError}
          </p>{/if}
        </div>
    {#if !publicMap && active && mapState.selectedId && mode !== "synthetic" && detailStatus === "loading"}<section
        class="reading-sheet dossier"
        role="status"
        aria-label="Record evidence" hidden={detailCollapsed}
      >
        <header class="dossier-header"><button class="back-to-results" type="button" onclick={dismissSelection}>← {tr('Back to results', $language)}</button><button class="detail-close" type="button" aria-label={tr('Close record detail', $language)} onclick={dismissSelection}>×</button></header>
        <p class="dossier-message">Loading record evidence…</p>
      </section>{:else if !publicMap && active && mapState.selectedId && mode !== "synthetic" && (detailStatus === "error" || detailStatus === "unauthorized")}<section
        class="reading-sheet dossier"
        role="alert"
        aria-label="Record evidence" hidden={detailCollapsed}
      >
        <header class="dossier-header"><button class="back-to-results" type="button" onclick={dismissSelection}>← {tr('Back to results', $language)}</button><button class="detail-close" type="button" aria-label={tr('Close record detail', $language)} onclick={dismissSelection}>×</button></header>
        <p class="dossier-message">{detailError}</p>
      </section>{:else if !publicMap && active && mapState.selectedId && selected}<section class="reading-sheet dossier" aria-label="Record evidence" hidden={detailCollapsed}>
        <header class="dossier-header"><button class="back-to-results" type="button" onclick={dismissSelection}>← {tr('Back to results', $language)}</button><button class="detail-close" type="button" aria-label={tr('Close record detail', $language)} onclick={dismissSelection}>×</button></header>
        {#if aggregateOpen}<button type="button" class="back" onclick={dismissSelection}>← Members</button>{/if}
        <RecordDetail record={selected} presentation="rail" fullRecordHref={facilityPageHref} onshowmap={selected.latitude !== null && selected.longitude !== null ? showSelectedOnMap : undefined} />
      </section>{/if}
      </div>
    </aside>
    </div>
    {#if recordDrawer}
      {@const viewerRecord = recordDrawer}
      {@const previousId = viewerRecord.ids[drawerResultIndex - 1]}
      {@const nextId = viewerRecord.ids[drawerResultIndex + 1]}
      <FloatingRecordViewer width={mapWidth} height={$workspaceHeight} searchWidth={searchDockWidth}
        hidden={phoneSearchOpen} bind:preferredFrame={recordViewerFrame} bind:element={recordPanel} onclose={closeRecordPanel}>
        {#snippet children(moveControl, closeControl)}
          <PublicRecord embedded {moveControl} {closeControl} id={viewerRecord.id} profile="official" releaseId={viewerRecord.releaseId}
            neighborIds={neighboringRecordIds(viewerRecord.ids, drawerResultIndex)}
            returnMapHref={viewerRecord.returnMapHref}
            previousResultHref={previousId ? resultRecordHref(previousId, viewerRecord.releaseId, viewerRecord.returnMapHref) : undefined}
            nextResultHref={nextId ? resultRecordHref(nextId, viewerRecord.releaseId, viewerRecord.returnMapHref) : undefined}
            onnextpage={!nextId && canExtendDrawer ? loadNextDrawerResult : undefined} nextPageBusy={Boolean(drawerPageRequest) || pageLoading} nextPageError={drawerPageError}
            onresultstep={stepRecordPanel} standaloneHref={resultRecordHref(viewerRecord.id, viewerRecord.releaseId, viewerRecord.returnMapHref)}
            onopenstandalone={rememberStandaloneRecord} onopenmap={showDrawerRecordOnMap} onrecord={centerLoadedDrawerRecord} cacheContext={publicReleaseIdentity} />
        {/snippet}
      </FloatingRecordViewer>
    {/if}
  </div>
</section>

<style>
  .public-map { --map-search-height: 44px; --search-gap: .5rem; --search-inset: .75rem; }
  .search-tip { position: absolute; z-index: 1; inset: calc(100% + .35rem) 0 auto 0; width: max-content; max-width: 100%; }
  .pin-tip { position: absolute; z-index: 3; width: 224px; transform: translateY(-100%); }
  .pin-tip::after { position: absolute; top: calc(100% - 1px); left: var(--pin-tip-arrow); transform: translateX(-50%);
    border: 5px solid transparent; border-top-color: var(--panel); content: ''; pointer-events: none; }
  .legend-tip { position: absolute; bottom: calc(100% + .35rem); right: 0; width: 224px; }
  .results-tip { flex: none; padding: .3rem .6rem; border-bottom: 1px solid var(--line); }
  .map-legend { position: absolute; z-index: 12; right: .75rem; bottom: 2rem; display: grid; justify-items: end; gap: .5rem; }
  .map-legend aside { width: min(24rem, calc(100vw - 1.5rem)); max-height: min(27rem, calc(100dvh - 9rem)); overflow: auto; overscroll-behavior: contain; border: 1px solid var(--line); border-radius: var(--map-overlay-radius); background: var(--panel); color: var(--ink); box-shadow: 0 .5rem 1.25rem #0002; }
  .map-legend header { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; padding-inline: .8rem .35rem; border-bottom: 1px solid var(--line); background: var(--panel); font-size: .875rem; }
  .map-legend button { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
  .map-legend button:hover { background: var(--panel-hover); }
  .map-legend .legend-trigger { border: 1px solid var(--line); background: var(--panel); color: var(--ink); box-shadow: 0 3px 14px #0002; }
  .legend-trigger { --map-control-icon-size: 1.35rem; }
  .map-legend-content { padding: .65rem .8rem; --pin-legend-row-height: 2.25rem; --pin-legend-row-padding: .2rem .4rem; --pin-legend-font-size: .75rem; }
  .search-island { display: flex; flex: 1; min-width: 0; }
  .public-map .map-toolbar { z-index: 7; gap: 0; border: 0; background: transparent; box-shadow: none; }
  .public-map .search-island { border: 1px solid var(--line); border-radius: 999px; overflow: hidden; background: var(--panel); box-shadow: 0 3px 14px #0002; pointer-events: auto; }
  .search-island :is(.search-toggle, .public-search-close):focus-visible { outline-offset: -3px; }
  .public-map .desktop-search .search-toggle:focus { outline: none; box-shadow: none; }
  .public-map .desktop-search .search-toggle:focus-visible :global(svg) { color: var(--focus); stroke-width: 2.4; }
  .public-map .desktop-search .search-toggle.search-submit { width: auto; padding-inline: .7rem; color: var(--ink); font-size: .8125rem; font-weight: 650; }
  .public-map .desktop-search .search-toggle.search-submit:focus-visible { outline: 2px solid var(--focus); }
  .public-map .desktop-search { position: relative; }
  .public-map .desktop-search .search { margin: 0; padding: 0; outline: none; }
  .public-map .desktop-search .search:has(input:focus-visible) { background: var(--panel-selected); }
  .public-map .desktop-search .search:has(input:focus-visible) .search-toggle :global(svg) { color: var(--ink); stroke-width: 2.4; }
  .public-map .desktop-search .query-box { display: flex; align-items: center; width: 100%; min-width: 0; padding: 0; border: 0; outline: 0; }
  .public-map .desktop-search .query-box input { flex: 1; min-width: 0; padding-inline: .25rem; outline: 0; }
  .clear-query { flex: none; min-width: 44px; min-height: 44px; padding: 0 .5rem; border: 0; background: transparent; color: var(--muted); font: inherit; font-size: .75rem; cursor: pointer; }
  .public-map .results .search-autocomplete { position: static; width: auto; max-width: none; max-height: 14rem; border: 0; border-bottom: 1px solid var(--line); box-shadow: none; overscroll-behavior: contain; }
  .public-map .results .query-hint { margin: 0; padding: .65rem; }
  .public-filter-button, .public-search-close, .results-expand { min-height: 44px; min-width: 44px; padding: 0 .65rem; border: 0; background: var(--panel); color: var(--ink); font: inherit; cursor: pointer; }
  .public-search-close { display: grid; place-items: center; width: 44px; border-left: 1px solid var(--line); }
  .public-filter-button:hover, .public-filter-button[aria-expanded="true"], .public-search-close:hover, .results-expand:hover, .clear-query:hover { background: var(--panel-hover); }
  .public-filter-button { display: inline-flex; align-items: center; justify-content: center; gap: .35rem; min-width: 5.5rem; }
  .public-filter-button span { color: var(--muted); }
  .public-filter-button { --map-control-icon-size: 15px; }
  .public-filter-button svg { width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
  .public-filter-panel { display: flex; flex: 1; flex-direction: column; min-height: 0; min-width: 0; }
  .workspace.public-map .map-tool-shell .results {
    inset: calc(var(--map-search-height) + 2px + var(--search-gap)) 0 auto;
    width: 100%; height: auto;
    max-height: min(28rem, calc(100% - var(--map-search-height) - 2px - var(--search-gap)));
    border: 1px solid var(--line); border-radius: var(--map-overlay-radius); overflow: hidden;
  }
  .workspace.public-map .results.rail-collapsed { display: none; }
  .workspace.stacked-popup .map-tool-shell .results { max-height: min(var(--results-height), max(0px, calc(var(--visual-workspace-height) - 4.25rem))); }
  .public-results-heading { display: flex; align-items: center; justify-content: space-between; gap: .35rem; min-height: 44px; flex: none; padding-inline-start: .8rem; border-bottom: 1px solid var(--line); }
  .public-results-heading p { min-width: 0; margin: 0; font-size: .8125rem; line-height: 1.35; }
  .public-results-heading p { color: var(--ink-secondary); font-variant-numeric: tabular-nums; }
  .results-query-label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .75rem; color: var(--muted); }
  .search-refinement-error { flex: none; margin: 0; padding: .2rem .8rem; border-bottom: 1px solid var(--line); color: var(--ink-secondary); font-size: .75rem; line-height: 1.4; }
  .public-results-heading.filter-heading { padding-inline-start: 0; }
  .filter-heading .public-filter-button { background: var(--panel-hover); font-size: .8125rem; }
  .filter-heading .public-filter-button:hover { background: var(--panel-selected); }
  .results-actions { display: flex; align-items: center; flex: none; margin-inline-start: auto; }
  .results-actions button { font-size: .8125rem; }
  .results-expand { display: inline-flex; align-items: center; gap: .25rem; max-width: 6.5rem; color: var(--muted); }
  .results-expand svg { width: 13px; height: 13px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; }
  .map-summary { position: absolute; z-index: 4; top: 48%; left: 50%; transform: translate(-50%, -50%); width: min(var(--popup-width), calc(100% - 24px)); border: 1px solid #d5d1c7; border-radius: var(--map-overlay-radius); background: #faf8f1; color: #262421; box-shadow: 0 5px 18px #0003; font: .875rem/1.5 var(--ui-font); overflow-wrap: anywhere; }
  .map-summary-content { box-sizing: border-box; max-height: var(--popup-height, none); overflow: auto; overscroll-behavior: contain; padding: .85rem 1rem; }
  .map-summary-anchored { top: var(--popup-y); left: var(--popup-x); transform: translate(-50%, -100%); }
  .map-summary-anchored::after { position: absolute; top: 100%; left: var(--popup-arrow); width: 0; height: 0; border: .5rem solid transparent; border-top-color: #faf8f1; transform: translateX(-50%); content: ''; }
  .map-summary-below { transform: translateX(-50%); }
  .map-summary-below::after { top: auto; bottom: 100%; border-top-color: transparent; border-bottom-color: #faf8f1; }
  .map-summary .summary-title { display: block; padding-inline-end: 1.5rem; font-size: .9375rem; line-height: 1.2; font-weight: 650; }
  .map-summary p { margin: .25rem 0; font-size: .75rem; }
  .map-summary .summary-locality { margin-bottom: .55rem; font-size: .8125rem; }
  .map-summary .summary-category { color: #111; font-weight: 700; }
  .map-summary .popup-description { max-height: 6em; overflow: auto; margin-block-end: 0; }
  .landscape-summary .map-summary-content { padding: .55rem .65rem; }
  .landscape-summary .popup-description { max-height: 3em; }
  .map-summary a, .map-summary button { color: inherit; font: inherit; }
  .summary-record-actions { display: flex; align-items: center; gap: .4rem; margin-block-start: .65rem; }
  .map-summary .summary-record-link { --record-action-icon-size: .9375rem; display: flex; flex: 1; align-items: center; justify-content: center; gap: .4rem; box-sizing: border-box; min-width: 0; min-height: 32px; padding: .3rem .6rem; border: 1px solid #262421; border-radius: 3px; background: #262421; color: #faf8f1; font-size: .8125rem; font-weight: 600; line-height: 1.35; text-align: center; text-decoration: none; }
  .map-summary .summary-record-link:hover { background: #44403a; border-color: #44403a; }
  .map-summary .summary-side-link { flex: 0 1 auto; min-height: 28px; padding: .25rem .45rem; border-color: #d5d1c7; background: #fff; color: #262421; font-size: .75rem; }
  .map-summary .summary-side-link:hover { background: #f0ece3; border-color: #6c6659; }
  .map-summary .summary-record-link:focus-visible { outline: 2px solid #262421; outline-offset: 2px; }
  @media (pointer: coarse) { .map-summary .summary-record-link { min-height: 44px; } }
  .summary-close { border: 0; background: none; cursor: pointer; }
  .map-summary .summary-close { position: absolute; top: 0; right: 0; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; }
  .map-summary .summary-close:hover { background: #24221c0d; }
  @media (max-width:40rem) {
    .public-map .map-toolbar { position: relative; inset: auto; width: 100%; max-width: none; transform: none; }
    .public-map .desktop-search { display: grid; }
    .public-map .desktop-search .search input { appearance: none; font-size: 16px; }
    .public-map .map-toolbar.phone-search {
      position: fixed;
      inset: var(--search-top, 0px) 0 auto;
      z-index: 10;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      height: var(--search-height, 100dvh);
      align-items: stretch;
      padding: max(.65rem, env(safe-area-inset-top)) max(.65rem, env(safe-area-inset-right)) env(safe-area-inset-bottom) max(.65rem, env(safe-area-inset-left));
      border: 0;
      box-shadow: none;
      pointer-events: none;
    }
    /* Keep the map out of the backdrop of translucent iOS browser controls. */
    .phone-search::before { content: ''; position: fixed; inset: 0; z-index: -1; background: rgba(20, 20, 20, .8); pointer-events: auto; }
    .phone-search .search-island { grid-row: 1; }
    .public-map .phone-search .desktop-search .search {
      background: var(--panel-hover);
      padding-right: 0;
    }
    .phone-search-workspace {
      grid-row: 2;
      display: flex;
      flex-direction: column;
      min-height: 0;
      margin-top: var(--search-gap);
      border: 1px solid var(--line);
      border-radius: var(--map-overlay-radius);
      background: var(--panel);
      overflow: hidden;
      pointer-events: auto;
    }
    .phone-search-workspace .search-autocomplete { position: static; width: auto; max-width: none; max-height: none; border: 0; box-shadow: none; }
    .phone-search-workspace .search-autocomplete, .phone-search-results { min-height: 0; overflow: auto; overscroll-behavior: contain; }
    .phone-search-results .filter-chips { padding: .35rem 0; }
    .phone-search-results .load-more { margin: .6rem .8rem; }
    .phone-search .query-hint { margin: 0; padding: .6rem .7rem; }
    .phone-search .search-autocomplete button { min-height: 48px; border-bottom: 1px solid var(--line); }
    .phone-search .search-autocomplete strong { min-width: 0; font-size: .9375rem; overflow-wrap: anywhere; }
    .workspace.public-map .map-tool-shell .results.typing { display: none; }
    .workspace.public-map .map-tool-shell .results { max-height: min(var(--results-height), max(0px, calc(var(--visual-workspace-height) - 4.25rem))); }
    .public-map .map-stage :global(.maplibregl-ctrl-bottom-right) { bottom: .35rem; }
    .public-results-heading p { font-size: .8125rem; }
    .results-actions button { padding-inline: .35rem; }
  }
  .active-search-filters { padding-block: .65rem .15rem; }
  .active-search-filters h3 { margin: 0 0 .35rem; font-size: .9375rem; font-weight: 600; }
  .active-search-filters .filter-chips { padding: 0; }
  .active-search-filters button { min-height: 36px; margin: 0; font-size: .8125rem; }
  .search-error button { min-height:44px;min-width:44px;padding:8px;border:0;background:transparent;color:inherit;font:inherit;text-decoration:underline;cursor:pointer; }
  .search-error button:focus-visible { outline:2px solid var(--focus,var(--ink));outline-offset:-2px; }
  .field-view {
    --mobile-toolbar-inset: .4rem;
    --mobile-toolbar-gap: .4rem;
    --mobile-toolbar-top: .45rem;
    --mobile-toolbar-height: 4rem;
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--page);
    color: var(--ink);
    font: .875rem/1.5 var(--ui-font);
  }
  .field-view * { box-sizing: border-box; }
  .field-masthead { flex: 0 0 auto; }
  .field-view :global(.masthead) { position: relative; z-index: 6; flex: 0 0 auto; }
  .map-stage { position: relative; flex: 1 1 auto; min-height: 0; padding: 0; }
  .map-stage :global(.map-surface), .map-stage :global(.map-host) { position: absolute; inset: 0; }
  .map-stage :global(.map-host) { isolation: isolate; }
  .workspace .map-stage :global(.map-diagnostics) { left:auto;right:.65rem;width:min(25rem,calc(100% - 1.3rem)); }
  .search { display: flex; align-items: center; gap: .65rem; min-width: 0; height: 3.25rem; padding: 0 3.25rem 0 1rem; outline: 1px solid var(--ink); outline-offset: -1px; }
  .search label, .results > header strong, .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .search { --record-action-icon-size: 1.1rem; }
  .search :global(svg) { stroke-width: 1.6; color: var(--muted); }
  .search input { width: 100%; min-width: 0; height: 100%; padding: 0; border: 0; color: var(--ink); background: transparent; font: inherit; font-size: .875rem; }
  .search input::placeholder { color: var(--muted); opacity: 1; }
  .search input:focus-visible { outline: 0; }
  .search:focus-within { outline: 2px solid var(--ink); outline-offset: -2px; }
  .search-tools { display: grid; grid-template-columns: minmax(0, 1fr); flex: 0 0 auto; }
  .search-toolbar { position: relative; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .filters { min-width: 0; }
  .filters summary { display: flex; align-items: center; gap: .4rem; width: fit-content; max-width: 8rem; min-height: 2.75rem; padding: .4rem .75rem; list-style: none; font-size: .75rem; cursor: pointer; }
  .filters summary > svg { width: .9rem; height: .9rem; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
  .filters summary::after { content: ""; width: .3rem; height: .3rem; margin-left: .15rem; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg) translateY(-2px); }
  .filters[open] summary::after { transform: rotate(225deg) translate(-2px, -1px); }
  .filters summary::-webkit-details-marker { display: none; }
  .filters summary b { min-width: 1.25rem; padding: 0 .3rem; background: var(--panel-selected); text-align: center; font-weight: 500; font-variant-numeric: tabular-nums; }
  .filter-sheet { --filter-safe-bottom:env(safe-area-inset-bottom);position: absolute; z-index: 8; top: 100%; left: -1px; right: -1px; box-sizing:border-box;height:var(--filter-available-height,50dvh);max-height:var(--filter-available-height,50dvh); overflow: auto; overscroll-behavior: contain; padding: .25rem 1rem 1rem; border: 1px solid var(--line); background: var(--panel); box-shadow: 0 .7rem 1.5rem #0002; }
  .filter-sheet fieldset { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(11rem, 100%), 1fr)); gap: .1rem .75rem; margin: .8rem 0 0; padding: .6rem 0 0; border: 0; border-top: 1px solid var(--line); }
  .filter-sheet legend { padding: 0 .5rem 0 0; color: var(--muted); font-size: .75rem; font-weight: 500; }
  .filter-sheet label { display: flex; align-items: center; gap: .6rem; min-height: 2.75rem; padding: .3rem .1rem; font-size: .8rem; line-height: 1.4; overflow-wrap: anywhere; cursor: pointer; }
  .filter-sheet input[type="checkbox"], .filter-sheet input[type="radio"] { inline-size: 1rem; block-size: 1rem; flex: none; accent-color: var(--ink); }
  .filter-sheet .clear-filters { width: 100%; margin-top: .8rem; text-align: left; text-decoration: underline; text-underline-offset: .25rem; }
  .category-key { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; margin: .8rem 0 .4rem; color: var(--muted); font-size: .65rem; }
  .category-key i { width: .55rem; height: .55rem; border-radius: 50%; background: #c83232; }
  .category-key .pig { background: #8c8c8c; }
  .category-key .dairy { background: #7f5c9c; }
  .category-key .processing { background: #ccb44f; }
  .category-key .laboratory { background: #d47b30; }
  .category-key .aquaculture { background: #39804e; }
  .status { position: absolute; z-index: 4; top: 50%; left: 50%; max-width: min(30rem, calc(100% - 2rem)); padding: 1rem; border: 1px solid var(--line); background: var(--panel); transform: translate(-50%, -50%); }
  .search-toggle { position: absolute; z-index: 4; top: 0; left: 0; display: flex; align-items: center; gap: .75rem; min-width: 15rem; min-height: 3.25rem; padding: .6rem 1rem; border: 1px solid var(--line); background: var(--panel); color: var(--ink); text-align: left; cursor: pointer; }
  .results { position: absolute; z-index: 5; top: 1.5rem; bottom: 2rem; left: 1.5rem; display: flex; flex-direction: column; width: min(35rem, calc(100% - 3rem)); min-height: 0; border: 1px solid var(--line); background: var(--panel); }
  .rail-resize { position: absolute; z-index: 2; top: 0; right: -.45rem; bottom: 0; width: .9rem; padding: 0; border: 0; background: transparent; cursor: ew-resize; touch-action: none; }
  .rail-resize::after { content: ""; position: absolute; top: 45%; left: .34rem; width: 2px; height: 2.5rem; background: var(--muted); opacity: .6; }
  .results > header { position: absolute; z-index: 2; top: .25rem; right: .25rem; }
  .results > header button { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; padding: 0; border: 0; color: var(--muted); background: transparent; font: 400 1.3rem/1 var(--ui-font); cursor: pointer; }
  .results :global(.record-list) { flex:0 0 auto;min-height:auto;overflow:visible;border:0;background:transparent; }
  .results :global(.record-list h2) { display: none; }
  .results :global(.record-list ol) { margin: 0; padding: 0; list-style: none; }
  .results :global(.record-list li) { border: 0; }
  .results :global(.record-list button) { width: 100%; padding: var(--result-row-padding, 16px) 1rem; border: 0; border-bottom: 1px solid var(--line); color: var(--ink); background: transparent; text-align: left; }
  .results :global(.record-list button:hover) { background: var(--panel-hover); }
  .results :global(.record-list button.active) { background: var(--panel-selected); }
  .results :global(.record-list button:focus-visible) { outline: 2px solid var(--ink); outline-offset: -2px; }
  .results :global(.record-list strong) { font: 500 calc(.8125rem * var(--result-type-scale, 1))/1.45 var(--ui-font); overflow-wrap: anywhere; }
  .results :global(.record-list small) { display: block; margin-top: .3rem; color: var(--muted); font: 400 calc(.6875rem * var(--result-type-scale, 1))/1.5 var(--ui-font); overflow-wrap: anywhere; }
  .results-heading { display: flex; flex: 0 0 auto; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: .2rem .75rem; padding: .7rem 1rem; border-bottom: 1px solid var(--line); font-size: .6875rem; }
  .results-heading strong { font-weight: 500; }
  .result-status { position: absolute; top: 0; right: .75rem; display: flex; align-items: center; justify-content: flex-end; min-height: 2.75rem; width: calc(100% - 8.5rem); padding: .25rem 0; color: var(--muted); text-align: right; font-size: .625rem; line-height: 1.4; font-variant-numeric: tabular-nums; pointer-events: none; }
  .place-suggestions { flex: 0 0 auto; max-height: min(12rem, 32dvh); overflow-y: auto; border-bottom: 1px solid var(--line); }
  .place-suggestions ol { margin: 0; padding: 0; list-style: none; }
  .place-suggestions li + li { border-top: 1px solid var(--line); }
  .place-suggestions button { display: block; width: 100%; padding: .8rem 1rem; border: 0; color: var(--ink); background: transparent; text-align: left; cursor: pointer; }
  .place-suggestions button:hover { background: var(--panel-hover); }
  .place-suggestions strong, .place-suggestions small { display: block; }
  .place-suggestions strong { font-size: .8125rem; font-weight: 500; }
  .place-suggestions small { margin-top: .2rem; color: var(--muted); font-size: .6875rem; line-height: 1.5; }
  .load-more, .filter-sheet button, .open-members, .continue-members, .back { min-height: 2.75rem; padding: .55rem .75rem; border: 1px solid var(--line); color: var(--ink); background: transparent; font: inherit; font-size: .75rem; cursor: pointer; }
  .load-more { flex: 0 0 auto; width: calc(100% - 2rem); margin: .65rem 1rem; }
  .load-more:disabled { opacity: .55; cursor: default; }
  .search-error { margin: .75rem 1rem; color: var(--ink); font-size: .75rem; line-height: 1.5; }
  .reading-sheet { position: absolute; z-index: 5; top: 0; right: 0; bottom: 0; width: min(25rem, calc(100% - 3rem)); padding: 1.5rem; border-left: 1px solid var(--line); background: var(--page); overflow: auto; overscroll-behavior: contain; }
  .close { position: absolute; top: .65rem; right: .65rem; width: 2.75rem; height: 2.75rem; border: 0; color: var(--ink); background: transparent; font-size: 1.25rem; cursor: pointer; }
  .reading-sheet h2 { margin: 1rem 2rem .5rem 0; font: 500 1.8rem/1.15 var(--ui-font); letter-spacing: -.035em; overflow-wrap: anywhere; }
  .reading-sheet p { color: var(--muted); }
  .dossier { padding: 0; }
  .dossier-header { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; min-height: 3.5rem; gap: .5rem; padding: .35rem .6rem; border-bottom: 1px solid var(--line); background: var(--page); font-size: .75rem; }
  .dossier-header button { min-width: 2.75rem; min-height: 2.75rem; border: 0; color: var(--muted); background: transparent; font-size: 1.25rem; cursor: pointer; }
  .dossier-message { margin: 1.5rem; }
  .eyebrow { margin: 0 0 .3rem; color: var(--muted); font: .625rem/1.5 var(--ui-font); letter-spacing: .08em; }
  .place { margin-top: 0; }
  .reading-sheet dl { margin: 1.3rem 0; }
  .reading-sheet dl div { display: grid; grid-template-columns: 7rem minmax(0, 1fr); gap: .7rem; padding: .7rem 0; border-top: 1px solid var(--line); }
  .reading-sheet dt { color: var(--muted); font-size: .75rem; }
  .reading-sheet dd { margin: 0; font-size: .8125rem; line-height: 1.5; overflow-wrap: anywhere; }
  .evidence-note { padding: .8rem 0; border-top: 1px solid var(--line); font-size: .75rem; line-height: 1.5; }
  .open-members, .continue-members { width: 100%; margin: .3rem 0; }
  .member-context { display: grid; gap: .25rem; padding: .8rem 1rem; border-bottom: 1px solid var(--line); background: var(--panel-selected); }
  .member-context strong { font-size: .8125rem; font-weight: 500; }
  .member-context span, .member-context small { color: var(--muted); font-size: .6875rem; line-height: 1.5; }
  .member-disclosure { margin: 0; padding: .8rem 1rem; border-bottom: 1px solid var(--line); color: var(--muted); font-size: .6875rem; line-height: 1.5; }
  .aggregate-source { margin: .3rem 2rem .25rem 0; color: var(--muted); font: .75rem/1.5 var(--ui-font); }
  .back { margin: .8rem 1.5rem 0; }
  .continuation-note { margin: .6rem 0; font-size: .75rem; line-height: 1.5; }
  .search-toggle:hover, .filters summary:hover, .results > header button:hover, .dossier-header button:hover, .close:hover, .load-more:hover:not(:disabled), .filter-sheet button:hover, .back:hover, .open-members:hover, .continue-members:hover { background: var(--panel-hover); }
  button:focus-visible, summary:focus-visible, .filter-sheet input:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; }
  .rail-resize:focus-visible { outline-offset: -3px; }
  .field-view [hidden] { display: none !important; }
  .workspace { position: relative; display: block; grid-template-columns: none; grid-template-rows: none; flex: 1 1 auto; min-height: 0; height: auto; border: 0; }
  .workspace-open { display:block; }
  .workspace .map-stage { width: 100%; height: 100%; min-width: 0; min-height: 0; }
  .workspace-open .map-stage { grid-column: 2; grid-row: 1; }
  .workspace .results { position:absolute;inset:0 auto 0 0;width:var(--workspace-width);max-width:none;min-width:0;min-height:0;border:0;border-right:1px solid var(--line);background:var(--panel); }
  .workspace .results > header { z-index: 5; }
  .workspace .results.rail-collapsed, .workspace .results.map-preview { display:none; }
  .mobile-sheet-control { display:none; }
  .results :global(.record-list strong) { font-size:calc(.9375rem * var(--result-type-scale,1)); }
  .results :global(.record-list small) { font-size:calc(.75rem * var(--result-type-scale,1)); }
  .workspace-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
  .list-content { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; }
  .list-content > :global(*) { flex-shrink:0; }
  .list-empty { margin: 1rem; color: var(--muted); font-size: .8125rem; }
  .workspace .reading-sheet { position: relative; inset: auto; width: 100%; max-width: none; border: 0; background: var(--panel); }
  .workspace .dossier { flex: 1 1 auto; min-height: 0; padding: 0; overflow: auto; scroll-padding-top:4rem; }
  .workspace .dossier-header { position: sticky; top: 0; display: flex; flex-wrap: wrap; gap: .5rem; padding: .35rem .75rem; background: var(--panel); }
  .workspace .dossier-header .back-to-results { flex: 0 1 auto; padding: .35rem .4rem; min-height: 2.75rem; border: 0; font: inherit; font-size: .75rem; color: var(--muted); background: transparent; }
  .workspace .dossier-header > button:last-child { margin-left: auto; }
  .workspace .reading-sheet.aggregate-sheet { flex: 0 0 auto; margin: 0; padding: .75rem 1rem; border-bottom: 1px solid var(--line); }
  .aggregate-sheet > summary { min-height: 2.75rem; padding: .5rem 2.5rem .5rem 0; font-size: .8125rem; cursor: pointer; }
  .workspace .aggregate-sheet h2 { font-size: 1.2rem; }
  .search-tools { position: relative; background: var(--panel); z-index: 3; }
  .search-autocomplete { position: absolute; top: 3.25rem; left: .6rem; right: .6rem; z-index: 9; max-height: min(20rem, 45dvh); overflow: auto; padding: .3rem; border: 1px solid var(--line); background: var(--panel); box-shadow: 0 .5rem 1rem #0002; }
  .search-autocomplete button { display: flex; align-items: center; justify-content: space-between; gap: 1rem; width: 100%; min-height: 2.75rem; padding: .55rem .7rem; border: 0; text-align: left; background: transparent; color: var(--ink); font: inherit; }
  .search-autocomplete button:hover { background: var(--panel-hover); }
  .search-autocomplete button[aria-selected="true"] { background: var(--panel-selected); }
  .search-autocomplete strong { font-size: .8125rem; font-weight: 500; }
  .search-autocomplete small { color: var(--muted); font-size: .6875rem; }
  .workspace.public-map .search-autocomplete.inline-suggestions { position: static; max-height: none; padding: 0; overflow: visible; border: 0; background: transparent; box-shadow: none; }
  .inline-suggestions button { min-height: 3rem; padding-inline: .85rem; border-bottom: 1px solid var(--line); }
  .list-empty p { margin: 0; }
  .list-empty .public-filter-button { margin-top: .4rem; background: var(--panel-hover); }
  .filter-chips { display: flex; flex-wrap: wrap; gap: .4rem; padding: 0 1rem .65rem; }
  .filter-chips:empty { display: none; }
  .filter-chips button { display: inline-flex; align-items: center; gap: .6rem; max-width: 100%; min-height: 1.9rem; padding: .2rem .5rem; border: 1px solid var(--line); color: var(--ink); background: transparent; font-size: .6875rem; line-height: 1.4; text-align: left; overflow-wrap: anywhere; }
  .filter-chips span { flex: none; color: var(--muted); font-size: 1rem; }
  .search-toolbar { display: flex; align-items: center; gap: .5rem; min-height: 2.75rem; padding-right: .4rem; }
  .scope-chip { display:inline-flex;align-items:center;gap:.4rem;flex:0 0 auto;min-height:32px;padding:.25rem .4rem;border:1px solid var(--line);color:var(--ink);background:transparent;font:inherit;font-size:.6875rem;cursor:pointer; }
  .scope-chip > span:first-child { white-space:nowrap; }
  .scope-chip > span:last-child { color:var(--muted);font-size:1rem; }
  .filters { flex: 0 0 auto; }
  .filters summary { max-width: none; }
  .result-status { position: static; width: auto; min-width: 0; min-height: auto; margin-left: auto; padding: .25rem 0; text-align: right; font-size: .6875rem; }
  .place-suggestions .results-heading { min-height:44px;align-items:center;flex-wrap:nowrap;gap:.35rem;padding:0 .8rem; }
  .place-suggestions .places-expand { display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:0;color:var(--ink);background:transparent; }
  .place-suggestions .places-expand svg { display:block;width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round; }
  .place-suggestions .extra-place { display:none; }
  .place-suggestions li { display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center; }
  .place-suggestions li > button { min-width:0;min-height:44px;overflow-wrap:anywhere; }
  @media (max-width: 60rem) {
    .search-toolbar { flex-wrap: wrap; gap: 0 .25rem; }
    .result-status { flex: 1 1 5rem; }
    .workspace .dossier-header .back-to-results { flex: 1 1 calc(100% - 3.5rem); }
    .workspace .dossier-header > button:last-child { flex: 0 0 2.75rem; }
  }
  @media (max-width: 40rem) {
    .workspace, .workspace-open { display:block;flex:0 1 var(--visual-workspace-height);height:var(--visual-workspace-height);max-height:var(--visual-workspace-height); }
    .workspace.mobile-discovery.keyboard-map-held { flex-shrink: 0; }
    .workspace .map-stage, .workspace-open .map-stage { grid-column:1;grid-row:1; }
    .workspace .results { position:absolute;inset:auto 0 0;width:100%;height:var(--mobile-sheet-height,56px);border-right:0;border-top:1px solid var(--line);border-radius:12px 12px 0 0; }
    .map-stage :global(.maplibregl-ctrl-bottom-left), .map-stage :global(.maplibregl-ctrl-bottom-right) { left:auto;right:.5rem;bottom:calc(var(--mobile-sheet-height,56px) + .15rem); }
    .map-stage :global(.maplibregl-ctrl-attrib) { box-sizing:border-box;width:128px;margin:0;white-space:normal;overflow-wrap:anywhere; }
    .workspace .map-stage :global(.map-diagnostics) { left:.65rem;right:auto;width:calc(100% - 1.3rem);bottom:calc(var(--mobile-sheet-height,56px) + .4rem);max-height:calc(100% - var(--mobile-sheet-height,56px) - 1rem); }
    .workspace .results.rail-collapsed, .workspace .results.map-preview { display:flex; }
    .mobile-sheet-control { display:block;flex:0 0 auto; }
    .workspace.detail-active .results { padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
    .workspace .reading-sheet.dossier { position: relative; inset: auto; width: 100%; height: auto; max-height: none; padding: 0; }
    .search-toggle { display:none; }
    .workspace .results > header { top:2.9rem; }
    .workspace .results.rail-collapsed .workspace-body,.workspace .results.map-preview .workspace-body { display:none; }
    .rail-resize { display: none; }
    .search input { font-size: 1rem; }
    .filter-sheet label { min-height: 2.75rem; }
    .workspace .aggregate-sheet dl, .workspace .aggregate-sheet .evidence-note, .workspace .aggregate-sheet .open-members { display: block; }
    .place-suggestions .results-heading { min-height: 2.75rem; gap: .4rem; padding: 0 .65rem; }
    .place-suggestions li { display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center; }
    .place-suggestions li > button { min-width: 0; min-height: 2.75rem; padding: .45rem .65rem; }
    .place-suggestions strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .place-suggestions small { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
    .workspace .dossier-header { padding-top: .35rem; }
    .filter-chips button { min-height:2.75rem;font-size:.75rem; }
    .result-status { font-size:.75rem; }
    .scope-chip { min-height:44px; }
    .search-toolbar { gap:0 .4rem;padding-right:.75rem; }
  }
  @media (pointer: coarse) { .filter-chips button { min-height: 2.75rem; } }
  @media(max-width:40rem) and (max-height:700px) {
    .search { height:44px; }
    .results :global(.record-list button) { padding-block:8px; }
  }

/* Public search floats over the map. The legacy preview keeps its resizable rail. */
.map-tool-shell { position:absolute;z-index:5;top:1rem;left:1.5rem;width:clamp(28rem,var(--workspace-width),calc(100% - 3rem));max-width:calc(100% - 3rem);height:calc(100% - 2rem);pointer-events:none; }
.public-map .map-tool-shell { position: absolute; inset: var(--search-inset) auto var(--search-inset) var(--search-inset); width: var(--search-dock-width); max-width: none; height: auto; }
.public-map .map-tool-shell.search-in-front { z-index: 12; }
@media (min-width: 40.001rem) {
  .public-map { --map-search-height: 40px; }
  .public-map .map-tool-shell .desktop-search .search,
  .public-map .map-tool-shell .desktop-search .search input,
  .public-map .map-tool-shell .desktop-search .search-toggle { height: 40px; min-height: 40px; }
  .public-map .map-tool-shell .desktop-search .search input { font-size: .75rem; }
  .public-map .map-tool-shell .public-search-close,
  .public-map .map-tool-shell .clear-query,
  .public-map .map-tool-shell .public-filter-button,
  .public-map .map-tool-shell .public-results-heading { min-height: 40px; }
}
.map-toolbar { position:relative;display:flex;align-items:stretch;width:100%;max-width:100%;border:1px solid var(--line);background:var(--panel);box-shadow:0 3px 14px #0002;pointer-events:auto; }
.desktop-search { flex:1;min-width:0; }
.desktop-search .search { height:44px;padding:0 .8rem 0 0;gap:0; }
.desktop-search .search-toggle { position:static;display:grid;place-items:center;min-width:44px;width:44px;height:44px;min-height:44px;padding:0;border:0;background:transparent; }
.desktop-search .search-toggle:hover { background:var(--panel-hover); }
.desktop-search .search input { height:44px;font-size:.8125rem; }
.desktop-search .search-autocomplete { top:100%;left:-1px;right:-1px; }
.workspace .map-tool-shell .results { top:45px;bottom:0;left:0;width:100%;border:1px solid var(--line);border-top:0;pointer-events:auto;box-shadow:0 7px 16px #0002; }
.workspace .map-tool-shell .results > header { top:0;right:0; }
.workspace .map-tool-shell .search-toolbar { padding-right:3rem;border-top:0; }
.filter-sheet { display:flex;flex-direction:column;padding:0;overflow:hidden;box-shadow:none; }
.filter-scroll { flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:.35rem 1rem 1rem; }
.filter-sheet fieldset { grid-template-columns:repeat(2,minmax(0,1fr));gap:.1rem .55rem;margin-top:.65rem; }
.filter-choice fieldset { grid-template-columns:minmax(0,1fr); }
.filter-sheet label { min-height:44px;font-size:.75rem;gap:.5rem; }
.filter-choice { border-top:1px solid var(--line);margin-top:.65rem; }
.filter-choice > summary { display:flex;justify-content:space-between;align-items:center;width:100%;max-width:none;min-height:44px;padding:.55rem 0;font-size:.75rem; }
.filter-choice > fieldset { margin:0;padding:0;border:0; }
.filter-actions { display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex:none;padding:.65rem .8rem;border-top:1px solid var(--line);background:var(--panel); }
.filter-actions .clear-filters { width:auto;margin:0;padding:.5rem .45rem;border:0;text-decoration:none; }
.filter-actions .show-results { background:var(--ink);color:var(--panel);border-color:var(--ink);padding-inline:1rem; }
.filter-actions .show-results:hover { opacity:.9;background:var(--ink); }
@media(max-width:40rem) {
  .map-tool-shell { position:static;transform:none;width:auto;height:auto;max-width:none; }
  .map-toolbar { position:absolute;z-index:7;top:.8rem;left:50%;width:max-content;transform:translateX(-50%);max-width:calc(100% - 1.2rem); }
  .map-toolbar.toolbar-hidden { visibility:hidden;pointer-events:none; }
  .desktop-search { display:none; }
  .workspace .map-tool-shell .results { inset:auto 0 0;width:100%;height:var(--mobile-sheet-height,56px);border:0;border-top:1px solid var(--line);border-radius:0; }
  .workspace .map-tool-shell .results > header { top:2.9rem;right:.25rem; }
  .workspace .map-tool-shell .search-toolbar { padding-right:.65rem; }
  .filter-scroll { padding-inline:.85rem; }
  .filter-actions { padding-bottom:max(.65rem,env(safe-area-inset-bottom)); }
  .filter-sheet label { font-size:.75rem; }
}

  .filter-choice .choice-value { margin-left:auto;max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-weight:400; }
  .filters .filter-choice > summary::after { transform:rotate(45deg) translateY(-2px); }
  .filters .filter-choice[open] > summary::after { transform:rotate(225deg) translate(-2px,-1px); }
  .filter-sheet label,.filter-choice > summary,.filter-actions button { font-size:.875rem; }
  .query-box{display:contents}
  .search-list-recovery{display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex:none}.search-list-recovery[hidden]{display:none}.search-list-recovery button{min-height:44px;flex:none}
  @media(max-width:40rem){
    .mobile-discovery .search-error{font-size:.75rem;margin:.45rem .8rem}
    .mobile-discovery .list-empty{font-size:.75rem;margin:.8rem}
  }

</style>
