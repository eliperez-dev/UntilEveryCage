<script lang="ts">
  import { ViewportClusteringController } from '../../map/viewportClustering';
  import { getContext } from 'svelte';
  import { createCollapsedAttributionControl } from '../../map/attributionControl';
  import { MAP_STATUS_CONTEXT, MapFrameHealth, classifyMapFailure, type MapIssue, type MapStatus } from '../../map/status';
  import { language, tr } from '../../app/language';
  import type { TranslationKey } from '../../app/locales/es';
  import { DEFAULT_SATELLITE_ZOOM } from '../../map/mapStyle';
  import MapDebugPanel from './MapDebugPanel.svelte';
  import { MunicipalityReferenceRepository } from '../../api/MunicipalityReferenceRepository';
  import { PublicReleaseRepository } from '../../api/PublicReleaseRepository';
  import { mergeMunicipalityReferences, municipalityReleaseMatches, type MunicipalityReferences } from '../../features/locations/municipalityReference';
  import { addCoarseAreaLayers } from '../../features/locations/coarseArea';
  import { safeDiagnosticSnapshot, mapFeedCacheDiagnostics, indexCacheReasonLabel, type CacheTuning, type LayoutTuning, type SearchDiagnostics, type WorldCacheTuning } from './mapDebug';
  import { clearClusterIndexCache, trimClusterIndexCache, INDEX_CACHE_CHANNEL, INDEX_CACHE_FIELD, type IndexCacheDiagnostic } from '../../map/clusterIndexCache';
  import { clearTileCache, getTileCacheDiagnostics, getTileCacheSettings, resetTileCacheSettings, setTileCachePersistenceAllowed, subscribeTileCacheDiagnostics, updateTileCacheSettings } from '../../map/tileCache';
  import { getMapTileMemoryCacheDiagnostics, getVisibleMapTileProgress, updateMapTileMemoryCache, type RamTileCacheDiagnostic } from '../../map/mapTileMemoryCache';
  import { BASE_RASTER_FADE_MS, baseRasterSource } from '../../map/baseMapStyle';
  import { applyWorldBaselineBasemap, applyWorldBaselineOpacity, getWorldBaselineSettings, updateWorldBaselineSettings, resetWorldBaselineSettings, getWorldBaselineDiagnostics, subscribeWorldBaselineDiagnostics, warmWorldBaseline, cancelWorldBaselineWarmup, clearWorldBaselineCache } from '../../map/worldBaseline';
  import { syncSelectionOverlayWhenReady } from './selectionOverlay';
  import { searchBoundaryBounds, syncSearchBoundary } from './searchBoundary';
  import { RASTER_READY_TIMEOUT_MS, waitForSourceReady, waitForTerrainSource } from './terrainReady';
  import { settleTerrainSelection, useCameraZoomLod, type CameraLodSource } from './selectionCamera';
  /**
   * MapSurface is the composition boundary:
   * This component owns MapLibre event wiring. The private preview uses one
   * in-memory native cluster source; camera movement must never reload it.
   * Synthetic fixtures retain their own transition controller.
   */
  import { onMount, tick, untrack, type Snippet } from "svelte";
  import * as maplibregl from "maplibre-gl";
  import mapLibreWorkerUrl from "../../map/persistentMapWorker.ts?worker&url";
  import type { FilterSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";
  import type {
    LabRecord,
    LabState,
    Basemap,
    MapDiagnostics,
    MapTiming,
    Viewport,
    ViewportBounds,
    PublicPinSummaryResolver,
    MapDisplaySettings,
    MapDisplaySettingsRequest,
    AreaSummary,
    SearchScope,
  } from "../contract";
  import { MvtMotionController } from "./mvtMotionController";
  import { JsonClusterMotionController } from "./jsonClusterMotionController";
  import { NativeClusterMotionController, DEFAULT_CLUSTER_MOTION_MS, DEFAULT_CLUSTER_MOTION_LIMIT, DEFAULT_CLUSTER_IDLE_MS, DEFAULT_CLUSTER_COOLDOWN_MS, CLUSTER_MOTION_HIDDEN_STATE, type ClusterMotionState } from './nativeClusterMotion';
  import {
    addJsonLocationLayers,
    createJsonMapCollection,
    loadJsonFallbackImages,
    setJsonFallbackData,
  } from "./jsonMapFallback";
  import type { JsonMapCollection } from "./jsonMapFallback";
  import {
    addMvtLocationLayers,
    baseRasterPaint,
    createSelectedApproximateReferenceArea,
    createMvtReferenceAreas,
    createBaseStyle,
    removeLocationLayers,
    setMvtClusterCutoff,
  } from "./mapSurfaceLayers";
  import {
    addRealPreviewMapLayers, realPreviewClusterSource,
    APPROX_MARKER_SCALE,
    applyRealPreviewVisualSettings,
    DEFAULT_CLUSTER_MAX_ZOOM,
    DEFAULT_CLUSTER_RADIUS,
    DEFAULT_REFERENCE_RADIUS_KM,
    nativeClusterMaxZoom,
    setClusterTileRounding,
    useRoundedClusterTiles,
    setRealPreviewMapData,
    setRealPreviewCategoryFilter,
    setRealPreviewPinMode,
    hasRealPreviewMapLayers,
  } from "./realPreviewMapLayers";
  import { clearRealPreviewMapCache, createRealPreviewMapFeedRepository, RealPreviewMapFeedError, realPreviewMapCacheEntryCount } from "../../api/RealPreviewMapFeedRepository";
  import { clearTestReleaseMapCache, createTestReleaseMapFeedRepository, filterTestReleaseMapCollection, testReleaseMapCacheEntryCount } from "../../api/TestReleaseMapFeedRepository";
  import { canReusePublicMapFeed, clearPublicMapCache, createPublicMapFeedRepository, publicMapCacheEntryCount } from "../../api/PublicMapFeedRepository";
  import { DEFAULT_TERRAIN_MODE, TERRAIN_EXAGGERATION, TERRAIN_SOURCE, TERRAIN_SOURCE_ID, type TerrainMode } from "../../map/terrain";
  import { CLUSTERING_POPULATION_THRESHOLD, clusterFilteredPopulation, maskPublicMapMatches, representedMappedCount, resizeWorkspaceMap, sameVisibleMapFeatures } from './mapWorkspace';
  import { applyFacilityPinScale, DEFAULT_FACILITY_PIN_SCALE } from './facilityPinScale';
  import { mergeMapDisplaySettings, readMapDisplaySettings } from './mapDisplaySettings';
  import { emptyAreaSummary, summarizeMappedArea } from '../../features/search/areaSummary';
  import { canSearchRecords, publicSearchFilters, stateSearchBoundary } from '../../features/search/powerSearch';
  import PublicOverlapList from './PublicOverlapList.svelte';
  import { createPublicOverlapIndex, SHARED_POINT_KEY, OVERLAP_BADGE_LAYER, OVERLAP_BADGE_SOURCE, OVERLAP_SHADOW_LAYER, withSharedPointKeys, publicOverlapMember, sharedPointPinImage, SHARED_POINT_PIN_IMAGE_PREFIX, SHARED_POINT_PIN_SCALE, type OverlapMember, type PublicOverlapIndex, type OverlapBounds, type ScreenPoint } from './publicPinOverlap';

  let {
    active = true,
    records,
    state: mapState,
    mode = "synthetic",
    publicReleaseId,
    publicReleaseIdentity,
    publicReleaseManifestIdentity,
    onMapFeedMeta,
    onCandidatePreviewLabel,
    mapStatus = "idle",
    mapError = "",
    mapTruncated = false,
    mapMatchingIds = null,
    mapMatchesSearchKey = null,
    searchMode,
    mapMatchesStatus = 'idle',
    mapMatchesError = '',
    searchScope = null,
    mapDiagnostics,
    referenceLoading = false,
    jumpTarget = null,
    debugOpen = false,
    onDebugPanel,
    searchDiagnostics,
    layoutTuning = { panelWidthPercent: 100 / 3, rowPadding: 16, typeScale: 1 },
    onLayoutTuningChange,
    onLayoutTuningReset,
    onmaptiming,
    onselect,
    onaggregate,
    onreference,
    onbasemap,
    cameraViewRequest = null,
    onCameraPitchChange,
    onMapControlsReady,
    onviewport,
    onbounds,
    resolvePinSummary,
    onOverlapOpenChange,
    overlapRecordHref,
    restoreOverlapId = null,
    onOverlapRestored,
    displaySettingsRequest = null,
    onDisplaySettingsChange,
    fitResultsRequest = 0,
    automaticBasemap = false,
    satelliteZoom = DEFAULT_SATELLITE_ZOOM,
    terrainMode = DEFAULT_TERRAIN_MODE,
    popupLocation = null,
    onPopupAnchor,
    onTipPinAnchor,
    onStartupSettled,
  }: {
    active?: boolean;
    onStartupSettled?: ((settled: boolean) => void) | undefined;
    records: readonly LabRecord[];
    state: LabState;
    mode?: "synthetic" | "real-preview" | "candidate-preview" | "public-release";
    publicReleaseId?: string | null;
    publicReleaseIdentity?: string | null;
    publicReleaseManifestIdentity?: import('../../api/PublicReleaseRepository').PublicReleaseIdentity | null;
    onMapFeedMeta?: ((meta: import('../../api/PublicMapFeedRepository').PublicMapFeed['meta'] | null) => void) | undefined;
    onCandidatePreviewLabel?: ((label: string | null) => void) | undefined;
    mapStatus?:
      | "idle"
      | "loading"
      | "ready"
      | "empty"
      | "error"
      | "unauthorized";
    mapError?: string;
    mapTruncated?: boolean;
    mapMatchingIds?: readonly string[] | null;
    mapMatchesSearchKey?: string | null;
    searchMode?: import('../../features/search/rankedSearch').SearchMode | undefined;
    mapMatchesStatus?: 'idle' | 'loading' | 'ready' | 'error';
    mapMatchesError?: string;
    searchScope?: SearchScope;
    mapDiagnostics?: MapDiagnostics | undefined;
    referenceLoading?: boolean;
    jumpTarget?: Readonly<{ id: number; longitude: number; latitude: number; zoom?: number | undefined; offset?: [number, number] | undefined }> | null;
    debugOpen?: boolean;
    onDebugPanel?(panel: Snippet<[() => void]> | undefined): void;
    searchDiagnostics?: SearchDiagnostics;
    layoutTuning?: LayoutTuning;
    onLayoutTuningChange?(value: LayoutTuning): void;
    onLayoutTuningReset?(): void;
    onmaptiming?(timing: MapTiming): void;
    onselect(id: string): void;
    onaggregate(memberIds: readonly string[]): void;
    onreference?(key: string, sourceId?: string): void;
    onbasemap(value: Basemap): void;
    cameraViewRequest?: Readonly<{ id: number; enable3d: boolean }> | null;
    onCameraPitchChange?(pitch: number): void;
    onMapControlsReady?(ready: boolean): void;
    onviewport(value: Viewport): void;
    onbounds?(bounds: ViewportBounds): void;
    resolvePinSummary?: PublicPinSummaryResolver;
    onOverlapOpenChange?(open: boolean): void;
    overlapRecordHref?(facilityId: string, groupId: string): string;
    restoreOverlapId?: string | null;
    onOverlapRestored?(): void;
    displaySettingsRequest?: MapDisplaySettingsRequest | null;
    onDisplaySettingsChange?(settings: MapDisplaySettings): void;
    fitResultsRequest?: number;
    automaticBasemap?: boolean;
    satelliteZoom?: number;
    terrainMode?: TerrainMode;
    popupLocation?: { longitude: number; latitude: number } | null;
    onPopupAnchor?(point: ScreenPoint | null): void;
    onTipPinAnchor?: ((point: ScreenPoint | null) => void) | undefined;
  } = $props();
  let host: HTMLDivElement;
  let map: MapLibreMap | undefined;
  let municipalityData = $state.raw<MunicipalityReferences | null>(null);
  let municipalityError = $state('');
  let municipalityLoading = $state(false);
  let municipalityRetry = $state(0);
  let municipalityRequest: Promise<void> | undefined;
  const municipalityStartupWaitMs = 5000;
  const municipalityRepository = new MunicipalityReferenceRepository();
  const municipalityReleaseRepository = new PublicReleaseRepository();
  const municipalityRequestKey = $derived(JSON.stringify({ active, mode, identity: publicReleaseManifestIdentity,
    filters: publicSearchFilters(mapState), spatial: !!searchScope, retry: municipalityRetry }));
  const municipalitiesByMember = $derived(new Map(municipalityData?.municipalities.flatMap(group => group.members.map(member => [member.id, group] as const)) ?? []));
  $effect(() => {
    const request = JSON.parse(municipalityRequestKey) as { active: boolean; mode: string;
      identity: typeof publicReleaseManifestIdentity; filters: import('../../api/LocalLocationRepository').LocationFilters; spatial: boolean };
    municipalityData = null; municipalityError = ''; municipalityLoading = false;
    municipalityRequest = undefined;
    if (!request.active || request.mode !== 'public-release' || !request.identity || request.spatial
      || request.filters.slaughter_volume || request.filters.processing_volume || request.filters.slaughter_species
      || (request.filters.country_code && !request.filters.country_code.split(',').includes('BR'))) return;
    const identity = request.identity, controller = new AbortController();
    municipalityLoading = true;
    municipalityRequest = municipalityRepository.get(identity, request.filters, controller.signal).then(async data => {
      if (!data.municipalities.length) return;
      const fresh = await municipalityReleaseRepository.current('official', controller.signal, identity.releaseId);
      if (!municipalityReleaseMatches(data, fresh)) throw new Error('Municipality release identity changed.');
      if (!controller.signal.aborted) municipalityData = data;
    }).catch(() => { if (!controller.signal.aborted) municipalityError = 'Municipality references unavailable.'; })
      .finally(() => { if (!controller.signal.aborted) municipalityLoading = false; });
    return () => controller.abort();
  });
  const targetBasemap = $derived(automaticBasemap ? (mapState.viewport.zoom >= satelliteZoom ? "satellite" : "vector") : mapState.basemap);
  let failedBasemap = $state<Basemap | null>(null);
  function publishPopupAnchor() {
    if (!active || !map) { onPopupAnchor?.(null); return; }
    const coordinates = popupLocation
      ? [popupLocation.longitude, popupLocation.latitude] as [number, number]
      : mapState.selectedId ? currentOverlapIndex()?.byId.get(mapState.selectedId)?.coordinates : undefined;
    if (!coordinates) { onPopupAnchor?.(null); return; }
    onPopupAnchor?.(visiblePopupAnchor(coordinates));
  }
  $effect(() => { if (onPopupAnchor) publishPopupAnchor(); });
  let nativeStyleReady = $state(false);
  let resumePending = false;
  let lifecyclePaused = false;
  let nativeStyleGeneration = 0;
  let appliedBasemap = $state<Basemap | undefined>();
  let activeRaster = 'base';
  let cameraPitch = $state(0);
  let handledCameraViewRequestId = 0;
  let terrainEnabled = $state(false);
  let terrainError = $state<TranslationKey | ''>('');
  let terrainPending = $state(false);
  let terrainViewGeneration = 0;
  let terrainViewAbort: AbortController | undefined;
  let terrainRetryRequired = false;
  let appliedTerrainMode: TerrainMode | undefined;
  let cameraLocked = false;
  let basemapSwitching = $state(false);
  let pendingBasemap = $state<Basemap | undefined>();
  let basemapError = $state("");
  let basemapRequest = 0;
  let basemapAbort: AbortController | undefined;
  let syncing = false;
  let activeFlight = false;
  let handledJumpId = 0;
  let selectionFocus: { id: string; center: [number, number] } | null = null;
  let pendingSelectionFocus: [number, number] | null = null;
  let settlingSelectionFocus = false;
  let interactionsBound = false;
  let mvtError = $state("");
  let rendererUnavailable = $state(false);
  const mapFeedRepository = createRealPreviewMapFeedRepository();
  const candidateMapFeedRepository = createTestReleaseMapFeedRepository();
  const publicMapFeedRepository = createPublicMapFeedRepository();
  let feedAbort: AbortController | undefined;
  let feedGeneration = 0;
  // A rejected configured-candidate envelope is deterministic for the current
  // release. Keep the error visible instead of having the reactive source
  // effect repeatedly request the same invalid projection.
  let candidateValidationFailed = false;
  let requestedFeedSourceId: string | null | undefined;
  let requestedPublicReleaseId: string | null | undefined;
  let requestedPublicReleaseIdentity: string | null | undefined;
  let nativeFullCollection: JsonMapCollection | undefined;
  let syncedApproximateAreaSource: GeoJSONSource | undefined;
  let syncedApproximateAreaKey: string | null | undefined;
  let syncedApproximateAreaCollection: JsonMapCollection | undefined;
  // Viewport updates replace `state`; only a changed source filter may rebuild
  // the native Supercluster index from the already-loaded map projection.
  let appliedNativeSourceId: string | null | undefined;
  let appliedNativeFilterSignature: string | undefined;
  let appliedMatchingIds: readonly string[] | null | undefined;
  let appliedMatchesStatus: typeof mapMatchesStatus | undefined;
  let appliedMunicipalityData: MunicipalityReferences | null | undefined;
  let appliedNativeClustering = $state<boolean>();
  let visibleNativeCollection: JsonMapCollection | undefined;
  let overlapIndexCollection: JsonMapCollection | undefined;
  let overlapIndex: PublicOverlapIndex | undefined;
  let overlapGeneration = 0;
  const originalPinFilters = new Map<string, FilterSpecification>();
  const categoryPinLayers = ['v1-source-pins', 'v1-source-shadows', 'source-coordinate-points'];
  const sharedPointPinLayers = [...categoryPinLayers,
    'approx-reference-pins', 'approx-reference-shadows', 'approx-reference-points', 'approx-reference-circles'];
  function hideSharedPointPins(instance: MapLibreMap, groups: readonly (readonly OverlapMember[])[]) {
    const hiddenIds = Object.fromEntries(groups.flatMap(group => group.map(member => [member.id, true])));
    for (const id of sharedPointPinLayers) {
      if (!instance.getLayer(id)) continue;
      const filter = originalPinFilters.get(id) ?? instance.getFilter(id);
      if (!filter) continue;
      originalPinFilters.set(id, filter);
      instance.setFilter(id, groups.length ? ['all', filter, ['!', ['has', ['get', 'key'], ['literal', hiddenIds]]]] as FilterSpecification : filter);
    }
  }
  function updatePublicPinCategoryFilter(instance: MapLibreMap) {
    setRealPreviewCategoryFilter(instance, mapMatchingIds === null ? publicCategoryFilterKeys() : []);
    for (const id of categoryPinLayers) originalPinFilters.delete(id);
    if (overlapBadgeIndex) hideSharedPointPins(instance, overlapBadgeIndex.sharedGroups());
  }
  const publicPinCategoryKey = $derived(mapMatchingIds === null ? publicCategoryFilterKeys().join(',') : '');
  let overlapBadgeSignature = '';
  let overlapBadgeIndex: PublicOverlapIndex | undefined;
  let overlapLayoutObserver: ResizeObserver | undefined;
  let overlapLayoutFrame: number | undefined;
  let overlapList = $state.raw<{ members: readonly OverlapMember[]; anchor: ScreenPoint | null; bounds: OverlapBounds; triggerId: string } | null>(null);
  const overlapMunicipality = $derived.by(() => {
    const members = overlapList?.members;
    const group = members?.[0] && municipalitiesByMember.get(members[0].id);
    return group && members!.every(member => municipalitiesByMember.get(member.id)?.code === group.code) ? group : null;
  });
  let overlapKeyboardMarkers = $state.raw<readonly { id: string; count: number; point: ScreenPoint }[]>([]);
  let overlapKeyboardSignature = '';
  let overlapKeyboardNeedsRefresh = true;
  const overlapHandledEvents = new WeakSet<Event>();
  function coarseOverlapOpen(): boolean {
    return !!overlapList?.members.some(member => typeof member.feature.properties.municipality_code === 'string');
  }
  function closeOverlapList() {
    overlapGeneration++;
    if (overlapList) {
      overlapList = null;
      onOverlapOpenChange?.(false);
    }
    overlapLayoutObserver?.disconnect(); overlapLayoutObserver = undefined;
    if (overlapLayoutFrame !== undefined) cancelAnimationFrame(overlapLayoutFrame);
    overlapLayoutFrame = undefined;
  }
  function invalidateOverlap() {
    closeOverlapList(); overlapIndexCollection = undefined; overlapIndex = undefined; overlapBadgeSignature = ''; overlapBadgeIndex = undefined;
    overlapKeyboardSignature = ''; overlapKeyboardMarkers = [];
    overlapKeyboardNeedsRefresh = true;
    for (const layer of [OVERLAP_BADGE_LAYER, OVERLAP_SHADOW_LAYER])
      if (map?.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', 'none');
    (map?.getSource(OVERLAP_BADGE_SOURCE) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
  }
  function dismissOverlapPanel() {
    const triggerId = overlapList?.triggerId;
    closeOverlapList();
    const trigger = triggerId && host.parentElement?.querySelector<HTMLButtonElement>(`[data-overlap-key="${triggerId}"]`);
    (trigger || map?.getCanvas())?.focus({ preventScroll: true });
  }
  function currentOverlapIndex(): PublicOverlapIndex | undefined {
    if (!active || mode !== 'public-release' || !visibleNativeCollection || !publicReleaseId
      || requestedPublicReleaseId !== publicReleaseId || requestedPublicReleaseIdentity !== publicReleaseIdentity
      || mapMatchesStatus === 'loading' || mapMatchesStatus === 'error') return;
    if (overlapIndexCollection !== visibleNativeCollection) {
      overlapIndexCollection = visibleNativeCollection;
      overlapIndex = createPublicOverlapIndex(visibleNativeCollection);
    }
    return overlapIndex;
  }
  function wrappedMapLongitude(longitude: number): number {
    return map?.getRenderWorldCopies() && map.getProjection()?.type !== 'globe'
      ? longitude + Math.round((map.getCenter().lng - longitude) / 360) * 360
      : longitude;
  }
  function projectOverlap(coordinates: [number, number]): ScreenPoint {
    return map!.project([wrappedMapLongitude(coordinates[0]), coordinates[1]]);
  }
  function visiblePopupAnchor(coordinates: [number, number]): ScreenPoint | null {
    if (!map) return null;
    const location = new maplibregl.LngLat(wrappedMapLongitude(coordinates[0]), coordinates[1]);
    const point = map.project(location);
    const { clientWidth, clientHeight } = map.getCanvas();
    const inViewport = point.x >= 0 && point.x < clientWidth && point.y >= 0 && point.y < clientHeight;
    return inViewport && !map._camera.transform.isLocationOccluded(location) ? point : null;
  }
  let tipPinCoordinates: [number, number] | null = null;
  function tipPinInBounds(point: ScreenPoint | null, width: number, height: number): point is ScreenPoint {
    return point !== null && width >= 240 && height >= 280
      && point.x >= 16 && point.x <= width - 16 && point.y >= 145 && point.y <= height - 68;
  }
  function followTipPin() {
    if (!onTipPinAnchor || !map || !active || !tipPinCoordinates) return;
    const { clientWidth, clientHeight } = map.getCanvas();
    const point = visiblePopupAnchor(tipPinCoordinates);
    if (tipPinInBounds(point, clientWidth, clientHeight)) {
      onTipPinAnchor(point);
    } else {
      tipPinCoordinates = null;
      onTipPinAnchor(null);
    }
  }
  function findTipPin() {
    if (!onTipPinAnchor || !map || !active) return;
    const instance = map;
    const { clientWidth: width, clientHeight: height } = instance.getCanvas();
    if (instance.isMoving() || width < 240 || height < 280) {
      if (!tipPinCoordinates) onTipPinAnchor(null);
      return;
    }
    // Keep the same visible pin when possible. Only choose a new one at rest.
    const layers = ['v1-source-pins', 'source-coordinate-points', 'approx-reference-pins']
      .filter(layer => instance.getLayer(layer));
    const features = layers.length ? instance.queryRenderedFeatures([[16, 145], [width - 16, height - 68]], { layers }) : [];
    let candidate: { coordinates: [number, number]; point: ScreenPoint } | null = null;
    for (const feature of features) {
      if (feature.geometry.type !== 'Point' || feature.properties[SHARED_POINT_KEY] ||
          (feature.id !== undefined && instance.getFeatureState({ source: feature.source, id: feature.id })[CLUSTER_MOTION_HIDDEN_STATE])) continue;
      const [lon, lat] = feature.geometry.coordinates;
      if (lon === undefined || lat === undefined) continue;
      const point = visiblePopupAnchor([lon, lat]);
      if (!tipPinInBounds(point, width, height)) continue;
      if (!tipPinCoordinates || (tipPinCoordinates[0] === lon && tipPinCoordinates[1] === lat)) {
        candidate = { coordinates: [lon, lat], point };
        break;
      }
      candidate ??= { coordinates: [lon, lat], point };
    }
    tipPinCoordinates = candidate?.coordinates ?? null;
    onTipPinAnchor(candidate?.point ?? null);
  }
  $effect(() => {
    if (active && onTipPinAnchor) untrack(findTipPin);
    else tipPinCoordinates = null;
  });
  function publishSelectionAnchors() {
    publishPopupAnchor();
    const list = overlapList;
    if (!active || !map || !list) return;
    const coordinates = list.members[0]!.coordinates;
    const anchor = coarseOverlapOpen() ? projectOverlap(coordinates) : visiblePopupAnchor(coordinates);
    if (anchor?.x === list.anchor?.x && anchor?.y === list.anchor?.y) return;
    overlapList = { ...list, anchor };
    if (Boolean(anchor) !== Boolean(list.anchor)) onOverlapOpenChange?.(Boolean(anchor));
  }
  function overlapBounds(): OverlapBounds {
    const rect = host.getBoundingClientRect();
    const bounds = { left: 12, top: 12, right: host.clientWidth - 12, bottom: host.clientHeight - 12 };
    const workspace = host.closest('.workspace');
    const toolbar = workspace?.querySelector<HTMLElement>('.map-toolbar');
    if (toolbar?.getClientRects().length && getComputedStyle(toolbar).visibility !== 'hidden') bounds.top = Math.max(bounds.top, toolbar.getBoundingClientRect().bottom - rect.top + 12);
    const attribution = host.querySelector<HTMLElement>('.maplibregl-ctrl-attrib');
    if (attribution?.getClientRects().length) bounds.bottom = Math.min(bounds.bottom, attribution.getBoundingClientRect().top - rect.top - 10);
    return bounds;
  }
  function refreshOverlapLayout() {
    if (!overlapList || !map) return;
    const bounds = overlapBounds(), previous = overlapList.bounds;
    if (bounds.left !== previous.left || bounds.right !== previous.right || bounds.top !== previous.top || bounds.bottom !== previous.bottom)
      overlapList = { ...overlapList, bounds };
  }
  function observeOverlapLayout() {
    overlapLayoutObserver?.disconnect();
    const workspace = host.closest('.workspace');
    overlapLayoutObserver = new ResizeObserver(() => {
      if (overlapLayoutFrame !== undefined || !overlapList) return;
      overlapLayoutFrame = requestAnimationFrame(() => {
        overlapLayoutFrame = undefined;
        refreshOverlapLayout();
      });
    });
    for (const target of [workspace?.querySelector('.map-toolbar'), host.querySelector('.maplibregl-ctrl-attrib')])
      if (target) overlapLayoutObserver.observe(target);
  }
  function openOverlap(members: readonly OverlapMember[], anchor: ScreenPoint, triggerId = members[0]?.id): boolean {
    if (members.length < 2 || !map) return false;
    closeOverlapList();
    overlapList = { members, anchor, bounds: overlapBounds(), triggerId: triggerId ?? members[0]!.id };
    onOverlapOpenChange?.(true);
    observeOverlapLayout();
    syncSelectedMunicipalityArea(map);
    return true;
  }
  function interceptPublicOverlap(event: any): boolean {
    if (mode !== 'public-release' || !map || !event.point) return false;
    if (event.originalEvent && overlapHandledEvents.has(event.originalEvent)) return true;
    const index = currentOverlapIndex();
    if (!index) return false;
    const first = publicOverlapMember(event.features?.[0], true);
    const group = first ? index.group(first.id) : [];
    if (group.length < 2 || !openOverlap(group, projectOverlap(group[0]!.coordinates))) return false;
    if (event.originalEvent) overlapHandledEvents.add(event.originalEvent);
    return true;
  }
  function openOverlapBadge(key: string) {
    if (activeFlight || mode !== 'public-release') return false;
    const group = currentOverlapIndex()?.group(key);
    return Boolean(group && group.length > 1 && openOverlap(group, projectOverlap(group[0]!.coordinates), key));
  }
  function restoreOverlapList() {
    if (!restoreOverlapId || !map || resumePending || municipalityLoading
      || appliedMunicipalityData !== municipalityData || map.isMoving() || overlapList) return;
    const group = currentOverlapIndex()?.group(restoreOverlapId);
    if (!group || group.length < 2) return;
    const point = projectOverlap(group[0]!.coordinates);
    if (point.x < 0 || point.x > host.clientWidth || point.y < 0 || point.y > host.clientHeight) return;
    if (openOverlap(group, point)) onOverlapRestored?.();
  }
  $effect(() => {
    if (active && restoreOverlapId && !municipalityLoading) void tick().then(restoreOverlapList);
  });
  let sharedPointPin: HTMLImageElement | ImageBitmap | undefined;
  let sharedPointPinLoad: Promise<void> | undefined;
  function refreshOverlapBadges(instance: MapLibreMap) {
    if (mode !== 'public-release' || !active || !instance.getSource('locations')) return;
    const index = currentOverlapIndex();
    if (!index) return;
    if (!sharedPointPin) {
      sharedPointPinLoad ??= instance.loadImage(`${import.meta.env.BASE_URL}v1-pins/marker-icon-2x-shared-point.png`).then(({ data }) => {
        sharedPointPin = data;
        if (map) refreshOverlapBadges(map);
      }, () => {});
      return;
    }
    const minzoom = appliedNativeClustering && !viewportPinsExpanded
      ? Math.ceil(clusterMaxZoom) - (useRoundedClusterTiles(clusterMaxZoom) && roundedClusterTilesAvailable ? .5 : 0) : 0;
    const signature = String(minzoom);
    if (!instance.getSource(OVERLAP_BADGE_SOURCE)) {
      instance.addSource(OVERLAP_BADGE_SOURCE, { type: 'geojson', promoteId: 'key', data: { type: 'FeatureCollection', features: [] } });
      useCameraZoomLod(instance.getSource(OVERLAP_BADGE_SOURCE) as CameraLodSource);
      overlapBadgeIndex = undefined;
    }
    if (!instance.getLayer(OVERLAP_BADGE_LAYER)) {
      // Shared-location counts sit beneath nearby individual markers. Their
      // own member pins are still replaced by the single count marker.
      const firstFacilityLayer = instance.getStyle().layers.find(layer => [
        'approx-reference-circles', 'approx-reference-shadows', 'approx-reference-pins',
        'approx-reference-points', 'source-coordinate-points', 'v1-source-shadows', 'v1-source-pins',
      ].includes(layer.id));
      instance.addLayer({
        id: OVERLAP_SHADOW_LAYER, type: 'symbol', source: OVERLAP_BADGE_SOURCE,
        layout: { 'icon-image': 'v1-pin-shadow', 'icon-anchor': 'bottom', 'icon-size': 2 * SHARED_POINT_PIN_SCALE,
          'icon-offset': [8.5, 0], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      }, firstFacilityLayer?.id);
      instance.addLayer({
        id: OVERLAP_BADGE_LAYER, type: 'symbol', source: OVERLAP_BADGE_SOURCE,
        layout: {
          'icon-image': ['concat', SHARED_POINT_PIN_IMAGE_PREFIX, ['to-string', ['get', 'count']]],
          'icon-size': SHARED_POINT_PIN_SCALE, 'icon-anchor': 'bottom', 'symbol-z-order': 'viewport-y',
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
        },
      }, firstFacilityLayer?.id);
      nativeMotionController?.configureLayers();
    }
    if (signature !== overlapBadgeSignature) {
      overlapBadgeSignature = signature;
      for (const layer of [OVERLAP_BADGE_LAYER, OVERLAP_SHADOW_LAYER]) {
        instance.setLayerZoomRange(layer, minzoom, 24);
        instance.setLayoutProperty(layer, 'visibility', 'visible');
      }
      overlapKeyboardNeedsRefresh = true;
    }
    if (overlapBadgeIndex === index) return;
    overlapBadgeIndex = index;
    overlapKeyboardNeedsRefresh = true;
    // Native viewport culling handles the count markers throughout movement.
    const groups = index.sharedGroups();
    for (const { length: count } of groups) {
      const image = SHARED_POINT_PIN_IMAGE_PREFIX + count;
      if (!instance.hasImage(image)) instance.addImage(image, sharedPointPinImage(sharedPointPin, count));
    }
    hideSharedPointPins(instance, groups);
    (instance.getSource(OVERLAP_BADGE_SOURCE) as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: groups.map(group => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: group[0]!.coordinates },
        properties: { key: group[0]!.id, count: group.length, sharedPointKey: group[0]!.id },
      })),
    });
  }
  function refreshOverlapKeyboardMarkers(instance: MapLibreMap, index: PublicOverlapIndex) {
    const markers = new Map<string, { id: string; count: number; point: ScreenPoint }>();
    const cutoff = Math.ceil(clusterMaxZoom) - (useRoundedClusterTiles(clusterMaxZoom) && roundedClusterTilesAvailable ? .5 : 0);
    const layers = appliedNativeClustering && !viewportPinsExpanded && instance.getZoom() < cutoff ? ['clusters'] : [OVERLAP_BADGE_LAYER];
    for (const feature of instance.queryRenderedFeatures({ layers })) {
      const id = feature.properties.sharedPointKey || feature.properties.key;
      if (typeof id !== 'string' || markers.has(id)) continue;
      const group = index.group(id);
      if (group.length < 2) continue;
      const point = projectOverlap(group[0]!.coordinates);
      if (point.x < 0 || point.x > host.clientWidth || point.y < 0 || point.y > host.clientHeight) continue;
      markers.set(id, { id, count: group.length, point });
    }
    const visible = [...markers.values()].sort((first, second) => first.point.y - second.point.y || first.point.x - second.point.x);
    const signature = JSON.stringify(visible);
    if (signature !== overlapKeyboardSignature) {
      overlapKeyboardSignature = signature;
      overlapKeyboardMarkers = visible;
    }
  }
  const overlapContext = $derived(JSON.stringify([active, mode, publicReleaseId, publicReleaseIdentity,
    publicReleaseManifestIdentity?.suppressionGeneration, mapState.sourceId, mapState.query, mapState.filters, mapMatchesStatus]));
  $effect(() => {
    overlapContext; mapMatchingIds;
    untrack(() => {
      invalidateOverlap();
      if (map && currentOverlapIndex()) refreshOverlapBadges(map);
    });
  });
  const matchingIdSet = $derived(mapMatchingIds === null ? null : new Set(mapMatchingIds));
  let handledFitResultsRequest = 0;
  let appliedMvtTileSignature: string | undefined;
  let feedStatus = $state<"loading" | "ready" | "error">("loading");
  // These are milestones, not a guessed byte or worker percentage.
  let startupStage = $state<"initializing" | "fetching" | "indexing" | "rendering" | "ready">("initializing");
  let mapFeedFailure = $state<MapIssue>('map-data-failed');
  const statusTracker = getContext<MapStatus | undefined>(MAP_STATUS_CONTEXT);
  $effect(() => {
    const enabled = active && mode === 'public-release';
    statusTracker?.observe('map-feed', { kind: 'locations', context: publicReleaseIdentity ?? '',
      state: !enabled ? 'idle' : feedStatus === 'loading' ? 'loading' : feedStatus === 'error' ? 'error' : 'ready',
      issue: enabled && feedStatus === 'error' ? mapFeedFailure : undefined,
      retry: () => { void loadNativeFeed(); } });
    statusTracker?.observe('pin-index', { kind: indexCacheDiagnostic?.state === 'restored' ? 'restore' : 'pins', context: rendererStatusContext,
      label: !indexCacheDiagnostic ? 'Preparing **map data**' : indexCacheDiagnostic.state === 'lookup' ? 'Checking **index cache**' : undefined,
      state: enabled && feedStatus === 'ready' && (nativeIndexStartedAt !== null || startupStage === 'indexing' || startupStage === 'rendering') ? 'loading' : 'ready' });
    statusTracker?.warning('renderer-error', enabled && rendererUnavailable ? 'renderer-failed' : null);
    statusTracker?.warning('terrain-error', enabled && terrainError ? 'terrain-failed' : null);
    statusTracker?.warning('basemap-error', enabled && basemapError ? 'imagery-failed' : null);
  });
  $effect(() => { onStartupSettled?.(startupStage === 'ready' || feedStatus === 'error' || rendererUnavailable); });
  let pendingReference = $state<
    | Readonly<{ key: string; count: number; observedLoading: boolean }>
    | undefined
  >();
  let boundsTimer: ReturnType<typeof setTimeout> | undefined;
  let zoomStartedAt: number | null = null;
  let zoomSettleMs = $state<number | null>(null);
  let nativeFeedRequests = $state(0);
  let nativeSnapshotId = $state("Not loaded");
  let nativeCacheStatus = $state("unavailable");
  let nativeCacheEntries = $state<number | null>(null);
  let nativeDecodedBytes = $state<number | null>(null);
  let cacheClearStatus = $state("");
  let selectedReferenceKey = $state<string | null>(null);
  let nativeFeedMs = $state<number | null>(null);
  let nativeIndexMs = $state<number | null>(null);
  let nativeIndexUpdates = $state(0);
  const rendererStatusContext = $derived(`${publicReleaseIdentity ?? mode}:${nativeIndexUpdates}`);
  const indexCacheSession = crypto.randomUUID();
  const initialTileCache = getTileCacheSettings();
  const defaultCacheTuning: CacheTuning = { indexEnabled: true, indexMaxMiB: 64,
    tileEnabled: initialTileCache.enabled, tileMaxMiB: initialTileCache.maxBytes / 1048576,
    tileMaxEntries: initialTileCache.maxEntries, tileTtlHours: initialTileCache.maxTtlMs / 3600000,
    ramTiles: 128, baselineOpacity: 1, tileFadeMs: BASE_RASTER_FADE_MS, basemapFadeMs: 800 };
  let cacheTuning = $state<CacheTuning>({ ...defaultCacheTuning });
  let defaultIndexReadySignature = $state<string | null>(null);
  let warmingDefaultSignature: string | null = null;
  let indexCacheDiagnostic = $state<IndexCacheDiagnostic | null>(null);
  let tileCacheDiagnostic = $state(getTileCacheDiagnostics());
  let ramTileCaches = $state<RamTileCacheDiagnostic[]>([]);
  const initialWorldCache = getWorldBaselineSettings();
  let worldTuning = $state<WorldCacheTuning>({ enabled: initialWorldCache.enabled, maxZoom: initialWorldCache.maxZoom, satelliteMaxZoom: initialWorldCache.satelliteMaxZoom, maxMiB: initialWorldCache.maxBytes / 1048576 });
  let worldCacheDiagnostic = $state(getWorldBaselineDiagnostics());
  let indexCacheChannel: BroadcastChannel | undefined;
  let nativeRebuildMs = $state<number | null>(null);
  let nativeUnitCount = $state(0);
  let nativeRepresentedCount = $state(0);
  let nativeApproximateCount = $state(0);
  let nativeRenderedCount = $state<number | null>(null);
  let nativeCameraMoveendMs = $state<number | null>(null);
  let nativeCameraIdleMs = $state<number | null>(null);
  let nativeBasemapPendingAtMoveend = $state(false);
  let nativeOverlayPendingAtMoveend = $state(false);
  let nativeCameraStartedAt: number | null = null;
  let nativeIndexStartedAt = $state<number | null>(null);
  let hadAggregateInspection = false;
  let mvtCameraStartedAt: number | null = null;
  let mvtResourceWindowStart = 0;
  let mvtInitialStartedAt = 0;
  let mvtSourceReadyMs = $state<number | null>(null);
  let mvtCameraSettleMs = $state<number | null>(null);
  let mvtSourceReady = $state(false);
  let mvtLoadedTileResources = $state(0);
  let mvtTransferBytes = $state<number | null>(null);
  let mvtRequestDurationMs = $state<number | null>(null);
  let mvtRenderedFeatureCount = $state<number | null>(null);
  // The MVT canvas transaction state is intentionally outside Svelte. MapSurface
  // only connects it to MapLibre's lifecycle events.
  let mvtMotionController: MvtMotionController | undefined;
  let jsonMotionController: JsonClusterMotionController | undefined;
  let nativeMotionController: NativeClusterMotionController | undefined;
  const mapped = $derived(
    records.filter(
      (record) => record.latitude !== null && record.longitude !== null,
    ),
  );
  let featureListOpen = $state(false);
  const initialDisplaySettings = readMapDisplaySettings();
  const diagnosticsOpen = $derived(active && mode !== 'synthetic' && debugOpen);
  let mvtAccessibleFeatures = $state<ReadonlyArray<{ key: string; label: string; kind: "coordinate" | "reference" }>>([]);
  let clusterRadius = $state(DEFAULT_CLUSTER_RADIUS);
  let clusterMaxZoom = $state(initialDisplaySettings.clusterMaxZoom);
  let clusterEnabledOverride = $state<boolean | null>(initialDisplaySettings.clusterMode === 'auto' ? null : initialDisplaySettings.clusterMode === 'on');
  let filteredMappedCount = $state(0);
  let clusterStartCount = $state(initialDisplaySettings.clusterStartCount);
  let clusterViewportCount = $state(initialDisplaySettings.clusterViewportCount);
  let viewportPinsExpanded = $state(false);
  let viewportBadgesPending = false;
  let viewportPinCount = $state<number | null>(null);
  let viewportClustering: ViewportClusteringController | undefined;
  let referenceRadiusKm = $state<number>(DEFAULT_REFERENCE_RADIUS_KM);
  let referenceOpacity = $state(0.22);
  let visibleApproximateCount = $state(0);
  let coordinateRadius = $state(6.5);
  let pinScale = $state(initialDisplaySettings.pinScale);
  let debugDimensions = $state({ width: 0, height: 0, canvasWidth: 0, canvasHeight: 0 });
  let showReferenceLabels = $state(false);
  // Exact locations default to the retained V1 pin family. The toggle remains
  // available for focused renderer diagnostics, but dots are not the normal
  // visitor-facing representation.
  let useV1Pins = $state(true);
  let pinModeError = $state("");
  const defaultClusterZoomDuration = 300;
  let clusterZoomDuration = $state(defaultClusterZoomDuration);
  let clusterMotionDuration = $state(DEFAULT_CLUSTER_MOTION_MS);
  let clusterMotionLimit = $state(DEFAULT_CLUSTER_MOTION_LIMIT);
  let clusterMotionIdleDelay = $state(DEFAULT_CLUSTER_IDLE_MS);
  let clusterMotionCooldown = $state(DEFAULT_CLUSTER_COOLDOWN_MS);
  let clusterMotionState = $state<ClusterMotionState>('idle');
  let clusterRebuildDebounce = $state(150);
  let clusterSettingsError = $state("");
  let roundedClusterTilesAvailable = $state(true);
  let clusterUpdateTimer: ReturnType<typeof setTimeout> | undefined;
  const accessibleAggregates = $derived.by(() => {
    const groups = new Map<string, LabRecord[]>();
    for (const record of mapped) {
      if (record.precision !== "city" && record.precision !== "coarse")
        continue;
      const key = `${record.country}\u0000${record.locality}\u0000${record.precision}`;
      const members = groups.get(key);
      if (members) members.push(record);
      else groups.set(key, [record]);
    }
    return [...groups.values()].map((members) => ({
      name: members[0]!.locality,
      precision: members[0]!.precision,
      members,
    }));
  });
  // Do not collapse a whole source into an arbitrary first record: every listed item
  // corresponds to one actual visible source-coordinate feature.
  const approximateSourceFeatures = $derived(
    featureListOpen
      ? mapped
          .filter(
            (record) => record.precision === "approximate" && record.sourceId,
          )
          .sort((a, b) =>
            `${a.sourceId}\u0000${a.locality}\u0000${a.id}`.localeCompare(
              `${b.sourceId}\u0000${b.locality}\u0000${b.id}`,
            ),
          )
      : [],
  );
  const hasMapFeatures = $derived(
    mapped.some(
      (record) =>
        record.precision === "approximate" ||
        record.precision === "city" ||
        record.precision === "coarse",
    ),
  );
  const accessibleFeatures = $derived.by(() =>
    featureListOpen
      ? [
          ...approximateSourceFeatures.map((record) => ({
            kind: "coordinate" as const,
            label: `Source coordinate · ${record.sourceId} · ${record.locality}`,
            record,
          })),
          ...accessibleAggregates.map((aggregate) => ({
            kind: "aggregate" as const,
            label: `Approximate ${aggregate.precision} · ${aggregate.name} · ${aggregate.members.length} records`,
            members: aggregate.members,
          })),
        ].slice(0, 80)
      : [],
  );
  const isRealPreview = () => mode === "real-preview" || mode === "candidate-preview";
  const isNativeMap = () => mode !== "synthetic";
  // The private development preview intentionally uses the reviewed, in-memory
  // GeoJSON/Supercluster path. The server-generated MVT implementation remains
  // available for public releases and future experiments, but must not sit in
  // the camera interaction path for this preview.
  const usingMvt = false;
  maplibregl.setWorkerUrl(mapLibreWorkerUrl);

  function style(): any {
    return createBaseStyle(targetBasemap, { alternateRaster: true });
  }
  function setTerrain(enabled: boolean, explicitRetry = false): void {
    const instance = map;
    if (!instance || !nativeStyleReady) return;
    if (!enabled || terrainMode === 'disabled') {
      if (instance.getTerrain()) instance.setTerrain(null);
      if (instance.getSource(TERRAIN_SOURCE_ID)) instance.removeSource(TERRAIN_SOURCE_ID);
      terrainEnabled = false;
      return;
    }
    if (terrainRetryRequired && !explicitRetry) return;
    try {
      const activeTerrain = instance.getTerrain();
      if (activeTerrain?.source === TERRAIN_SOURCE_ID && instance.getSource(TERRAIN_SOURCE_ID)) {
        terrainEnabled = true;
        return;
      }
      if (!instance.getSource(TERRAIN_SOURCE_ID)) instance.addSource(TERRAIN_SOURCE_ID, TERRAIN_SOURCE as any);
      instance.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: TERRAIN_EXAGGERATION });
      terrainEnabled = true;
      terrainError = "";
      terrainRetryRequired = false;
    } catch {
      if (instance.getTerrain()) instance.setTerrain(null);
      if (instance.getSource(TERRAIN_SOURCE_ID)) instance.removeSource(TERRAIN_SOURCE_ID);
      terrainEnabled = false;
      terrainError = "Terrain could not be loaded. The map is shown flat.";
      terrainRetryRequired = true;
      instance.easeTo({ pitch: 0, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300 });
    }
  }
  function updateTerrainForCamera() {
    if (!map || !active) return;
    setTerrain(terrainMode === 'always' || (terrainMode === 'automatic' && (map.getPitch() > 0.5 || terrainPending)));
  }
  function cancelTerrainView() {
    terrainViewGeneration++;
    terrainViewAbort?.abort();
    terrainViewAbort = undefined;
    terrainPending = false;
  }
  function setCameraLock(instance: MapLibreMap, locked: boolean) {
    if (cameraLocked === locked) return;
    cameraLocked = locked;
    if (locked) {
      instance.stop();
      instance.dragRotate.disable();
      instance.touchZoomRotate.disableRotation();
      instance.touchPitch.disable();
      instance.keyboard.disableRotation();
      // Constrain each rendered update without changing the pitch limit of
      // MapLibre's retained camera transform, which terrain can reuse later.
      instance.setTransformCameraUpdate(() => ({ pitch: 0, bearing: 0 }));
      if (instance.getPitch() || instance.getBearing()) instance.jumpTo({ pitch: 0, bearing: 0 });
    } else {
      instance.setTransformCameraUpdate(null);
      instance.dragRotate.enable();
      instance.touchZoomRotate.enableRotation();
      instance.touchPitch.enable();
      instance.keyboard.enableRotation();
    }
  }
  $effect(() => {
    const preference = terrainMode;
    const instance = map;
    if (!active || !nativeStyleReady || !instance) return;
    untrack(() => {
      if (appliedTerrainMode !== preference) {
        if (appliedTerrainMode !== undefined) {
          cancelTerrainView();
          terrainRetryRequired = false;
          terrainError = "";
        }
        appliedTerrainMode = preference;
        if (preference === 'disabled') setTerrain(false);
        setCameraLock(instance, preference === 'disabled');
      }
      updateTerrainForCamera();
    });
  });
  async function setCameraView(enable3d: boolean): Promise<void> {
    const instance = map;
    if (!instance || !active || terrainMode === 'disabled') return;
    cancelTerrainView();
    const generation = terrainViewGeneration;
    if (!enable3d && cameraPitch <= 0.5 && Math.abs(instance.getBearing()) <= 0.5) {
      updateTerrainForCamera();
      return;
    }
    terrainError = "";
    if (enable3d) {
      setTerrain(true, true);
      if (!terrainEnabled) return;
      const controller = new AbortController();
      terrainViewAbort = controller;
      terrainPending = !instance.isSourceLoaded(TERRAIN_SOURCE_ID);
      // The first elevation change happens overhead. Tilting before the DEM
      // arrives makes the same location visibly jump up the screen afterward.
      const ready = await waitForTerrainSource(instance, TERRAIN_SOURCE_ID, controller.signal);
      if (generation !== terrainViewGeneration || map !== instance || controller.signal.aborted) return;
      terrainPending = false;
      if (!ready || !terrainEnabled) {
        setTerrain(false);
        terrainRetryRequired = true;
        terrainError = "Terrain tiles are unavailable. The map is shown flat.";
        return;
      }
      if (selectionFocus?.id === mapState.selectedId) {
        pendingSelectionFocus = selectionFocus.center;
        settlePendingSelectionFocus();
      }
    }
    const center = instance.getCenter();
    instance.easeTo({ center: [center.lng, center.lat], zoom: instance.getZoom(), bearing: enable3d ? instance.getBearing() : 0,
      pitch: enable3d ? 60 : 0, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450 });
  }
  $effect(() => {
    const request = cameraViewRequest;
    if (!active || !map || !nativeStyleReady || !request || request.id <= handledCameraViewRequestId) return;
    handledCameraViewRequestId = request.id;
    void setCameraView(request.enable3d);
  });
  function updateCameraPitch(pitch: number): void {
    cameraPitch = pitch;
    onCameraPitchChange?.(pitch);
  }
  function settlePendingSelectionFocus(): void {
    const instance = map, center = pendingSelectionFocus;
    if (!active || !instance || !center || instance.isMoving() || settlingSelectionFocus) return;
    settlingSelectionFocus = true;
    try { if (settleTerrainSelection(instance, center)) pendingSelectionFocus = null; }
    finally { settlingSelectionFocus = false; }
  }
  function basemapLabel(basemap: Basemap): string {
    return basemap === "satellite" ? "Satellite" : basemap === "muted" ? "Muted Street" : "Street";
  }
  function reportBasemapTransition(instance: MapLibreMap, state: 'loading' | 'ready' | 'idle', progress?: { ready: number; total: number }) {
    if (mode !== 'public-release') return;
    statusTracker?.observe('basemap-transition', { kind: 'tiles', context: `${publicReleaseIdentity}:${basemapRequest}`,
      label: pendingBasemap === 'satellite' ? 'Loading **satellite imagery**' : 'Loading **street imagery**',
      state, zoom: Math.round(instance.getZoom() * 10) / 10, progress, suppressSlow: instance.isMoving() });
  }
  function applyRasterAppearance(instance: MapLibreMap, basemap: Basemap, raster: string): void {
    const paint = baseRasterPaint(basemap);
    for (const property of ["raster-saturation", "raster-contrast", "raster-brightness-min", "raster-brightness-max"] as const)
      instance.setPaintProperty(raster, property, paint[property]);
  }
  function applyBaseAppearance(instance: MapLibreMap, basemap: Basemap, raster = activeRaster): void {
    applyWorldBaselineBasemap(instance, basemap);
    applyRasterAppearance(instance, basemap, raster);
    instance.setPaintProperty("transport", "raster-opacity", basemap === "satellite" ? 0.72 : 0);
  }
  function removeRaster(instance: MapLibreMap, id: string) {
    if (instance.getLayer(id)) instance.removeLayer(id);
    if (instance.getSource(id)) instance.removeSource(id);
  }
  function waitForBasemapFade(duration: number, signal: AbortSignal): Promise<void> {
    if (!duration || signal.aborted) return Promise.resolve();
    return new Promise(resolve => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => { timer = setTimeout(finish, duration); });
      function finish() {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      }
      signal.addEventListener('abort', finish, { once: true });
    });
  }
  async function applyBasemapTiles(basemap: Basemap) {
    const instance = map;
    if (!active || !instance || basemapSwitching || appliedBasemap === basemap) return;
    // Street and Muted Street share one OSM source. Only paint changes.
    if (basemap !== "satellite" && appliedBasemap !== "satellite") {
      applyBaseAppearance(instance, basemap);
      appliedBasemap = basemap;
      basemapError = "";
      if (!automaticBasemap) onbasemap(basemap);
      return;
    }
    const request = ++basemapRequest;
    const controller = new AbortController();
    basemapAbort = controller;
    // Swapping imagery leaves the locations source and its motion intact.
    basemapSwitching = true;
    pendingBasemap = basemap;
    basemapError = "";
    reportBasemapTransition(instance, 'loading');
    const previous = appliedBasemap ?? "vector";
    const previousRaster = activeRaster;
    const stagedRaster = previousRaster === 'base' ? 'alternate-base' : 'base';
    const reuseRaster = Boolean(instance.getSource(stagedRaster) && instance.getLayer(stagedRaster));
    try {
      // Keep the outgoing layer behind the staged source until its coverage
      // is ready and its fade has finished.
      if (reuseRaster) {
        // Reuse the hidden provider so a zoom does not revalidate the full style.
        applyRasterAppearance(instance, basemap, stagedRaster);
        instance.setPaintProperty(stagedRaster, 'raster-fade-duration', 0);
        instance.setPaintProperty(stagedRaster, 'raster-opacity-transition', { duration: 0, delay: 0 });
        instance.setPaintProperty(stagedRaster, 'raster-opacity', 0);
        instance.moveLayer(stagedRaster, 'transport');
        instance.setLayoutProperty(stagedRaster, 'visibility', 'visible');
      } else {
        instance.addSource(stagedRaster, baseRasterSource(basemap));
        updateMapTileMemoryCache(instance, cacheTuning.ramTiles);
        instance.addLayer(
          { id: stagedRaster, type: "raster", source: stagedRaster, paint: {
            ...baseRasterPaint(basemap), 'raster-fade-duration': 0, 'raster-opacity': 0,
            'raster-opacity-transition': { duration: 0, delay: 0 },
          } },
          "transport",
        );
      }
      const ready = await waitForSourceReady(instance, stagedRaster, controller.signal, RASTER_READY_TIMEOUT_MS, () => !instance.isMoving());
      if (request !== basemapRequest || map !== instance) return;
      if (targetBasemap !== basemap) controller.abort();
      controller.signal.throwIfAborted();
      if (!ready) throw new Error('Basemap tiles unavailable');
      const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : cacheTuning.basemapFadeMs;
      instance.setPaintProperty(stagedRaster, 'raster-opacity-transition', { duration, delay: 0 });
      instance.setPaintProperty(stagedRaster, 'raster-opacity', 1);
      await waitForBasemapFade(duration, controller.signal);
      if (request !== basemapRequest || map !== instance) return;
      if (targetBasemap !== basemap) controller.abort();
      controller.signal.throwIfAborted();
      applyBaseAppearance(instance, basemap, stagedRaster);
      instance.setPaintProperty(stagedRaster, 'raster-fade-duration', cacheTuning.tileFadeMs);
      if (reuseRaster) instance.setLayoutProperty(previousRaster, 'visibility', 'none');
      else removeRaster(instance, previousRaster);
      activeRaster = stagedRaster;
      appliedBasemap = basemap;
      if (!automaticBasemap) onbasemap(basemap);
    } catch {
      if (map === instance && request === basemapRequest) {
        // A superseded request must never overwrite the latest toolbar/URL
        // intent. Its candidate is removed before the next handoff starts.
        if (!controller.signal.aborted && targetBasemap === basemap) {
          if (automaticBasemap) failedBasemap = basemap;
          else onbasemap(previous);
          basemapError = `${basemapLabel(basemap)} imagery is unavailable. ${basemapLabel(previous)} remains selected.`;
        }
      }
    } finally {
      if (map === instance && request === basemapRequest && activeRaster !== stagedRaster) {
        if (reuseRaster) instance.setLayoutProperty(stagedRaster, 'visibility', 'none');
        else removeRaster(instance, stagedRaster);
      }
      if (request === basemapRequest) {
        reportBasemapTransition(instance, controller.signal.aborted || basemapError ? 'idle' : 'ready');
        if (basemapAbort === controller) basemapAbort = undefined;
        basemapSwitching = false;
        pendingBasemap = undefined;
      }
    }
  }
  function setData() {
    if (usingMvt) return;
    jsonMotionController?.cancel();
    const source = map?.getSource("locations") as GeoJSONSource | undefined;
    if (!source || !map) return;
    const startedAt = performance.now();
    if (mode === "public-release") return;
    const data = createJsonMapCollection(mapped, mode === "candidate-preview" ? "real-preview" : mode);
    setJsonFallbackData(map, data);
    const sourceMaterializeMs = Math.round(performance.now() - startedAt);
    onmaptiming?.({
      sourceMaterializeMs,
      clusterReadyMs: null,
      sourceFeatureCount: data.features.length,
      zoomSettleMs,
    });
    // `idle` waits for MapLibre's worker/source work to settle, so diagnostics make
    // cluster-index latency visible rather than conflating it with request time.
    const instance = map;
    instance.once("idle", () => {
      if (map === instance)
        onmaptiming?.({
          sourceMaterializeMs,
          clusterReadyMs: Math.round(performance.now() - startedAt),
          sourceFeatureCount: data.features.length,
          zoomSettleMs,
        });
    });
  }
  function clusterImage(outerColor: string, innerColor: string) {
    const size = 132,
      canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d")!;
    context.scale(3, 3);
    context.beginPath();
    context.arc(22, 22, 20, 0, Math.PI * 2);
    context.fillStyle = outerColor;
    context.fill();
    context.beginPath();
    context.arc(22, 22, 15, 0, Math.PI * 2);
    context.fillStyle = innerColor;
    context.fill();
    return context.getImageData(0, 0, size, size);
  }
  function loadClusterImages() {
    if (!map) return;
    // Cluster body and count deliberately live in one symbol layer. This prevents the
    // old circle-layer/symbol-layer race that left count text visible for a frame.
    // Cluster colors express size only; category colors stay on facility pins.
    // Blue distinguishes approximate-only groups and outlines mixed precision.
    if (!map.hasImage("cluster-low"))
      map.addImage("cluster-low", clusterImage("#b5e28c99", "#70bf49"), { pixelRatio: 3 });
    if (!map.hasImage("cluster-mid"))
      map.addImage("cluster-mid", clusterImage("#f1d35799", "#efcc51"), { pixelRatio: 3 });
    if (!map.hasImage("cluster-high"))
      map.addImage("cluster-high", clusterImage("#fd9c7399", "#f39a50"), { pixelRatio: 3 });
    if (!map.hasImage("cluster-very-high"))
      map.addImage("cluster-very-high", clusterImage("#ed8b7599", "#df886a"), { pixelRatio: 3 });
    if (!map.hasImage("reference-marker"))
      map.addImage("reference-marker", clusterImage("#ff695ce6", "#d8473fe6"), { pixelRatio: 3 });
  }
  function scheduleClusterSettings() {
    nativeMotionController?.invalidate();
    if (clusterUpdateTimer) clearTimeout(clusterUpdateTimer);
    clusterUpdateTimer = setTimeout(async () => {
      if (usingMvt && map) {
        try {
          setMvtClusterCutoff(map, mapState.sourceId ?? undefined, clusterMaxZoom);
          appliedMvtTileSignature = `${mapState.sourceId ?? ""}:${clusterMaxZoom}`;
          clusterSettingsError = "";
        } catch {
          clusterSettingsError = "The server-generated tile hierarchy could not be updated.";
        }
        return;
      }
      const source = isNativeMap() ? map?.getSource("locations") as GeoJSONSource | undefined : undefined;
      if (!source) return;
      try {
        const startedAt = performance.now();
        roundedClusterTilesAvailable = setClusterTileRounding(map!, clusterMaxZoom);
        nativeIndexUpdates++;
        const enabled = clusteringEnabled;
        appliedNativeClustering = enabled;
        await source.setClusterOptions({
          cluster: enabled,
          clusterRadius,
          clusterMaxZoom: nativeClusterMaxZoom(clusterMaxZoom),
        });
        if (map?.getSource('locations') !== source) return;
        nativeRebuildMs = Math.round(performance.now() - startedAt);
        clusterSettingsError = useRoundedClusterTiles(clusterMaxZoom) && !roundedClusterTilesAvailable
          ? `This MapLibre build cannot apply half-zoom tile selection; effective cutoff is zoom ${nativeClusterMaxZoom(clusterMaxZoom) + 1}.`
          : "";
      } catch {
        if (map?.getSource('locations') === source) clusterSettingsError = "Cluster settings could not be applied.";
      }
    }, clusterRebuildDebounce);
  }
  function updateVisualSettings() {
    if (!map || !isNativeMap()) return;
    if (usingMvt) {
      applyFacilityPinScale(map, pinScale);
      syncMvtReferenceAreas(map);
      const selected = activeApproximateAreaKey();
      const selectedArea = selected ? ['==', ['get', 'feature_key'], selected] : false;
      if (map.getLayer("mvt-approx-reference-area"))
        map.setPaintProperty("mvt-approx-reference-area", "fill-opacity", ['case', selectedArea, Math.min(0.16, referenceOpacity), 0] as any);
      if (map.getLayer("mvt-approx-reference-outline"))
        map.setPaintProperty("mvt-approx-reference-outline", "line-opacity", ['case', selectedArea, 0.92, 0] as any);
      if (map.getLayer("mvt-source-coordinates"))
        map.setPaintProperty("mvt-source-coordinates", "circle-radius", coordinateRadius);
      if (map.getLayer("mvt-reference-kind"))
        map.setLayoutProperty("mvt-reference-kind", "visibility", showReferenceLabels ? "visible" : "none");
      return;
    }
    if (mode === 'public-release') { syncSelectedApproximateArea(map); syncSelectedMunicipalityArea(map); }
    applyRealPreviewVisualSettings(map, {
      referenceRadiusKm,
      referenceOpacity,
      coordinateRadius,
      pinScale,
      showReferenceLabels,
      selectedKey: activeApproximateAreaKey(),
    });
    refreshOverlapBadges(map);
  }
  function activeApproximateAreaKey(): string | null {
    // MVT aggregate references have opaque 32-hex feature keys and are
    // inspected separately from a record detail. Individual record points
    // must track the current selected detail ID instead of a stale click key.
    if (selectedReferenceKey && /^[a-f0-9]{32}$/i.test(selectedReferenceKey))
      return selectedReferenceKey;
    return mapState.selectedId;
  }
  function syncSelectedApproximateArea(instance: MapLibreMap) {
    const source = instance.getSource('approximate-reference-area') as GeoJSONSource | undefined;
    if (!source) {
      syncedApproximateAreaSource = undefined;
      syncedApproximateAreaKey = undefined;
      syncedApproximateAreaCollection = undefined;
      return;
    }
    const key = activeApproximateAreaKey();
    if (source === syncedApproximateAreaSource && key === syncedApproximateAreaKey
      && visibleNativeCollection === syncedApproximateAreaCollection) return;
    source.setData(createSelectedApproximateReferenceArea(
      visibleNativeCollection?.features ?? [], key, DEFAULT_REFERENCE_RADIUS_KM,
    ) as any);
    syncedApproximateAreaSource = source;
    syncedApproximateAreaKey = key;
    syncedApproximateAreaCollection = visibleNativeCollection;
  }
  let syncedMunicipalityAreaSignature = '';
  function syncSelectedMunicipalityArea(instance: MapLibreMap) {
    const ids = overlapList?.members.map(member => member.id) ?? (mapState.selectedId ? [mapState.selectedId] : []);
    const groups = [...new Map(ids.flatMap(id => {
      const group = municipalitiesByMember.get(id);
      return group ? [[group.code, group] as const] : [];
    })).values()];
    const signature = JSON.stringify([municipalityData?.artifactSha256, groups.map(group => group.code)]);
    const sourceId = 'municipality-reference-selected-area';
    let source = instance.getSource(sourceId) as GeoJSONSource | undefined;
    if (source && syncedMunicipalityAreaSignature === signature) return;
    const data = { type: 'FeatureCollection' as const, features: groups.map(group => ({ type: 'Feature' as const,
      properties: { municipality_code: group.code }, geometry: group.boundary })) };
    if (!source) {
      if (!groups.length) return;
      instance.addSource(sourceId, { type: 'geojson', data });
      addCoarseAreaLayers(instance, sourceId);
    } else source.setData(data);
    syncedMunicipalityAreaSignature = signature;
  }
  $effect(() => {
    overlapList; municipalitiesByMember; mapState.selectedId; nativeStyleReady;
    untrack(() => { if (map && nativeStyleReady) syncSelectedMunicipalityArea(map); });
  });
  function updateVisibleApproximateCount(instance: MapLibreMap): void {
    if (!isNativeMap() || !instance.getLayer("aggregate-outer")) {
      visibleApproximateCount = 0;
      return;
    }
    visibleApproximateCount = instance.queryRenderedFeatures({ layers: ["aggregate-outer"] }).length;
  }
  function sampleDebugDimensions() {
    if (!host || !map) return;
    const canvas = map.getCanvas();
    ramTileCaches = getMapTileMemoryCacheDiagnostics(map);
    debugDimensions = { width: host.clientWidth, height: host.clientHeight, canvasWidth: canvas.width, canvasHeight: canvas.height };
  }
  const debugClusterMode = $derived(clusterEnabledOverride === null ? 'auto' : clusterEnabledOverride ? 'on' : 'off');
  const clusteringEnabled = $derived(clusterEnabledOverride ?? (mode === 'public-release' && (mapMatchesStatus === 'loading' || mapMatchesStatus === 'error')
    ? (appliedNativeClustering ?? false)
    : clusterFilteredPopulation(filteredMappedCount, null, clusterStartCount)));
  $effect(() => {
    if (!active || !nativeStyleReady || mode !== 'public-release') return;
    const instance = map;
    if (!instance) return;
    const controller = new ViewportClusteringController(instance, {
      enabled: () => active && debugClusterMode === 'auto' && clusteringEnabled && mapMatchesStatus !== 'loading' && mapMatchesStatus !== 'error',
      threshold: () => clusterViewportCount, cutoff: () => clusterMaxZoom,
      beforeChange: expanding => nativeMotionController?.onDisplayChange(expanding),
      onPending: pending => nativeMotionController?.onDisplayPending(pending),
      onChange: (expanded, count) => { if (viewportPinsExpanded !== expanded) { viewportBadgesPending = true; overlapBadgeSignature = ''; } viewportPinsExpanded = expanded; viewportPinCount = count; },
    });
    viewportClustering = controller;
    return () => { controller.dispose(); if (viewportClustering === controller) viewportClustering = undefined; };
  });
  $effect(() => {
    clusterViewportCount; clusterStartCount; clusterEnabledOverride; clusterMaxZoom; mapMatchesStatus; filteredMappedCount;
    untrack(() => viewportClustering?.refresh(true));
  });
  const currentDisplaySettings: MapDisplaySettings = $derived({ clusterMode: debugClusterMode, clusterMaxZoom, clusterStartCount, clusterViewportCount, pinScale });
  let handledDisplaySettingsId = 0;
  $effect(() => { onDisplaySettingsChange?.(currentDisplaySettings); });
  $effect(() => {
    const request = displaySettingsRequest;
    if (!request || !Number.isSafeInteger(request.id) || request.id <= 0 || request.id <= handledDisplaySettingsId || !active || !nativeStyleReady || !map) return;
    handledDisplaySettingsId = request.id;
    const next = mergeMapDisplaySettings(currentDisplaySettings, request.patch);
    const wasClustering = clusteringEnabled;
    const cutoffChanged = next.clusterMaxZoom !== clusterMaxZoom;
    clusterEnabledOverride = next.clusterMode === 'auto' ? null : next.clusterMode === 'on';
    clusterMaxZoom = next.clusterMaxZoom;
    clusterStartCount = next.clusterStartCount;
    clusterViewportCount = next.clusterViewportCount;
    pinScale = next.pinScale;
    if (cutoffChanged || wasClustering !== clusteringEnabled) scheduleClusterSettings();
    updateVisualSettings();
  });
  const ms = (value: number | null) => value === null ? 'Not sampled' : `${value} ms`;
  const debugSession = $derived([
    { label: 'Release', value: publicReleaseId ?? (isRealPreview() ? 'Private preview' : 'Not loaded') },
    { label: 'Manifest', value: publicReleaseManifestIdentity?.manifestSha256 ?? 'Unavailable' },
    { label: 'Restriction generation', value: String(publicReleaseManifestIdentity?.suppressionGeneration ?? 'Unavailable') },
    { label: 'List shown / total', value: searchDiagnostics ? `${searchDiagnostics.shown.toLocaleString()} / ${searchDiagnostics.total?.toLocaleString() ?? 'Unavailable'} · ${searchDiagnostics.listStatus}` : 'Unavailable' },
    { label: 'Matching mapped IDs', value: `${searchDiagnostics?.matchesStatus ?? mapMatchesStatus} · ${searchDiagnostics?.matchingMappedCount ?? mapMatchingIds?.length ?? 'No mask'}` },
    { label: 'Spatial scope', value: searchDiagnostics?.scope ?? searchScope?.kind ?? 'None' },
    { label: 'Filtered / loaded mapped', value: `${filteredMappedCount.toLocaleString()} / ${nativeRepresentedCount.toLocaleString()}` },
    { label: 'Pins in current view', value: viewportPinCount === null ? 'Not sampled' : viewportPinCount > clusterViewportCount ? `More than ${clusterViewportCount}` : String(viewportPinCount) },
    { label: 'Viewport expansion', value: viewportPinsExpanded ? 'Individual pins' : clusterViewportCount === 0 ? 'Disabled' : 'Clustered or zoom cutoff' },
    { label: 'Clustering', value: `${debugClusterMode} · ${clusteringEnabled ? 'on' : 'off'} · threshold ${clusterStartCount.toLocaleString($language)}` },
    { label: 'Map container / canvas', value: `${debugDimensions.width} × ${debugDimensions.height} / ${debugDimensions.canvasWidth} × ${debugDimensions.canvasHeight}` },
    { label: 'Zoom / bearing / pitch', value: `${mapState.viewport.zoom.toFixed(2)} / ${(mapState.viewport.bearing ?? 0).toFixed(1)}° / ${cameraPitch.toFixed(1)}°` },
    { label: 'Basemap / terrain', value: `${appliedBasemap ?? 'Not loaded'} / ${terrainEnabled ? 'on' : 'off'}` },
  ]);
  const debugRenderer = $derived(usingMvt ? [
    { label: 'Renderer', value: 'Vector tiles' },
    { label: 'Source / camera idle', value: `${mvtSourceReady ? 'ready' : 'waiting'} · ${ms(mvtSourceReadyMs)} / ${ms(mvtCameraSettleMs)}` },
    { label: 'Browser-visible resources', value: `${mvtLoadedTileResources} · ${mvtTransferBytes ?? 'Unavailable'} bytes · ${ms(mvtRequestDurationMs)}` },
    { label: 'Rendered marks', value: String(mvtRenderedFeatureCount ?? 'Not sampled') },
  ] : [
    { label: 'Renderer', value: 'Native GeoJSON / Supercluster' },
    { label: 'Snapshot', value: nativeSnapshotId },
    { label: 'Feed / requests', value: `${feedStatus} / ${nativeFeedRequests}` },
    { label: 'Cache', value: `${nativeCacheStatus} · ${nativeCacheEntries ?? 'Unavailable'} entries` },
    { label: 'Decoded projection', value: nativeDecodedBytes === null ? 'Unavailable' : `${(nativeDecodedBytes / 1048576).toFixed(2)} MB` },
    { label: 'Units / approximate references', value: `${nativeUnitCount.toLocaleString()} / ${nativeApproximateCount.toLocaleString()}` },
    { label: 'Index updates', value: String(nativeIndexUpdates) },
    { label: tr('Cluster animation state', $language), value: clusterMotionState },
    { label: 'Persistent index', value: cacheTuning.indexEnabled ? indexCacheDiagnostic?.state ?? 'Not sampled' : 'Disabled' },
    { label: 'Cache builds / restores', value: `${indexCacheDiagnostic?.builds ?? 0} / ${indexCacheDiagnostic?.restores ?? 0}` },
    { label: tr('Stored index size', $language), value: indexCacheDiagnostic?.storedBytes == null ? 'Not sampled' : `${(indexCacheDiagnostic.storedBytes / 1048576).toFixed(2)} MiB` },
    ...(indexCacheReasonLabel(indexCacheDiagnostic?.reason) ? [{ label: tr('Index cache reason', $language), value: tr(indexCacheReasonLabel(indexCacheDiagnostic?.reason)!, $language) }] : []),
    { label: 'Tile cache hits / misses', value: `${tileCacheDiagnostic.hits} / ${tileCacheDiagnostic.misses}` },
    { label: tr('Street app hits / misses / browser-managed requests', $language), value: `${tileCacheDiagnostic.streetHits} / ${tileCacheDiagnostic.streetMisses} / ${tileCacheDiagnostic.streetDelegations}` },
    { label: tr('Satellite app hits / misses / browser-managed requests', $language), value: `${tileCacheDiagnostic.satelliteHits} / ${tileCacheDiagnostic.satelliteMisses} / ${tileCacheDiagnostic.satelliteDelegations}` },
    { label: 'Tile cache entries / size', value: `${tileCacheDiagnostic.entries} / ${(tileCacheDiagnostic.bytes / 1048576).toFixed(2)} MiB` },
    { label: 'Tile cache evictions / HTTP cache', value: `${tileCacheDiagnostic.evictions} / ${tileCacheDiagnostic.policyDelegations}` },
    { label: tr('World baseline', $language), value: worldCacheDiagnostic.status },
    { label: tr('World cache size', $language), value: `${(worldCacheDiagnostic.bytes / 1048576).toFixed(2)} MiB` },
    { label: tr('World chunks ready', $language), value: `${worldCacheDiagnostic.readyChunks} / ${worldCacheDiagnostic.totalChunks}` },
    { label: tr('World hits / requests', $language), value: `${worldCacheDiagnostic.hits} / ${worldCacheDiagnostic.requests}` },
    { label: 'Rendered marks', value: String(nativeRenderedCount ?? 'Not sampled') },
    { label: 'Feed / source ready / rebuild', value: `${ms(nativeFeedMs)} / ${ms(nativeIndexMs)} / ${ms(nativeRebuildMs)}` },
    { label: 'Camera moveend / idle', value: `${ms(nativeCameraMoveendMs)} / ${ms(nativeCameraIdleMs)}` },
    { label: 'Pending at moveend', value: `Basemap ${nativeBasemapPendingAtMoveend ? 'yes' : 'no'} · overlay ${nativeOverlayPendingAtMoveend ? 'yes' : 'no'}` },
    ...(cacheClearStatus ? [{ label: 'Cache action', value: cacheClearStatus }] : []),
  ]);
  const diagnosticSnapshot = $derived(safeDiagnosticSnapshot({
    mode, release: publicReleaseId ?? null, manifest: publicReleaseManifestIdentity?.manifestSha256 ?? null,
    restrictionGeneration: publicReleaseManifestIdentity?.suppressionGeneration ?? null, search: searchDiagnostics,
    loadedMapped: nativeRepresentedCount, filteredMapped: filteredMappedCount, renderedMarks: nativeRenderedCount, clusteringThreshold: clusterStartCount,
    feedRequests: nativeFeedRequests, decodedBytes: nativeDecodedBytes, cacheEntries: nativeCacheEntries,
    indexUpdates: nativeIndexUpdates,
    feedMs: nativeFeedMs, indexMs: nativeIndexMs, rebuildMs: nativeRebuildMs,
    cameraMoveendMs: nativeCameraMoveendMs, cameraIdleMs: nativeCameraIdleMs,
    ...debugDimensions, zoom: mapState.viewport.zoom, bearing: mapState.viewport.bearing ?? 0, pitch: cameraPitch,
    clusterMode: debugClusterMode, clusterRadius, clusterMaxZoom, clusterMotionDuration, clusterMotionLimit, clusterMotionIdleDelay, pinScale, layout: layoutTuning,
    cache: cacheTuning,
    worldCache: worldTuning, worldCacheMetrics: worldCacheDiagnostic,
    cacheMetrics: { indexState: indexCacheDiagnostic?.state ?? null, builds: indexCacheDiagnostic?.builds ?? 0,
      indexReason: indexCacheDiagnostic?.reason ?? null, indexStoredBytes: indexCacheDiagnostic?.storedBytes ?? null,
      restores: indexCacheDiagnostic?.restores ?? 0, tileEntries: tileCacheDiagnostic.entries, tileBytes: tileCacheDiagnostic.bytes,
      tileHits: tileCacheDiagnostic.hits, tileMisses: tileCacheDiagnostic.misses, tileEvictions: tileCacheDiagnostic.evictions,
      tileEntryEvictions: tileCacheDiagnostic.entryEvictions, tileByteEvictions: tileCacheDiagnostic.byteEvictions,
      tileExpiredEvictions: tileCacheDiagnostic.expiredEvictions, ramTileCaches,
      terrainEnabled, effectiveTileFadeMs: terrainEnabled ? 0 : cacheTuning.tileFadeMs,
      worldTileFadeMs: terrainEnabled ? 0 : cacheTuning.tileFadeMs,
      httpDelegations: tileCacheDiagnostic.policyDelegations, streetHits: tileCacheDiagnostic.streetHits, streetMisses: tileCacheDiagnostic.streetMisses, streetDelegations: tileCacheDiagnostic.streetDelegations,
      satelliteHits: tileCacheDiagnostic.satelliteHits, satelliteMisses: tileCacheDiagnostic.satelliteMisses, satelliteDelegations: tileCacheDiagnostic.satelliteDelegations },
  }));
  function resetTemporarySettings() {
    statusTracker?.resetAnimation();
    clusterRadius = DEFAULT_CLUSTER_RADIUS; clusterMaxZoom = DEFAULT_CLUSTER_MAX_ZOOM;
    clusterStartCount = CLUSTERING_POPULATION_THRESHOLD; clusterViewportCount = 1000; clusterEnabledOverride = null;
    referenceRadiusKm = DEFAULT_REFERENCE_RADIUS_KM; referenceOpacity = 0.22; coordinateRadius = 6.5;
    pinScale = DEFAULT_FACILITY_PIN_SCALE; showReferenceLabels = false; useV1Pins = true; clusterZoomDuration = defaultClusterZoomDuration; clusterRebuildDebounce = 150;
    clusterMotionDuration = DEFAULT_CLUSTER_MOTION_MS; clusterMotionLimit = DEFAULT_CLUSTER_MOTION_LIMIT; clusterMotionIdleDelay = DEFAULT_CLUSTER_IDLE_MS;
    clusterMotionCooldown = DEFAULT_CLUSTER_COOLDOWN_MS; nativeMotionController?.cancel();
    onLayoutTuningReset?.(); scheduleClusterSettings(); updateVisualSettings(); void updatePinMode();
  }
  $effect(() => {
    mapState.selectedId;
    if (!mapState.selectedId) { pendingSelectionFocus = null; selectionFocus = null; }
    syncSelectionOverlayWhenReady(map, updateVisualSettings);
  });
  $effect(() => {
    const selectedId = mapState.selectedId;
    if (mode === 'public-release' && selectedReferenceKey !== null && selectedReferenceKey !== selectedId) {
      selectedReferenceKey = null;
      syncSelectionOverlayWhenReady(map, updateVisualSettings);
    }
  });
  // A reference area belongs to the current inspected aggregate only. Keep it
  // through the reference request, then clear it as soon as that inspection is
  // dismissed so a stale red area cannot survive behind an unrelated view.
  $effect(() => {
    if (mapState.aggregateMemberIds !== null) {
      hadAggregateInspection = true;
      return;
    }
    if (hadAggregateInspection) {
      hadAggregateInspection = false;
      if (selectedReferenceKey !== null) {
        selectedReferenceKey = null;
        syncSelectionOverlayWhenReady(map, updateVisualSettings);
      }
    }
  });
  $effect(() => {
    const publishPanel = onDebugPanel;
    if (!active || mode === 'synthetic' || !publishPanel) return;
    publishPanel(debugPanel);
    return () => publishPanel(undefined);
  });
  let pinModeGeneration = 0;
  async function updatePinMode() {
    nativeMotionController?.cancel();
    const instance = map;
    if (!instance) return;
    const generation = ++pinModeGeneration;
    const enabled = useV1Pins;
    try {
      await setRealPreviewPinMode(instance, enabled, `${import.meta.env.BASE_URL}v1-pins/`);
      if (generation === pinModeGeneration && map === instance) pinModeError = "";
    } catch {
      if (generation !== pinModeGeneration || map !== instance) return;
      useV1Pins = false;
      pinModeError = "The V1 pin images could not be loaded.";
      void setRealPreviewPinMode(instance, false, `${import.meta.env.BASE_URL}v1-pins/`);
    }
  }
  function restoreNativeProjection(instance: MapLibreMap, data: JsonMapCollection): void {
    viewportClustering?.invalidate();
    nativeMotionController?.invalidate();
    invalidateOverlap(); visibleNativeCollection = data;
    filteredMappedCount = representedMappedCount(data);
    const enabled = clusteringEnabled;
    const replaceSource = !hasRealPreviewMapLayers(instance) || appliedNativeClustering !== enabled;
    nativeIndexUpdates++;
    if (!replaceSource) {
      setRealPreviewMapData(instance, withPersistentIndexIdentity(data));
    } else {
      // Changing cluster mode in place reindexes the previous pins first.
      // Install the next pins and their cluster mode in the same source update.
      loadClusterImages();
      removeLocationLayers(instance);
      addRealPreviewMapLayers(instance, withPersistentIndexIdentity(data), { enabled, radius: clusterRadius, maxZoom: clusterMaxZoom });
      appliedNativeClustering = enabled;
      roundedClusterTilesAvailable = setClusterTileRounding(instance, clusterMaxZoom);
    }
    // A style reload can recreate layers with the same IDs but without their
    // runtime motion masks or camera-level tile selection.
    nativeMotionController?.configureLayers();
    const source = instance.getSource('locations');
    if (source) useCameraZoomLod(source as GeoJSONSource & CameraLodSource);
    if (mode === "public-release") updatePublicPinCategoryFilter(instance);
    updateVisualSettings();
    if (replaceSource) void updatePinMode();
  }
  function withPersistentIndexIdentity(data: JsonMapCollection, background = false): JsonMapCollection {
    if (mode !== 'public-release') return data;
    const prepared = withSharedPointKeys(data, data === visibleNativeCollection ? currentOverlapIndex() : undefined);
    if (!publicReleaseManifestIdentity) return prepared;
    return { ...prepared, [INDEX_CACHE_FIELD]: { ...publicReleaseManifestIdentity, profile: 'official',
      session: indexCacheSession, maxMiB: cacheTuning.indexMaxMiB,
      ...(background || (clusterRadius === DEFAULT_CLUSTER_RADIUS && clusterMaxZoom === DEFAULT_CLUSTER_MAX_ZOOM && sameVisibleMapFeatures(defaultPublicCollection(), data)) ? { slot: 'default', defaultFeatureCount: data.features.length } : {}),
      ...(background ? { background: true } : {}), enabled: cacheTuning.indexEnabled && !municipalityData?.candidate } } as JsonMapCollection;
  }
  function defaultPublicCollection(): JsonMapCollection {
    return mergeMunicipalityReferences(nativeFullCollection ?? { type: 'FeatureCollection', features: [] },
      municipalityData && municipalityReleaseMatches(municipalityData, publicReleaseManifestIdentity) ? municipalityData.municipalities : []);
  }
  function defaultIndexSignature(): string {
    return JSON.stringify([publicReleaseManifestIdentity, DEFAULT_CLUSTER_RADIUS, nativeClusterMaxZoom(DEFAULT_CLUSTER_MAX_ZOOM), municipalityData?.artifactSha256]);
  }
  // A shared filtered URL should also leave the default view warm. Build it
  // after the visible source is ready, reuse the verified feed, then release
  // the extra native source as soon as its snapshot is saved/restored.
  $effect(() => {
    const instance = map, signature = defaultIndexSignature();
    const needed = active && mode === 'public-release' && feedStatus === 'ready' && nativeFullCollection
      && publicReleaseManifestIdentity && cacheTuning.indexEnabled && !municipalityData?.candidate
      && defaultIndexReadySignature !== signature;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sourceId = 'locations-default-cache';
    const warm = () => {
      if (!instance || !needed || instance.getSource(sourceId)) return;
      if (instance.isMoving() || !instance.isSourceLoaded('locations')) { timer = setTimeout(warm, 1000); return; }
      // Foreground default builds get the first chance to populate their slot.
      if (clusterRadius === DEFAULT_CLUSTER_RADIUS && clusterMaxZoom === DEFAULT_CLUSTER_MAX_ZOOM && sameVisibleMapFeatures(visibleNativeCollection, defaultPublicCollection())) return;
      warmingDefaultSignature = signature;
      instance.addSource(sourceId, realPreviewClusterSource(withPersistentIndexIdentity(defaultPublicCollection(), true),
        { enabled: true, radius: DEFAULT_CLUSTER_RADIUS, maxZoom: DEFAULT_CLUSTER_MAX_ZOOM }));
    };
    if (needed) timer = setTimeout(warm, 1000);
    return () => {
      clearTimeout(timer); warmingDefaultSignature = null;
      if (instance?.getSource(sourceId)) instance.removeSource(sourceId);
    };
  });
  function applyTileFades(instance: MapLibreMap) {
    for (const layer of ['base', 'alternate-base', 'world-satellite', 'transport'])
      if (instance.getLayer(layer)) instance.setPaintProperty(layer, 'raster-fade-duration', cacheTuning.tileFadeMs);
  }
  function updateCacheTuning(value: CacheTuning) {
    const previous = cacheTuning;
    const bounded = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
    cacheTuning = { ...value, indexMaxMiB: bounded(value.indexMaxMiB, 8, 64), tileMaxMiB: bounded(value.tileMaxMiB, 4, 64),
      tileMaxEntries: bounded(value.tileMaxEntries, 32, 2048), tileTtlHours: bounded(value.tileTtlHours, 1, 168),
      ramTiles: bounded(value.ramTiles, 32, 256), baselineOpacity: bounded(value.baselineOpacity, 0, 1),
      tileFadeMs: Number.isFinite(value.tileFadeMs) ? Math.round(bounded(value.tileFadeMs, 0, 1000)) : BASE_RASTER_FADE_MS,
      basemapFadeMs: Number.isFinite(value.basemapFadeMs) ? Math.round(bounded(value.basemapFadeMs, 0, 1000)) : defaultCacheTuning.basemapFadeMs };
    updateTileCacheSettings({ enabled: value.tileEnabled, maxBytes: cacheTuning.tileMaxMiB * 1048576,
      maxEntries: cacheTuning.tileMaxEntries, maxTtlMs: cacheTuning.tileTtlHours * 3600000 });
    indexCacheChannel?.postMessage({ command: 'settings', session: indexCacheSession, enabled: value.indexEnabled, maxMiB: cacheTuning.indexMaxMiB });
    if ((previous.indexEnabled && !value.indexEnabled) || cacheTuning.indexMaxMiB < previous.indexMaxMiB) {
      void trimClusterIndexCache(cacheTuning.indexMaxMiB).catch(() => { cacheClearStatus = 'Index storage unavailable.'; });
    }
    if (map) {
      updateMapTileMemoryCache(map, cacheTuning.ramTiles);
      applyTileFades(map);
      if (map.getLayer('world-land')) map.setPaintProperty('world-land', 'fill-opacity', cacheTuning.baselineOpacity);
      applyWorldBaselineOpacity(map, cacheTuning.baselineOpacity);
    }
  }
  function updateWorldTuning(value: WorldCacheTuning) {
    const settings = updateWorldBaselineSettings({ enabled: value.enabled, maxZoom: value.maxZoom, satelliteMaxZoom: value.satelliteMaxZoom, maxBytes: value.maxMiB * 1048576 });
    worldTuning = { enabled: settings.enabled, maxZoom: settings.maxZoom, satelliteMaxZoom: settings.satelliteMaxZoom, maxMiB: settings.maxBytes / 1048576 };
  }
  function resetCacheTuning() {
    resetTileCacheSettings(); updateCacheTuning({ ...defaultCacheTuning });
    const settings = resetWorldBaselineSettings();
    worldTuning = { enabled: settings.enabled, maxZoom: settings.maxZoom, satelliteMaxZoom: settings.satelliteMaxZoom, maxMiB: settings.maxBytes / 1048576 };
  }
  async function clearWorldCache() {
    try { await clearWorldBaselineCache(); cacheClearStatus = 'World map cache cleared.'; }
    catch { cacheClearStatus = 'World map storage unavailable.'; }
  }
  async function clearBuiltIndex() {
    try { await clearClusterIndexCache(); cacheClearStatus = 'Built index cache cleared.'; }
    catch { cacheClearStatus = 'Index storage unavailable.'; }
  }
  async function clearViewedTiles() {
    try { await clearTileCache(); cacheClearStatus = 'Viewed tile cache cleared.'; }
    catch { cacheClearStatus = 'Tile storage unavailable.'; }
  }
  async function addLayers() {
    if (!map || !active) return;
    loadClusterImages();
    if (mode === "public-release" && !publicReleaseId) return;
    if (mode !== "synthetic") {
      if (mode === "public-release" && nativeFullCollection
        && requestedPublicReleaseId === publicReleaseId
        && requestedPublicReleaseIdentity === publicReleaseIdentity) {
        restoreNativeProjection(map, filteredNativeCollection(nativeFullCollection));
        roundedClusterTilesAvailable = setClusterTileRounding(map, clusterMaxZoom);
        updateVisualSettings();
        startupStage = "rendering";
        feedStatus = "ready";
        return;
      }
      await loadNativeFeed();
      return;
    }
    await loadJsonFallbackImages(
      map,
      `${import.meta.env.BASE_URL}v1-pins/`,
    );
    addJsonLocationLayers(map, createJsonMapCollection(mapped, mode));
  }
  async function loadNativeFeed() {
    nativeMotionController?.invalidate();
    const instance = map;
    if (!instance || !active) return;
    if (mode === "public-release" && !publicReleaseId) return;
    if (mode === "candidate-preview" && candidateValidationFailed) return;
    if (mode === "public-release" && (requestedPublicReleaseId !== publicReleaseId || requestedPublicReleaseIdentity !== publicReleaseIdentity)) {
      requestedPublicReleaseId = publicReleaseId;
      requestedPublicReleaseIdentity = publicReleaseIdentity;
      requestedFeedSourceId = undefined;
      nativeFullCollection = undefined;
      if (instance.getSource("locations")) { nativeIndexUpdates++; setRealPreviewMapData(instance, { type: "FeatureCollection", features: [] }); }
    }
    const sourceId = null;
    if (requestedFeedSourceId === sourceId &&
        (feedStatus === "loading" || (feedStatus === "ready" && instance.getSource("locations")))) return;
    requestedFeedSourceId = sourceId;
    feedAbort?.abort();
    const controller = new AbortController();
    feedAbort = controller;
    const generation = ++feedGeneration;
    const styleGeneration = nativeStyleGeneration;
    feedStatus = "loading";
    startupStage = "fetching";
    nativeCacheStatus = 'unavailable';
    indexCacheDiagnostic = null;
    nativeFeedRequests++;
    nativeFeedMs = null;
    nativeIndexMs = null;
    nativeIndexStartedAt = null;
    mvtError = "";
    try {
      const requestedAt = performance.now();
      const result = publicReleaseId
        ? await publicMapFeedRepository.load("official", publicReleaseId, controller.signal, publicReleaseManifestIdentity ?? undefined)
        : mode === "candidate-preview"
          ? await candidateMapFeedRepository.load(controller.signal)
          : await mapFeedRepository.load(sourceId, controller.signal);
      if (controller.signal.aborted || map !== instance || generation !== feedGeneration || styleGeneration !== nativeStyleGeneration) return;
      // Combine the feed and the separately verified reference component before
      // asking the worker to build. An unavailable supplement cannot hold the map indefinitely.
      const feedMs = Math.round(performance.now() - requestedAt);
      const references = municipalityRequest;
      if (mode === 'public-release' && municipalityLoading && references) {
        await new Promise<void>(resolve => {
          const finish = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', finish); resolve(); };
          const timer = setTimeout(finish, municipalityStartupWaitMs);
          controller.signal.addEventListener('abort', finish, { once: true });
          void references.then(finish);
        });
        if (controller.signal.aborted || map !== instance || generation !== feedGeneration || styleGeneration !== nativeStyleGeneration) return;
      }
      onMapFeedMeta?.("meta" in result ? result.meta : null);
      onCandidatePreviewLabel?.("previewLabel" in result ? result.previewLabel ?? null : null);
      nativeSnapshotId = "snapshotId" in result ? result.snapshotId : result.meta.manifestSha256;
      const cacheDiagnostics = mapFeedCacheDiagnostics(result);
      nativeCacheStatus = cacheDiagnostics.cacheStatus;
      nativeDecodedBytes = cacheDiagnostics.decodedBytes;
      nativeCacheEntries = null;
      void (publicReleaseId ? publicMapCacheEntryCount() : mode === "candidate-preview" ? testReleaseMapCacheEntryCount() : realPreviewMapCacheEntryCount())
        .then(count => { if (!controller.signal.aborted && map === instance && generation === feedGeneration) nativeCacheEntries = count; })
        .catch(() => {});
      nativeFeedMs = feedMs;
      nativeUnitCount = result.collection.features.length;
      nativeRepresentedCount = result.collection.features.reduce((total, feature) => total + Number(feature.properties.weight), 0);
      nativeApproximateCount = result.collection.features.filter((feature) => feature.properties.precision === "approximate").length;
      nativeFullCollection = result.collection;
      nativeIndexStartedAt = performance.now();
      startupStage = "indexing";
      const visible = filteredNativeCollection(result.collection);
      restoreNativeProjection(instance, visible);
      appliedNativeFilterSignature = nativeFilterSignature(mapState.sourceId);
      appliedMatchingIds = mapMatchingIds;
      appliedMatchesStatus = mapMatchesStatus;
      appliedMunicipalityData = municipalityData;
      appliedNativeSourceId = mapState.sourceId;
      roundedClusterTilesAvailable = setClusterTileRounding(instance, clusterMaxZoom);
      if (useRoundedClusterTiles(clusterMaxZoom) && !roundedClusterTilesAvailable)
        clusterSettingsError = `This MapLibre build cannot apply half-zoom tile selection; effective cutoff is zoom ${nativeClusterMaxZoom(clusterMaxZoom) + 1}.`;
      updateVisualSettings();
      feedStatus = "ready";
    } catch (error) {
      if (controller.signal.aborted || generation !== feedGeneration) return;
      mapFeedFailure = classifyMapFailure(error, nativeIndexStartedAt !== null ? 'pins-failed' : 'map-data-failed');
      if (mode === "candidate-preview" && error instanceof RealPreviewMapFeedError) candidateValidationFailed = true;
      feedStatus = "error";
      onMapFeedMeta?.(null);
      mvtError = error instanceof Error ? error.message : "The map feed could not be loaded.";
    }
  }

  $effect(() => {
    // The viewport replaces mapState even when the pin filter is unchanged.
    // Reapplying the filters can revalidate the full native source on each move.
    publicPinCategoryKey;
    if (active && mode === "public-release" && map) {
      const instance = map;
      untrack(() => updatePublicPinCategoryFilter(instance));
    }
  });
  function publicCategoryFilterKeys(): string[] {
    const keys: Record<string, string> = {
      Poultry: "animal_keeping_and_production", Pig: "animal_keeping_and_production",
      Dairy: "animal_keeping_and_production", Aquaculture: "animal_keeping_and_production",
      Processing: "processing_and_preparation", Laboratory: "research_and_animal_use",
    };
    return [...new Set(mapState.filters.categories.map(value => keys[value] ?? value))];
  }
  function filteredNativeCollection(collection: JsonMapCollection, includeReferences = true): JsonMapCollection {
    const sourceIds = [...new Set([...(mapState.sourceId ? [mapState.sourceId] : []), ...mapState.filters.sources])];
    if (mode === 'public-release') {
      const withReferences = (filtered: JsonMapCollection) => mergeMunicipalityReferences(filtered,
        includeReferences && municipalityData && municipalityReleaseMatches(municipalityData, publicReleaseManifestIdentity) && !searchScope
          && mapMatchesStatus !== 'loading' && mapMatchesStatus !== 'error' ? municipalityData.municipalities : []);
      // The server mask already applies every public list predicate, including
      // filters on observations not represented by the compact feed metadata.
      if (mapMatchingIds !== null || mapMatchesStatus === 'loading' || mapMatchesStatus === 'error') {
        return withReferences(maskPublicMapMatches(collection, matchingIdSet, mapMatchesStatus));
      }
      const filtered = filterTestReleaseMapCollection(collection, { sourceIds, countryCodes: mapState.filters.countries, categoryKeys: publicCategoryFilterKeys() });
      const precise = mapState.filters.precisions.length
        ? { ...filtered, features: filtered.features.filter(feature => mapState.filters.precisions.includes(feature.properties.precision as any)) }
        : filtered;
      return withReferences(maskPublicMapMatches(precise, matchingIdSet, mapMatchesStatus));
    }
    if (mode !== 'candidate-preview') return sourceIds.length
      ? { ...collection, features: collection.features.filter(feature => feature.properties.source_id === sourceIds[0]) }
      : collection;
    return filterTestReleaseMapCollection(collection, { sourceIds, countryCodes: mapState.filters.countries, categoryKeys: mapState.filters.categories, activityKeys: mapState.filters.activities });
  }
  const areaSummaryFilterKey = $derived(JSON.stringify([
    mapState.query, mapState.sourceId, mapState.filters, searchScope,
  ]));
  const areaSummaryNeedsMatches = $derived(canSearchRecords(mapState.query) || searchScope !== null);
  const searchBoundary = $derived(mode === 'public-release' && searchScope?.kind === 'state'
    ? stateSearchBoundary(searchScope.code) : null);
  const boundaryBounds = $derived(searchBoundary && searchBoundaryBounds(searchBoundary));
  $effect(() => {
    if (mode === 'public-release' && active && nativeStyleReady && map) syncSearchBoundary(map, searchBoundary);
  });
  const areaSummary = $derived.by((): AreaSummary => {
    // Match results must describe this exact release, restrictions and query.
    // A newly changed scope cannot briefly display the previous area's figures.
    if (!active || mode !== 'public-release') return emptyAreaSummary('loading');
    if (feedStatus === 'error') return emptyAreaSummary('error');
    if (feedStatus !== 'ready' || !nativeFullCollection || !publicReleaseManifestIdentity
      || requestedPublicReleaseId !== publicReleaseId || requestedPublicReleaseIdentity !== publicReleaseIdentity)
      return emptyAreaSummary('loading');
    areaSummaryFilterKey;
    if (areaSummaryNeedsMatches) {
      if (mapMatchesStatus === 'error') return emptyAreaSummary('error');
      const identity = publicReleaseManifestIdentity;
      let expectedKey: string;
      try { expectedKey = JSON.stringify([identity.releaseId, identity.manifestSha256, identity.suppressionGeneration,
        untrack(() => ({ ...publicSearchFilters({ ...mapState, searchScope }), ...(searchMode ? { search_mode: searchMode } : {}) }))]); }
      catch { return emptyAreaSummary('error'); }
      if (mapMatchesStatus !== 'ready' || mapMatchesSearchKey !== expectedKey || mapMatchingIds === null)
        return emptyAreaSummary('loading');
    }
    const result = untrack(() => summarizeMappedArea(filteredNativeCollection(nativeFullCollection!, false)));
    if (areaSummaryNeedsMatches && result.total !== mapMatchingIds?.length) return emptyAreaSummary('error');
    return result;
  });
  function resultCameraPadding() {
    const frame = host.getBoundingClientRect();
    const workspace = host.closest('.workspace');
    const rail = workspace?.querySelector<HTMLElement>('.results');
    const toolbar = workspace?.querySelector<HTMLElement>('.map-toolbar');
    const padding = { top: 32, right: 32, bottom: 32, left: 32 };
    if (toolbar?.getClientRects().length) padding.top = Math.max(32, toolbar.getBoundingClientRect().bottom - frame.top + 24);
    if (rail?.getClientRects().length) {
      const rect = rail.getBoundingClientRect();
      if (matchMedia('(max-width:40rem)').matches) padding.top = Math.min(Math.max(padding.top, rect.bottom - frame.top + 24), Math.max(32, frame.height - 160));
      else padding.left = Math.max(32, rect.right - frame.left + 24);
    }
    // Keep a usable projection viewport even in unusually narrow/zoomed layouts.
    padding.left = Math.min(padding.left, Math.max(32, frame.width - 192));
    padding.bottom = Math.min(padding.bottom, Math.max(32, frame.height - padding.top - 160));
    return padding;
  }
  $effect(() => {
    const request = fitResultsRequest;
    const value = areaSummary;
    const bounds = boundaryBounds ?? (value.status === 'ready' ? value.bounds : null);
    if (!active || !map || request <= handledFitResultsRequest || !bounds) return;
    handledFitResultsRequest = request;
    pendingSelectionFocus = null; selectionFocus = null;
    // Fitting never changes membership. A single point keeps a useful limit.
    activeFlight = true;
    map.fitBounds([[bounds.west, bounds.south], [bounds.east, bounds.north]], {
      padding: resultCameraPadding(), maxZoom: 14, bearing: map.getBearing(),
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450,
    });
  });
  function nativeFilterSignature(sourceId: string | null): string {
    return JSON.stringify([sourceId, mapState.filters.countries, mapState.filters.sources, mapState.filters.categories, mapState.filters.activities, mapState.filters.precisions]);
  }
  function applyLocalSourceFilter(sourceId: string | null) {
    if (!active || !map || !nativeFullCollection || !map.getSource("locations")) return;
    if (mode === 'public-release' && (requestedPublicReleaseId !== publicReleaseId
      || requestedPublicReleaseIdentity !== publicReleaseIdentity)) return;
    const signature = nativeFilterSignature(sourceId);
    if (appliedNativeFilterSignature === signature && appliedMatchingIds === mapMatchingIds && appliedMatchesStatus === mapMatchesStatus
      && appliedMunicipalityData === municipalityData) return;
    const visible = filteredNativeCollection(nativeFullCollection);
    if (!sameVisibleMapFeatures(visibleNativeCollection, visible)) {
      statusTracker?.clear('pin-error');
      nativeIndexStartedAt = performance.now();
      restoreNativeProjection(map, visible);
    }
    appliedNativeSourceId = sourceId;
    appliedNativeFilterSignature = signature;
    appliedMatchingIds = mapMatchingIds;
    appliedMatchesStatus = mapMatchesStatus;
    appliedMunicipalityData = municipalityData;
  }
  $effect(() => {
    municipalityData;
    if (active && mode === 'public-release' && nativeStyleReady && feedStatus === 'ready')
      untrack(() => applyLocalSourceFilter(mapState.sourceId));
  });
  function ensureNativeFeedWhenStyleReady(): () => void {
    const instance = map;
    if (!instance) return () => {};
    if (!nativeStyleReady) return () => {};
    if (mode === "public-release") {
      if (!publicReleaseId) {
        if (requestedPublicReleaseId || nativeFullCollection) {
          feedGeneration++;
          feedAbort?.abort();
          feedAbort = undefined;
          requestedPublicReleaseId = null;
          requestedPublicReleaseIdentity = publicReleaseIdentity;
          requestedFeedSourceId = undefined;
          nativeFullCollection = undefined;
          invalidateOverlap(); visibleNativeCollection = undefined;
          appliedNativeSourceId = undefined;
          if (instance.getSource("locations")) { nativeMotionController?.invalidate(); nativeIndexUpdates++; setRealPreviewMapData(instance, { type: "FeatureCollection", features: [] }); }
          syncSelectedApproximateArea(instance);
          onMapFeedMeta?.(null);
          feedStatus = "error";
          startupStage = "ready";
          mvtError = "No current public map release is available.";
        }
      } else if (!active) return () => {};
      else if (canReusePublicMapFeed(publicReleaseId, publicReleaseIdentity, requestedPublicReleaseId, requestedPublicReleaseIdentity, !!nativeFullCollection)) {
        applyLocalSourceFilter(mapState.sourceId);
      } else {
        void loadNativeFeed();
      }
    } else if (!active) return () => {};
    else if (nativeFullCollection) applyLocalSourceFilter(mapState.sourceId);
    else void loadNativeFeed();
    return () => {};
  }
  async function clearProjectionCache() {
    nativeMotionController?.invalidate();
    await clearClusterIndexCache();
    const removed = publicReleaseId ? (await clearPublicMapCache(), 1) : mode === "candidate-preview" ? await clearTestReleaseMapCache() : await clearRealPreviewMapCache();
    feedGeneration++; feedAbort?.abort(); feedAbort = undefined;
    nativeFullCollection = undefined; invalidateOverlap(); visibleNativeCollection = undefined;
    requestedFeedSourceId = undefined; appliedNativeFilterSignature = undefined;
    appliedNativeSourceId = undefined; appliedNativeClustering = undefined;
    appliedMatchingIds = undefined; appliedMatchesStatus = undefined;
    nativeUnitCount = 0; nativeRepresentedCount = 0; filteredMappedCount = 0; nativeRenderedCount = null;
    syncedApproximateAreaSource = undefined; syncedApproximateAreaKey = undefined; syncedApproximateAreaCollection = undefined;
    if (map) removeLocationLayers(map);
    onMapFeedMeta?.(null);
    nativeCacheEntries = 0;
    cacheClearStatus = publicReleaseId ? "Cleared public map projection cache." : removed ? `Cleared ${removed} cached projection ${removed === 1 ? "entry" : "entries"}.` : "Projection cache was already empty.";
    candidateValidationFailed = false;
    if (active) void loadNativeFeed();
  }
  function addMvtLayers() {
    if (!map) return;
    addMvtLocationLayers(map, mapState.sourceId ?? undefined);
    appliedMvtTileSignature = `${mapState.sourceId ?? ""}:${clusterMaxZoom}`;
    updateVisualSettings();
    void updatePinMode();
  }

  function replaceMapProjection() {
    if (!map || !map.isStyleLoaded()) return;
    if (usingMvt) {
      const nextSignature = `${mapState.sourceId ?? ""}:${clusterMaxZoom}`;
      if (map.getSource("preview-mvt") && map.getLayer("mvt-clusters")) {
        // Viewport actions replace the immutable state object too. Preserve the
        // live MVT source/layers for those unrelated updates; a real source or
        // cutoff change updates the tile template in place instead.
        if (appliedMvtTileSignature !== nextSignature) {
          setMvtClusterCutoff(map, mapState.sourceId ?? undefined, clusterMaxZoom);
          appliedMvtTileSignature = nextSignature;
        }
        updateVisualSettings();
        return;
      }
      const now = performance.now();
      mvtError = "";
      mvtSourceReady = false;
      mvtSourceReadyMs = null;
      mvtCameraStartedAt = null;
      mvtInitialStartedAt = now;
      mvtResourceWindowStart = now;
    }
    mvtMotionController?.cancel();
    mvtMotionController?.clearLineage();
    nativeMotionController?.invalidate();
    // Source/style changes invalidate both cached tile symbols and lineage. Remove
    // the complete projection before adding the selected path back atomically.
    removeLocationLayers(map);
    if (usingMvt) addMvtLayers();
    else addLayers();
  }
  function prefersReducedMotion() {
    return (
      typeof matchMedia !== "undefined" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }
  function summarizeMvtResources(startTime: number, endTime: number) {
    // Browser resource entries include cached responses. They are cumulative
    // since this projection was attached, not a count of network fetches.
    const resources = performance
      .getEntriesByType("resource")
      .filter((entry): entry is PerformanceResourceTiming => {
        if (!(entry instanceof PerformanceResourceTiming)) return false;
        try {
          const url = new URL(entry.name);
          return (
            url.origin === window.location.origin &&
            url.pathname.includes("/dev/real-preview/map/tiles/") &&
            entry.startTime >= startTime &&
            entry.startTime <= endTime
          );
        } catch {
          return false;
        }
      });
    mvtLoadedTileResources = resources.length;

    const reportedSizes = resources
      .map((entry) => entry.transferSize)
      .filter((size) => size > 0);
    mvtTransferBytes = reportedSizes.length
      ? reportedSizes.reduce((sum, size) => sum + size, 0)
      : null;

    const measuredDurations = resources
      .map((entry) => entry.responseEnd - entry.startTime)
      .filter((duration) => Number.isFinite(duration) && duration >= 0);
    mvtRequestDurationMs = measuredDurations.length
      ? Math.round(measuredDurations.reduce((sum, duration) => sum + duration, 0))
      : null;
  }

  function sampleMvtRenderedFeatures(instance: MapLibreMap) {
    // One bounded query after source/camera settle (never per frame). Count only
    // primary geometry layers so reference label layers cannot double-count.
    const layers = [
      "mvt-clusters",
      "mvt-reference-center",
      "mvt-source-coordinates",
    ].filter((layer) => instance.getLayer(layer));
    mvtRenderedFeatureCount = layers.length
      ? instance.queryRenderedFeatures({ layers }).length
      : 0;
  }

  function markMvtSourceReady(instance: MapLibreMap) {
    mvtSourceReady = instance.isSourceLoaded("preview-mvt");
    if (mvtSourceReady) {
      startupStage = "ready";
      if (mvtSourceReadyMs === null)
        mvtSourceReadyMs = Math.round(performance.now() - mvtInitialStartedAt);
      syncMvtReferenceAreas(instance);
      updateMvtAccessibleFeatures(instance);
    }
  }

  function syncMvtReferenceAreas(instance: MapLibreMap) {
    const areaSource = instance.getSource("mvt-reference-areas") as GeoJSONSource | undefined;
    if (!areaSource || !instance.getSource("preview-mvt") || !instance.isSourceLoaded("preview-mvt")) return;
    areaSource.setData(createMvtReferenceAreas(
      instance.querySourceFeatures("preview-mvt", { sourceLayer: "uec_preview" }) as any[],
      referenceRadiusKm,
    ) as any);
  }

  function updateMvtAccessibleFeatures(instance: MapLibreMap) {
    const rendered = instance.queryRenderedFeatures({
      layers: ["mvt-clusters", "mvt-reference-center", "mvt-source-coordinates"],
    }) as any[];
    const unique = new Map<string, { key: string; label: string; kind: "coordinate" | "reference" }>();
    for (const feature of rendered) {
      const properties = feature.properties ?? {};
      const key = properties.feature_key;
      if (typeof key !== "string" || unique.has(key)) continue;
      const represented = Number(properties.count);
      if (properties.kind === "city_reference") {
        unique.set(key, { key, label: `Open approximate city location · ${Number.isFinite(represented) ? represented : 0} represented`, kind: "reference" });
      } else if (properties.kind === "coarse_reference") {
        unique.set(key, { key, label: `Open approximate area reference · ${Number.isFinite(represented) ? represented : 0} represented`, kind: "reference" });
      } else if (properties.kind === "source_coordinate") {
        const record = records.find((candidate) => candidate.id === key);
        const source = record?.sourceId ? ` for ${record.sourceId}` : "";
        const qualifier = properties.precision === "source_provided_unverified"
          ? "source-provided location · precision unverified"
          : properties.precision === "source_numeric_pending_review"
            ? "source coordinate · pending review"
            : "approximate source location";
        unique.set(key, { key, label: `Open ${qualifier}${source}`, kind: "coordinate" });
      }
      if (unique.size >= 80) break;
    }
    mvtAccessibleFeatures = [...unique.values()];
  }

  function updateMvtDiagnostics(instance: MapLibreMap) {
    if (!usingMvt || !instance.isStyleLoaded()) return;
    const now = performance.now();
    markMvtSourceReady(instance);
    if (!mvtSourceReady) return;
    mvtCameraSettleMs =
      mvtCameraStartedAt === null
        ? mvtCameraSettleMs
        : Math.round(now - mvtCameraStartedAt);
    mvtCameraStartedAt = null;
    // The rendered-feature query walks the full viewport. Keep it out of the
    // normal pan/zoom path until a developer actually opens diagnostics.
    if (diagnosticsOpen) {
      summarizeMvtResources(mvtResourceWindowStart, now);
      sampleMvtRenderedFeatures(instance);
    }
  }

  onMount(() => {
    mvtMotionController = new MvtMotionController({
      getMap: () => map,
      reducedMotion: prefersReducedMotion,
    });
    jsonMotionController = new JsonClusterMotionController({
      getMap: () => map,
      reducedMotion: prefersReducedMotion,
    });
    nativeMotionController = new NativeClusterMotionController({
      getMap: () => map, reducedMotion: prefersReducedMotion,
      enabled: () => active && isNativeMap() && !activeFlight && useV1Pins,
      duration: () => clusterMotionDuration, limit: () => clusterMotionLimit,
      idleDelay: () => clusterMotionIdleDelay, cooldown: () => clusterMotionCooldown, onState: value => { clusterMotionState = value; },
    });
    if (host.parentElement) {
      // Each projection owns exactly one overlay canvas. The fixture fallback
      // must not mount the real-preview MVT transition system, or vice versa.
      if (usingMvt) mvtMotionController.attach(host.parentElement);
      else if (mode === "synthetic") jsonMotionController.attach(host.parentElement);
      else if (isNativeMap()) nativeMotionController.attach(host.parentElement);
    }
    return () => {
      mvtMotionController?.dispose();
      jsonMotionController?.dispose();
      nativeMotionController?.dispose(); nativeMotionController = undefined;
      mvtMotionController = undefined;
      jsonMotionController = undefined;
    };
  });

  onMount(() => {
    let instance: MapLibreMap | undefined;
    const onZoomStart = (event: any) => {
      zoomStartedAt = performance.now();
      if (usingMvt) {
        if (instance && event?.originalEvent)
          mvtMotionController?.prepareJoin(instance.getZoom());
        return;
      }
      if (mode === "synthetic") jsonMotionController?.onZoomStart(event);
      else if (isNativeMap()) nativeMotionController?.onZoomStart();
    };
    queueMicrotask(() => {
      instance = map;
      instance?.on("zoomstart", onZoomStart);
    });
    return () => instance?.off("zoomstart", onZoomStart);
  });
  function bindInteractions() {
    if (!map) return;
    // Layer-delegated clicks are separate callbacks for the same pointer event.
    // Route that pointer to its top rendered mark before expanding a lower cluster.
    const nativeMarks = ["clusters", "source-coordinate-points", "v1-source-pins", "approx-reference-pins", "approx-reference-circles", "approx-reference-points", OVERLAP_BADGE_LAYER];
    const fixtureMarks = ["clusters", "exact-pins", "approximate-points", "source-coordinate-points"];
    const tileMarks = ["mvt-clusters", "mvt-source-coordinates", "mvt-v1-source-pins", "mvt-reference-center"];
    const markLayers = usingMvt ? tileMarks : isNativeMap() ? nativeMarks : fixtureMarks;
    const clickedLayers = new WeakMap<Event, string | null>();
    function topMark(event: any): string | null {
      const instance = map;
      if (!instance || !event.point) return null;
      const original = event.originalEvent as Event | undefined;
      let top = original ? clickedLayers.get(original) : undefined;
      if (top === undefined) {
        const layers = markLayers.filter(id => instance.getLayer(id));
        top = instance.queryRenderedFeatures(event.point, { layers }).find(feature => feature.source !== 'locations' || feature.id === undefined
          || !instance.getFeatureState({ source: 'locations', id: feature.id })[CLUSTER_MOTION_HIDDEN_STATE])?.layer.id ?? null;
        if (original) clickedLayers.set(original, top);
      }
      return top;
    }
    function isTopMark(event: any, layer: string): boolean {
      return !event.point || topMark(event) === layer;
    }
    const focusRecord = (id: string, center: [number, number]) => {
      if (!map || !center.every(Number.isFinite)) return;
      selectionFocus = { id, center };
      pendingSelectionFocus = center;
      map.easeTo({ center, duration: 380, essential: false });
    };
    const inspectReference = (key: unknown, count: unknown, sourceId?: unknown) => {
      if (typeof key !== "string" || !/^[a-f0-9]{32}$/i.test(key)) return false;
      selectedReferenceKey = key;
      updateVisualSettings();
      const parsedCount = Number(count);
      pendingReference = { key, count: Number.isFinite(parsedCount) ? parsedCount : 0, observedLoading: false };
      onreference?.(key, typeof sourceId === "string" ? sourceId : undefined);
      return true;
    };
    if (usingMvt) {
      const inspectMvtReference = (key: string, count: number) => inspectReference(key, count);
      const selectMvtRecord = (feature: any) => {
        const key = feature?.properties?.feature_key;
        if (typeof key === "string" && /^[a-f0-9]{32}$/i.test(key)) {
          inspectMvtReference(key, Number(feature?.properties?.count ?? feature?.properties?.weight));
          return;
        }
        if (typeof key !== "string" || !/^[0-9a-f-]{36}$/i.test(key)) return;
        selectedReferenceKey = null;
        updateVisualSettings();
        const coordinates = feature?.geometry?.coordinates;
        if (map && Array.isArray(coordinates) && coordinates.length >= 2) {
          const center: [number, number] = [Number(coordinates[0]), Number(coordinates[1])];
          focusRecord(key, center);
        }
        onselect(key);
      };
      map.on("click", "mvt-clusters", (event: any) => {
        if (activeFlight || !isTopMark(event, 'mvt-clusters')) return;
        const feature = event.features?.[0],
          nextZoom = Number(feature?.properties?.next_zoom),
          parentKey = feature?.properties?.feature_key,
          count = Number(feature?.properties?.count),
          rawCoordinates = feature?.geometry?.coordinates;
        if (
          !feature ||
          !Number.isFinite(nextZoom) ||
          typeof parentKey !== "string" ||
          !Array.isArray(rawCoordinates)
        )
          return;
        const coordinates: [number, number] = [
          Number(rawCoordinates[0]),
          Number(rawCoordinates[1]),
        ];
        if (!coordinates.every(Number.isFinite)) return;
        const targetZoom = Math.max(map!.getZoom() + 1, Math.min(14, nextZoom));
        mvtMotionController?.queueExpansion({
          parentKey,
          longitude: coordinates[0],
          latitude: coordinates[1],
          count: Number.isFinite(count) ? count : 1,
          targetZoom,
        });
        map?.easeTo({
          center: coordinates,
          zoom: targetZoom,
          duration: clusterZoomDuration,
          easing: (t) => 1 - Math.pow(1 - t, 3),
          essential: false,
        });
      });
      map.on("click", "mvt-source-coordinates", (event: any) => {
        if (activeFlight || !isTopMark(event, 'mvt-source-coordinates')) return;
        selectMvtRecord(event.features?.[0]);
      });
      map.on("click", "mvt-v1-source-pins", (event: any) => {
        if (activeFlight || !isTopMark(event, 'mvt-v1-source-pins')) return;
        selectMvtRecord(event.features?.[0]);
      });
      map.on("click", "mvt-approx-reference-area", (event: any) => {
        if (activeFlight || topMark(event)) return;
        const key = event.features?.[0]?.properties?.feature_key;
        if (typeof key !== "string" || !/^[a-f0-9]{32}$/i.test(key)) return;
        inspectMvtReference(key, 0);
      });
      map.on("click", "mvt-reference-center", (event: any) => {
        if (activeFlight || !isTopMark(event, 'mvt-reference-center')) return;
        const feature = event.features?.[0],
          key = feature?.properties?.feature_key,
          count = Number(feature?.properties?.count);
        if (typeof key === "string" && /^[a-f0-9]{32}$/i.test(key)) {
          inspectMvtReference(key, count);
        }
      });
      for (const layer of [
        "mvt-clusters",
        "mvt-source-coordinates",
        "mvt-v1-source-pins",
        "mvt-reference-center",
        "mvt-approx-reference-area",
      ]) {
        map.on("mouseenter", layer, () => {
          if (map) map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layer, () => {
          if (map) map.getCanvas().style.cursor = "";
        });
      }
      return;
    }
    map.on('click', OVERLAP_BADGE_LAYER, (event: any) => {
      if (!isTopMark(event, OVERLAP_BADGE_LAYER)) return;
      const key = event.features?.[0]?.properties?.key;
      if (typeof key === 'string' && openOverlapBadge(key) && event.originalEvent) overlapHandledEvents.add(event.originalEvent);
    });
    map.on("click", "clusters", async (event: any) => {
      if (activeFlight || !isTopMark(event, 'clusters')) return;
      const feature = event.features?.[0],
        clusterId = feature?.properties?.cluster_id;
      if (typeof clusterId !== "number") return;
      const sharedKey = feature.properties.sharedPointKey;
      if (mode === 'public-release' && typeof sharedKey === 'string' && sharedKey) {
        if (openOverlapBadge(sharedKey) && event.originalEvent) overlapHandledEvents.add(event.originalEvent);
        return;
      }
      if (mode === "synthetic") jsonMotionController?.playExpansion(feature, clusterId);
      const expansionMap = map;
      const expansionIndex = nativeIndexUpdates;
      const expansionCollection = visibleNativeCollection;
      const expansionSource = map?.getSource('locations') as GeoJSONSource | undefined;
      const expansionCamera = map && [map.getCenter().lng, map.getCenter().lat, map.getZoom()];
      expansionSource
        ?.getClusterExpansionZoom(clusterId)
        .then((zoom) => {
          if (!map || map !== expansionMap) return;
          // Closing an unrelated popup is not an index change. Preserve a
          // pending geographic expansion through that click's cleanup.
          if (mode === 'public-release' && (expansionIndex !== nativeIndexUpdates
            || expansionCollection !== visibleNativeCollection || expansionSource !== map.getSource('locations')
            || !expansionCamera || expansionCamera[0] !== map.getCenter().lng
            || expansionCamera[1] !== map.getCenter().lat || expansionCamera[2] !== map.getZoom())) return;
          if (mode === "synthetic") jsonMotionController?.armExpansion(map);
          map.easeTo({
            center: feature.geometry.coordinates,
            zoom,
            duration: clusterZoomDuration,
            easing: (t) => 1 - Math.pow(1 - t, 3),
            essential: false,
          });
        }).catch(() => { /* A changed source can retire this cluster before its camera action. */ });
    });
    for (const layer of isNativeMap()
      ? ["source-coordinate-points", "v1-source-pins"]
      : ["exact-pins", "approximate-points", "source-coordinate-points"])
      map.on("click", layer, (event: any) => {
        if (activeFlight || !isTopMark(event, layer)) return;
        if (interceptPublicOverlap(event)) return;
        const properties = event.features?.[0]?.properties;
        const id = isRealPreview() ? properties?.key : properties?.id;
        if (typeof id === "string") {
          // Provider-address points represent a reference group even when the
          // source grouped just one candidate at that geometry. Their 32-hex
          // key belongs to the reference-members endpoint, not record detail.
          if (isRealPreview() && inspectReference(id, properties?.weight, properties?.source_id)) return;
          // A source coordinate is an ordinary record selection, never an
          // approximate reference. Clear any prior inspected reference area.
          if (selectedReferenceKey !== null) {
            selectedReferenceKey = null;
            updateVisualSettings();
          }
          const coordinates = event.features?.[0]?.geometry?.coordinates;
          if (map && Array.isArray(coordinates) && coordinates.length >= 2) {
            const center: [number, number] = [Number(coordinates[0]), Number(coordinates[1])];
            focusRecord(id, center);
          }
          onselect(id);
        }
      });
    const handleReferenceClick = (event: any, layer: "aggregate-outer" | "approx-reference-points" | "approx-reference-pins" | "approx-reference-circles") => {
      if (activeFlight) return;
      if (layer === 'aggregate-outer' ? topMark(event) : !isTopMark(event, layer)) return;
      // The visible point owns center clicks for approximate records; keep
      // the reference circle available for inspecting its selected area.
      if (layer === "aggregate-outer" && event.features?.[0]?.properties?.precision === "approximate" && map && event.point && event.features?.[0]?.geometry?.coordinates) {
        const center = map.project(event.features[0].geometry.coordinates);
        if (Math.hypot(event.point.x - center.x, event.point.y - center.y) <= 7) return;
      }
      if (isRealPreview()) {
        const properties = event.features?.[0]?.properties;
        // Approximate source-coordinate halos are visual context around an
        // individual pin, not aggregate-member references.
        if (layer === "aggregate-outer" && properties?.kind === "source-coordinate") return;
        const city = properties?.precision === "city" || properties?.precision === "city_reference_approximate";
        // The center icon overlays the geographic circle at every zoom. Let
        // its own handler own center clicks; the outer circle owns area clicks.
        if (city && layer === "aggregate-outer" && map && event.point && event.features?.[0]?.geometry?.coordinates) {
          const center = map.project(event.features[0].geometry.coordinates);
          if (Math.hypot(event.point.x - center.x, event.point.y - center.y) <= 20 * APPROX_MARKER_SCALE) return;
        }
        const key = properties?.key;
        inspectReference(key, properties?.weight, properties?.source_id);
        return;
      }
      if (mode === "public-release") {
        if (layer !== 'aggregate-outer' && interceptPublicOverlap(event)) return;
        const properties = event.features?.[0]?.properties;
        const id = properties?.key ?? properties?.id;
        if (typeof id === "string") {
          // Public reference features are still individual released records.
          // Select that record (and its honest reference area) instead of
          // sending its public UUID to the private aggregate-member API.
          selectedReferenceKey = id;
          updateVisualSettings();
          const coordinates = event.features?.[0]?.geometry?.coordinates;
          if (map && Array.isArray(coordinates) && coordinates.length >= 2) {
            const center: [number, number] = [Number(coordinates[0]), Number(coordinates[1])];
            focusRecord(id, center);
          }
          onselect(id);
        }
        return;
      }
      try {
        const ids = JSON.parse(
          event.features?.[0]?.properties?.memberIds ?? "[]",
        );
        if (Array.isArray(ids))
          onaggregate(ids.filter((id): id is string => typeof id === "string"));
      } catch {
        /* fixture metadata is validated before use */
      }
    };
    map.on("click", "aggregate-outer", (event: any) => handleReferenceClick(event, "aggregate-outer"));
    if (isNativeMap()) {
      map.on("click", "approx-reference-pins", (event: any) => handleReferenceClick(event, "approx-reference-pins"));
      map.on("click", "approx-reference-circles", (event: any) => handleReferenceClick(event, "approx-reference-circles"));
    }
    if (isNativeMap())
      map.on("click", "approx-reference-points", (event: any) => handleReferenceClick(event, "approx-reference-points"));
    for (const layer of isNativeMap()
      ? ["clusters", "source-coordinate-points", "v1-source-pins", "aggregate-outer", "approx-reference-pins", "approx-reference-circles", "approx-reference-points", OVERLAP_BADGE_LAYER]
      : ["clusters", "exact-pins", "approximate-points", "source-coordinate-points", "aggregate-outer"]) {
      map.on("mouseenter", layer, () => {
        if (map) map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        if (map) map.getCanvas().style.cursor = "";
      });
    }
  }
  function publishBounds() {
    if (!map) return;
    const bounds = map.getBounds();
    const westRaw = bounds.getWest(),
      eastRaw = bounds.getEast();
    if (eastRaw - westRaw >= 360) {
      onbounds?.({
        west: -180,
        south: Math.max(-90, bounds.getSouth()),
        east: 180,
        north: Math.min(90, bounds.getNorth()),
      });
      return;
    }
    const normalize = (longitude: number) =>
      ((((longitude + 180) % 360) + 360) % 360) - 180;
    onbounds?.({
      west: normalize(westRaw),
      south: Math.max(-90, bounds.getSouth()),
      east: normalize(eastRaw),
      north: Math.min(90, bounds.getNorth()),
    });
  }
  onMount(() => {
    appliedBasemap = targetBasemap;
    const unsubscribeTiles = subscribeTileCacheDiagnostics(value => { tileCacheDiagnostic = value; });
    const unsubscribeWorld = subscribeWorldBaselineDiagnostics(value => { worldCacheDiagnostic = value; });
    if (typeof BroadcastChannel !== 'undefined') {
      indexCacheChannel = new BroadcastChannel(INDEX_CACHE_CHANNEL);
      indexCacheChannel.onmessage = event => {
        const value = event.data as IndexCacheDiagnostic;
        if (value?.session !== indexCacheSession || !['lookup', 'building', 'stored', 'restored', 'unavailable'].includes(value.state)
          || !Number.isSafeInteger(value.builds) || !Number.isSafeInteger(value.restores)) return;
        if (value.slot === 'default' && ['stored', 'restored'].includes(value.state)
          && value.identity?.releaseId === publicReleaseManifestIdentity?.releaseId
          && value.identity?.manifestSha256 === publicReleaseManifestIdentity?.manifestSha256
          && value.identity?.suppressionGeneration === publicReleaseManifestIdentity?.suppressionGeneration)
          defaultIndexReadySignature = value.background ? warmingDefaultSignature : defaultIndexSignature();
        if (!value.background) indexCacheDiagnostic = value;
      };
    }
    mvtInitialStartedAt = performance.now();
    mvtResourceWindowStart = mvtInitialStartedAt;
    let instance: MapLibreMap;
    try {
      instance = new maplibregl.Map({
      container: host,
      style: style(),
      center: [mapState.viewport.centerLon, mapState.viewport.centerLat],
      zoom: mapState.viewport.zoom,
      pitch: terrainMode === 'disabled' ? 0 : mapState.viewport.pitch ?? 0,
      bearing: terrainMode === 'disabled' ? 0 : mapState.viewport.bearing ?? 0,
      attributionControl: false,
      fadeDuration: 0,
      // Retain one extra zoom level of native source tiles so recent pan/zoom
      // positions can reuse MapLibre's buffered tiles without app snapshots.
      maxTileCacheZoomLevels: 6,
      maxTileCacheSize: cacheTuning.ramTiles,
      } as any);
      instance.addControl(createCollapsedAttributionControl(maplibregl), 'bottom-right');
    } catch {
      // Renderer failure must not abort the parent release/search effects.
      // MapLibre rolls back its container when GPU initialization fails.
      rendererUnavailable = true;
      startupStage = 'ready';
      const cleanupFailedInitialization = () => {
        unsubscribeTiles(); unsubscribeWorld();
        indexCacheChannel?.close(); indexCacheChannel = undefined;
        mvtMotionController?.dispose(); mvtMotionController = undefined;
        jsonMotionController?.dispose(); jsonMotionController = undefined;
        nativeMotionController?.dispose(); nativeMotionController = undefined;
        host.replaceChildren();
      };
      cleanupFailedInitialization();
      onMapControlsReady?.(false);
      return cleanupFailedInitialization;
    }
    map = instance;
    setCameraLock(instance, terrainMode === 'disabled');
    instance.on("move", publishSelectionAnchors);
    instance.on("resize", publishSelectionAnchors);
    instance.on("idle", publishSelectionAnchors);
    instance.on("idle", findTipPin);
    instance.on("move", followTipPin);
    instance.on("resize", followTipPin);
    publishSelectionAnchors();
    instance.on('click', () => { if (!coarseOverlapOpen()) closeOverlapList(); });
    const dismissOverlap = (event: KeyboardEvent) => {
      if (!active || event.key !== 'Escape') return;
      const coarseRecordSelected = mapState.selectedId && municipalitiesByMember.has(mapState.selectedId);
      if (!overlapList && !coarseRecordSelected) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (overlapList && !coarseOverlapOpen()) dismissOverlapPanel();
    };
    window.addEventListener('keydown', dismissOverlap, true);
    let resizeFrame: number | undefined;
    let previousWidth = host.clientWidth;
    let previousHeight = host.clientHeight;
    const resizeObserver = new ResizeObserver(() => {
      if (resizeFrame !== undefined) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = undefined;
        const width = host.clientWidth, height = host.clientHeight;
        if (!active || !width || !height || (width === previousWidth && height === previousHeight)) return;
        previousWidth = width; previousHeight = height;
        refreshOverlapLayout();
        nativeMotionController?.onMoveStart();
        if (resumePending) { instance.resize(); return; }
        resizeWorkspaceMap(instance, selectionFocus?.id === mapState.selectedId ? selectionFocus.center : null, activeFlight);
        if (diagnosticsOpen) sampleDebugDimensions();
        publishBounds();
      });
    });
    resizeObserver.observe(host);
    updateCameraPitch(instance.getPitch());
    const previewWindow = window as Window & {
      __UEC_LOCAL_PREVIEW_MAP__?: MapLibreMap;
    };
    if (import.meta.env.DEV) previewWindow.__UEC_LOCAL_PREVIEW_MAP__ = instance;
    instance
      .getCanvas()
      .setAttribute(
        "aria-label",
        "Record map. Select a cluster, source coordinate, or approximate area reference.",
      );
    instance.on('styledataloading', () => {
      invalidateOverlap();
      nativeStyleReady = false;
      onMapControlsReady?.(false);
      nativeMotionController?.cancel(true);
    });
    for (const event of ['rotatestart', 'pitchstart'] as const) instance.on(event, () => nativeMotionController?.onMoveStart());
    instance.on("style.load", () => {
      applyTileFades(instance);
      nativeMotionController?.cancel(true);
      if (!instance.getSource(activeRaster)) activeRaster = 'base';
      updateMapTileMemoryCache(instance, cacheTuning.ramTiles);
      if (instance.getLayer(activeRaster)) instance.setPaintProperty(activeRaster, 'raster-fade-duration', cacheTuning.tileFadeMs);
      if (instance.getLayer('world-land')) instance.setPaintProperty('world-land', 'fill-opacity', cacheTuning.baselineOpacity);
      applyWorldBaselineOpacity(instance, cacheTuning.baselineOpacity);
      applyWorldBaselineBasemap(instance, appliedBasemap ?? targetBasemap);
      applyWorldBaselineOpacity(instance, cacheTuning.baselineOpacity);
      nativeStyleGeneration++;
      // These local sprites belong to the style, independently of whether
      // release verification has activated data loading yet.
      loadClusterImages();
      nativeStyleReady = true;
      onMapControlsReady?.(true);
      updateTerrainForCamera();
      void (async () => {
        try {
          if (usingMvt) {
            loadClusterImages();
            addMvtLayers();
          } else {
            await addLayers();
          }
          if (!interactionsBound && map === instance) {
            bindInteractions();
            interactionsBound = true;
          }
          publishBounds();
          instance.resize();
        } catch (error) {
          if (map === instance) {
            feedStatus = "error";
            startupStage = "ready";
            mvtError = error instanceof Error ? error.message : "The map could not be initialized.";
          }
        }
      })();
    });
    instance.on("error", (event: any) => {
      if (event?.sourceId === 'locations') statusTracker?.observe('pin-error', { kind: 'pins', context: rendererStatusContext,
        state: 'error', issue: 'pins-failed', retry: () => { requestedFeedSourceId = undefined; statusTracker?.clear('pin-error'); void loadNativeFeed(); } });
      if (usingMvt && event?.sourceId === "preview-mvt")
        mvtError =
          "Map tiles could not be refreshed. Try panning or selecting a different source.";
      if (event?.sourceId === TERRAIN_SOURCE_ID && terrainEnabled) {
        setTerrain(false);
        terrainError = "Terrain tiles are unavailable. The map is shown flat.";
        terrainRetryRequired = true;
        instance.easeTo({ pitch: 0, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300 });
      }
    });
    instance.on("movestart", (event: any) => {
      overlapKeyboardSignature = ''; overlapKeyboardMarkers = [];
      nativeMotionController?.onMoveStart();
      if (event?.originalEvent) { pendingSelectionFocus = null; selectionFocus = null; }
      if (event?.originalEvent && terrainPending) cancelTerrainView();
      if (usingMvt) mvtCameraStartedAt ??= performance.now();
      if (isNativeMap()) nativeCameraStartedAt ??= performance.now();
      if (mode === "synthetic") {
        jsonMotionController?.cancel();
      }
    });
    instance.on("sourcedata", (event: any) => {
      if (event?.sourceId === 'locations' || event?.sourceId === OVERLAP_BADGE_SOURCE) nativeMotionController?.onSourceReady();
      if (viewportBadgesPending && event?.sourceId === 'locations' && instance.isSourceLoaded('locations')) { viewportBadgesPending = false; refreshOverlapBadges(instance); }
      if (event?.sourceId === OVERLAP_BADGE_SOURCE || event?.sourceId === 'locations') overlapKeyboardNeedsRefresh = true;
      if (event?.sourceId === TERRAIN_SOURCE_ID) settlePendingSelectionFocus();
      if (isNativeMap() && event?.sourceId === "locations" &&
          nativeIndexStartedAt !== null && instance.isSourceLoaded("locations")) {
        nativeIndexMs = Math.round(performance.now() - nativeIndexStartedAt);
        nativeIndexStartedAt = null;
        statusTracker?.clear('pin-error');
        if (startupStage === "indexing") startupStage = "rendering";
      }
      if (usingMvt && event?.sourceId === "preview-mvt") {
        markMvtSourceReady(instance);
        mvtMotionController?.playExpansion();
        mvtMotionController?.playJoin();
      }
    });
    let lastStatusSample = -Infinity;
    let tileView = 0;
    const sampleMapStatus = () => {
      if (!active || mode !== 'public-release' || !statusTracker || performance.now() - lastStatusSample < 200) return;
      lastStatusSample = performance.now();
      const context = `${publicReleaseIdentity}:${activeRaster}:${tileView}`;
      const progress = getVisibleMapTileProgress(instance, [activeRaster]);
      const pending = Boolean(instance.getSource(activeRaster)) && !instance.isSourceLoaded(activeRaster);
      if (basemapSwitching && pendingBasemap) {
        const incoming = getVisibleMapTileProgress(instance, [activeRaster === 'base' ? 'alternate-base' : 'base']);
        reportBasemapTransition(instance, 'loading', incoming.total ? { ready: incoming.ready, total: incoming.total } : undefined);
      }
      statusTracker.observe('visible-tiles', { kind: 'tiles', context, zoom: Math.round(instance.getZoom() * 10) / 10, state: basemapSwitching ? 'idle' : pending ? 'loading' : progress.failed ? 'error' : 'ready',
        issue: progress.failed ? 'imagery-failed' : undefined, suppressSlow: instance.isMoving(),
        ...(progress.total ? { progress: { ready: progress.ready, total: progress.total } } : {}) });
      const terrainProgress = getVisibleMapTileProgress(instance, [TERRAIN_SOURCE_ID]);
      statusTracker.observe('terrain', { kind: 'terrain', context, zoom: Math.round(instance.getZoom() * 10) / 10, state: terrainPending || terrainEnabled && Boolean(instance.getSource(TERRAIN_SOURCE_ID)) && !instance.isSourceLoaded(TERRAIN_SOURCE_ID) ? 'loading' : 'ready', suppressSlow: instance.isMoving(),
        ...(terrainProgress.total ? { progress: { ready: terrainProgress.ready, total: terrainProgress.total } } : {}) });
    };
    const frameHealth = new MapFrameHealth();
    let frameRequest: number | undefined;
    const stopFrames = () => { if (frameRequest !== undefined) cancelAnimationFrame(frameRequest); frameRequest = undefined; statusTracker?.clear('render-frames'); };
    const sampleFrame = (at: number) => {
      if (!active || document.hidden || !instance.isMoving()) { stopFrames(); return; }
      statusTracker?.warning('render-frames', frameHealth.sample(at) ? 'slow-frames' : null);
      frameRequest = requestAnimationFrame(sampleFrame);
    };
    const startFrames = () => { stopFrames(); tileView++; lastStatusSample = -Infinity;
      if (mode === 'public-release' && active && !document.hidden) { frameHealth.reset(performance.now()); frameRequest = requestAnimationFrame(sampleFrame); } };
    const visibilityFrames = () => { if (document.hidden) stopFrames(); else if (instance.isMoving()) startFrames(); };
    instance.on('movestart', startFrames); instance.on('moveend', stopFrames);
    document.addEventListener('visibilitychange', visibilityFrames);
    instance.on("render", () => {
      sampleMapStatus();
      nativeMotionController?.onRender();
      if (overlapKeyboardNeedsRefresh && overlapBadgeIndex && !instance.isMoving()
        && instance.getLayer(OVERLAP_BADGE_LAYER) && instance.isSourceLoaded(OVERLAP_BADGE_SOURCE) && instance.isSourceLoaded('locations')) {
        overlapKeyboardNeedsRefresh = false;
        refreshOverlapKeyboardMarkers(instance, overlapBadgeIndex);
      }
      if (restoreOverlapId && !overlapList) restoreOverlapList();
      if (isNativeMap() && startupStage === "rendering" &&
          instance.isSourceLoaded("locations")) startupStage = "ready";
    });
    instance.on("idle", () => {
      lastStatusSample = -Infinity; sampleMapStatus();
      if (diagnosticsOpen) sampleDebugDimensions();
      settlePendingSelectionFocus();
      refreshOverlapBadges(instance);
      restoreOverlapList();
      if (isNativeMap()) {
        updateVisibleApproximateCount(instance);
        if (startupStage === "rendering" && instance.isSourceLoaded("locations")) startupStage = "ready";
        if (nativeCameraStartedAt !== null) {
          nativeCameraIdleMs = Math.round(performance.now() - nativeCameraStartedAt);
          nativeCameraStartedAt = null;
        }
        if (diagnosticsOpen && instance.getLayer("clusters"))
          nativeRenderedCount = instance.queryRenderedFeatures({ layers: ["clusters", "aggregate-outer", "approx-reference-pins", "approx-reference-circles", "approx-reference-points", "source-coordinate-points", "v1-source-pins"] }).length;
      }
      if (usingMvt) {
        updateMvtDiagnostics(instance);
        updateMvtAccessibleFeatures(instance);
        mvtMotionController?.playExpansion();
        mvtMotionController?.playJoin();
      }
    });
    instance.on("moveend", () => {
      overlapKeyboardNeedsRefresh = true;
      refreshOverlapLayout();
      if (settlingSelectionFocus) return;
      activeFlight = false;
      updateTerrainForCamera();
      settlePendingSelectionFocus();
      if (isNativeMap() && nativeCameraStartedAt !== null) {
        nativeCameraMoveendMs = Math.round(performance.now() - nativeCameraStartedAt);
        nativeBasemapPendingAtMoveend = !instance.isSourceLoaded(activeRaster);
        nativeOverlayPendingAtMoveend = !instance.isSourceLoaded("locations");
      }
      if (active && !syncing) {
        const center = instance.getCenter();
        onviewport({
          centerLat: Number(center.lat.toFixed(4)),
          centerLon: Number(center.lng.toFixed(4)),
          zoom: instance.getZoom(),
          pitch: Math.round(instance.getPitch()),
          bearing: Number((((instance.getBearing() + 180) % 360 + 360) % 360 - 180).toFixed(1)),
        });
        updateCameraPitch(instance.getPitch());
        zoomSettleMs =
          zoomStartedAt === null
            ? null
            : Math.round(performance.now() - zoomStartedAt);
        zoomStartedAt = null;
        // Wheel and pinch input can yield a run of moveend events. Settling prevents
        // repeated integer-tile snapshots and Supercluster rebuilds between gestures.
        if (boundsTimer) clearTimeout(boundsTimer);
        boundsTimer = setTimeout(() => publishBounds(), 150);
      }
    });
    instance.on("pitch", () => updateCameraPitch(instance.getPitch()));
    return () => {
      stopFrames(); document.removeEventListener('visibilitychange', visibilityFrames);
      for (const id of ['map-feed', 'pin-index', 'visible-tiles', 'basemap-transition', 'terrain', 'renderer-error', 'terrain-error', 'basemap-error', 'pin-error']) statusTracker?.clear(id);
      closeOverlapList();
      window.removeEventListener('keydown', dismissOverlap, true);
      unsubscribeTiles(); unsubscribeWorld(); cancelWorldBaselineWarmup(); indexCacheChannel?.close(); indexCacheChannel = undefined;
      setTileCachePersistenceAllowed(true);
      resizeObserver.disconnect();
      cancelTerrainView();
      if (resizeFrame !== undefined) cancelAnimationFrame(resizeFrame);
      basemapAbort?.abort();
      basemapRequest++;
      feedAbort?.abort();
      if (boundsTimer) clearTimeout(boundsTimer);
      if (clusterUpdateTimer) clearTimeout(clusterUpdateTimer);
      mvtMotionController?.cancel();
      jsonMotionController?.cancel();
      nativeMotionController?.cancel();
      if (previewWindow.__UEC_LOCAL_PREVIEW_MAP__ === instance)
        delete previewWindow.__UEC_LOCAL_PREVIEW_MAP__;
      instance.remove();
    };
  });
  $effect(() => {
    setTileCachePersistenceAllowed(!active || mode === 'public-release');
  });
  $effect(() => {
    const enabled = active && mode === 'public-release' && worldTuning.enabled;
    worldTuning.maxZoom; worldTuning.satelliteMaxZoom; worldTuning.maxMiB;
    const instance = map;
    if (!enabled || !instance || !nativeStyleReady || startupStage !== 'ready') return;
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let cancelled = false;
    let idleHandle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelScheduled = () => {
      if (idleHandle !== undefined) cancelIdleCallback(idleHandle);
      if (timer !== undefined) clearTimeout(timer);
      idleHandle = undefined; timer = undefined;
    };
    const pause = () => { cancelScheduled(); cancelWorldBaselineWarmup(); };
    const warm = () => {
      idleHandle = undefined; timer = undefined;
      if (!cancelled && active && !instance.isMoving() && !document.hidden) void warmWorldBaseline().catch(() => {});
    };
    const schedule = () => {
      cancelScheduled();
      if (cancelled || instance.isMoving() || document.hidden) return;
      if ('requestIdleCallback' in window) idleHandle = requestIdleCallback(warm, { timeout: 2000 });
      else timer = setTimeout(warm, 200);
    };
    // Camera input takes priority over whole-world downloads. Completed bundles
    // remain reusable when warming resumes after movement and browser idle.
    const visibility = () => { if (document.hidden) pause(); else schedule(); };
    instance.on('movestart', pause); instance.on('moveend', schedule);
    document.addEventListener('visibilitychange', visibility);
    schedule();
    return () => {
      cancelled = true; instance.off('movestart', pause); instance.off('moveend', schedule);
      document.removeEventListener('visibilitychange', visibility);
      pause();
    };
  });
  $effect(() => {
    const enabled = active;
    nativeStyleReady;
    if (!map) return;
    const instance = map;
    if (!enabled) {
      lifecyclePaused = true; resumePending = true;
      cancelTerrainView();
      pendingSelectionFocus = null;
      mvtMotionController?.cancel(); jsonMotionController?.cancel(); nativeMotionController?.cancel();
      instance.stop(); activeFlight = false;
      if (boundsTimer) clearTimeout(boundsTimer);
      if (feedStatus === 'loading') { feedGeneration++; feedAbort?.abort(); requestedFeedSourceId = undefined; }
      return;
    }
    if (!lifecyclePaused) return;
    lifecyclePaused = false;
    void tick().then(() => {
      if (!active || map !== instance) return;
      updateTerrainForCamera();
      instance.resize(); instance.triggerRepaint();
      requestAnimationFrame(() => {
        if (active && map === instance) {
          resumePending = false;
          if (restoreOverlapId) restoreOverlapList();
        }
      });
    });
  });
  $effect(() => {
    const basemap = targetBasemap;
    if (failedBasemap && failedBasemap !== basemap) failedBasemap = null;
    if (active && nativeStyleReady && map) {
      if (basemapSwitching && pendingBasemap !== basemap) basemapAbort?.abort();
      else if (!basemapSwitching && appliedBasemap !== basemap && failedBasemap !== basemap) void applyBasemapTiles(basemap);
    }
  });
  $effect(() => {
    records;
    if (active && mode === "synthetic" && map?.isStyleLoaded() && !usingMvt) setData();
  });
  $effect(() => {
    const source = mapState.sourceId;
    mapState.filters;
    mapMatchingIds;
    mapMatchesStatus;
    const releaseId = publicReleaseId;
    const releaseIdentity = publicReleaseIdentity;
    active;
    nativeStyleReady;
    if (usingMvt && map?.isStyleLoaded()) {
      source;
      replaceMapProjection();
    } else if (isNativeMap() && map) {
      source; releaseId; releaseIdentity;
      // Status and timing updates are outcomes, not new feed requests. In
      // particular, a failed request must remain retryable without a retry loop.
      return untrack(ensureNativeFeedWhenStyleReady);
    }
  });
  $effect(() => {
    const viewport = mapState.viewport;
    if (!active || !nativeStyleReady || !map) return;
    // A search selection deliberately animates away from the previous URL
    // viewport. Do not snap it back while that flight is in progress.
    if (activeFlight) return;
    if (terrainMode === 'disabled' && (viewport.pitch || viewport.bearing)) {
      onviewport({ ...viewport, pitch: 0, bearing: 0 });
      return;
    }
    const center = map.getCenter();
    if (
      Math.abs(center.lat - viewport.centerLat) < 0.001 &&
      Math.abs(center.lng - viewport.centerLon) < 0.001 &&
      map.getZoom() === viewport.zoom &&
      Math.abs(map.getPitch() - (viewport.pitch ?? 0)) < 0.1 &&
      Math.abs(map.getBearing() - (viewport.bearing ?? 0)) < 0.1
    )
      return;
    syncing = true;
    pendingSelectionFocus = null;
    selectionFocus = null;
    map.jumpTo({
      center: [viewport.centerLon, viewport.centerLat],
      zoom: viewport.zoom,
      pitch: viewport.pitch ?? 0,
      bearing: viewport.bearing ?? 0,
    });
    syncing = false;
  });
  $effect(() => {
    const target = jumpTarget;
    if (!active || !map || !target || target.id === handledJumpId) return;
    handledJumpId = target.id;
    selectionFocus = mapState.selectedId ? { id: mapState.selectedId, center: [target.longitude, target.latitude] } : null;
    pendingSelectionFocus = target.offset ? null : [target.longitude, target.latitude];
    activeFlight = true;
    const camera = { center: [target.longitude, target.latitude] as [number, number], ...(target.zoom === undefined ? {} : { zoom: target.zoom }) };
    if (target.offset) map.easeTo({ ...camera, offset: target.offset, duration: 0 });
    else map.jumpTo(camera);
  });
  $effect(() => {
    const loading = referenceLoading,
      pending = pendingReference;
    if (!pending) return;
    if (loading && !pending.observedLoading) {
      pendingReference = { ...pending, observedLoading: true };
      return;
    }
    if (!loading && pending.observedLoading) pendingReference = undefined;
  });
  $effect(() => {
    if (diagnosticsOpen) sampleDebugDimensions();
    if (diagnosticsOpen && usingMvt && map) updateMvtDiagnostics(map);
    if (diagnosticsOpen && isNativeMap() && map?.getLayer("clusters"))
      nativeRenderedCount = map.queryRenderedFeatures({ layers: ["clusters", "aggregate-outer", "approx-reference-pins", "approx-reference-circles", "approx-reference-points", "source-coordinate-points", "v1-source-pins"] }).length;
  });
</script>

{#snippet debugPanel(close: () => void)}
  <MapDebugPanel
      session={debugSession} renderer={debugRenderer}
      errors={[mapError && 'Map request failed', mapMatchesError && 'Matching pins request failed', basemapError && 'Basemap request failed', terrainError && 'Terrain unavailable', clusterSettingsError, pinModeError, mvtError && 'Tile request failed'].filter(Boolean)}
      clusterMode={debugClusterMode} {clusterStartCount} {clusterViewportCount} {clusterRadius} {clusterMaxZoom} clusterDuration={clusterZoomDuration} {clusterMotionDuration} {clusterMotionLimit} {clusterMotionIdleDelay} {clusterMotionCooldown} rebuildDelay={clusterRebuildDebounce}
      {pinScale} usePins={useV1Pins} {coordinateRadius} privateReferences={isRealPreview() && !usingMvt}
      referenceRadius={referenceRadiusKm} {referenceOpacity} referenceLabels={showReferenceLabels}
      layout={layoutTuning} publicMap={mode === "public-release"} snapshot={diagnosticSnapshot} onclose={close}
      {cacheTuning} tileFadeUnavailable={terrainEnabled} oncache={updateCacheTuning} onresetcaches={resetCacheTuning} onclearindex={clearBuiltIndex} oncleartiles={clearViewedTiles}
      {worldTuning} onworld={updateWorldTuning} onclearworld={clearWorldCache}
      oncluster={(key, value) => { if (key === 'mode') clusterEnabledOverride = value === 'auto' ? null : value === 'on'; else if (key === 'radius') clusterRadius = Number(value); else if (key === 'start') clusterStartCount = Number(value); else if (key === 'viewport') { clusterViewportCount = Number(value); viewportClustering?.refresh(true); return; } else clusterMaxZoom = Number(value); scheduleClusterSettings(); }}
      onvisual={(key, value) => { if (key === 'pinScale') pinScale = Number(value); else if (key === 'coordinateRadius') coordinateRadius = Number(value); else if (key === 'referenceRadius') referenceRadiusKm = Number(value); else if (key === 'referenceOpacity') referenceOpacity = Number(value); else showReferenceLabels = Boolean(value); updateVisualSettings(); }}
      oninteraction={(key, value) => { nativeMotionController?.cancel(); if (key === 'duration') clusterZoomDuration = value; else if (key === 'motionDuration') clusterMotionDuration = value; else if (key === 'motionLimit') clusterMotionLimit = value; else if (key === 'motionIdleDelay') clusterMotionIdleDelay = value; else if (key === 'motionCooldown') clusterMotionCooldown = value; else clusterRebuildDebounce = value; }}
      onlayout={value => onLayoutTuningChange?.(value)} onreset={resetTemporarySettings} onclearcache={clearProjectionCache}
    />
{/snippet}

{#if mode !== "synthetic" && feedStatus === "error"}<small class="map-status mvt-status" role="alert"
    >{mvtError}</small
  >{/if}
<section
  class="map-surface"
  aria-label={tr('Map showing records', $language)}
>
  <div class="map-host" bind:this={host}></div>
  {#if active && municipalityError}<small class="municipality-status" role="status">{tr(municipalityError, $language)} <button type="button" onclick={() => municipalityRetry++}>{tr('Retry', $language)}</button></small>{/if}
  {#each overlapKeyboardMarkers as marker (marker.id)}
    <button class="overlap-keyboard-marker" type="button" data-overlap-key={marker.id}
      style:left={`${marker.point.x}px`} style:top={`${marker.point.y - 22}px`}
      aria-label={`${marker.count.toLocaleString($language)} ${tr('Records at this map point', $language)}`}
      aria-expanded={!!overlapList?.anchor && overlapList.triggerId === marker.id} aria-controls={overlapList?.anchor ? 'public-overlap-panel' : undefined}
      tabindex={overlapList?.anchor ? -1 : 0} onclick={() => openOverlapBadge(marker.id)}></button>
  {/each}
  {#if overlapList && overlapRecordHref}
    {#key overlapList.triggerId}
      <PublicOverlapList members={overlapList.members} anchor={overlapList.anchor} bounds={overlapList.bounds}
        {...(overlapMunicipality ? { title: `${tr(overlapList.members.length === 1 ? 'Record in' : 'Records in', $language)} ${overlapMunicipality.name} ${overlapMunicipality.uf}` } : {})}
        resolveLabel={resolvePinSummary} hrefFor={(id) => overlapRecordHref(id, overlapList!.triggerId)} onclose={dismissOverlapPanel} />
    {/key}
  {/if}
  {#if rendererUnavailable}<p class="map-status" role="alert">{tr('Map unavailable in this browser.', $language)}</p>{/if}
  {#if terrainError}<small class="map-status terrain-status" role="alert">{tr(terrainError, $language)}</small>{/if}
  {#if terrainPending}<small class="map-status terrain-status" role="status">{tr('Loading terrain…', $language)}</small>{/if}
  {#if mode !== 'public-release' && basemapSwitching && pendingBasemap}<small
      class="map-status"
      role="status"
      aria-live="polite"
      >Loading {basemapLabel(pendingBasemap)} imagery…</small
    >{:else if mode !== 'public-release' && basemapError}<small class="map-status" role="alert">{basemapError}</small
    >{:else if pendingReference}<small
      class="map-status reference-status"
      role="status"
      >Loading {pendingReference.count || "represented"} reference records…</small
    >{:else if mode !== 'public-release' && isNativeMap() && startupStage !== "ready" && feedStatus !== "error"}<div
      class="map-status startup-status"
      role="status" aria-live="polite">
        <span>{startupStage === "initializing" ? "Preparing map · step 1 of 4" : startupStage === "fetching" ? "Fetching map projection · step 2 of 4" : startupStage === "indexing" ? "Preparing map marks · step 3 of 4" : "Drawing map marks · step 4 of 4"}</span>
        <div class="startup-track" role="progressbar" aria-label="Map preparation in progress"><i class:fetching={startupStage === "fetching"} class:indexing={startupStage === "indexing"} class:rendering={startupStage === "rendering"}></i></div>
      </div
    >{:else if mode === "real-preview" && mapTruncated && !usingMvt}<small
      class="map-status"
      role="status"
      >Map page limit reached; zoom in to load a smaller area.</small
    >{/if}{#if false && mode === "real-preview" && !usingMvt && hasMapFeatures}<button
      class="feature-list-toggle"
      type="button"
      aria-expanded={featureListOpen}
      aria-controls="map-feature-list"
      onclick={() => (featureListOpen = !featureListOpen)}
      >Map features <span
        >{featureListOpen ? accessibleFeatures.length : ""}</span
      ></button
    >{#if featureListOpen}<nav
        id="map-feature-list"
        class="accessible-map-features"
        aria-label="Visible map features"
      >
        <header>
          <strong>Visible map features</strong><button
            type="button"
            aria-label="Close map features"
            onclick={() => (featureListOpen = false)}>×</button
          >
        </header>
        <small>City references are approximate, not facility points.</small
        >{#each accessibleFeatures as feature}<button
            type="button"
            onclick={() =>
              feature.kind === "aggregate"
                ? onaggregate(feature.members.map((member) => member.id))
                : onselect(feature.record.id)}>{feature.label}</button
          >{/each}{#if accessibleAggregates.length + approximateSourceFeatures.length > accessibleFeatures.length}<small
            >Showing the first {accessibleFeatures.length} visible features. Zoom
            in to narrow the list.</small
          >{/if}
      </nav>{/if}{/if}
  {#if false && mode === "real-preview" && usingMvt && mvtAccessibleFeatures.length > 0}<button
      class="feature-list-toggle"
      type="button"
      aria-expanded={featureListOpen}
      aria-controls="map-feature-list"
      onclick={() => (featureListOpen = !featureListOpen)}
      >Map features <span>{featureListOpen ? mvtAccessibleFeatures.length : ""}</span></button
    >{#if featureListOpen}<nav
        id="map-feature-list"
        class="accessible-map-features"
        aria-label="Visible map features"
      >
        <header>
          <strong>Visible map features</strong><button
            type="button"
            aria-label="Close map features"
            onclick={() => (featureListOpen = false)}>×</button
          >
        </header>
        <small>Approximate city and area references are not facility points.</small>
        {#each mvtAccessibleFeatures as feature}<button
            type="button"
            onclick={() => feature.kind === "reference" ? onreference?.(feature.key) : onselect(feature.key)}>{feature.label}</button
          >{/each}
      </nav>{/if}{/if}
</section>

<style>
  .municipality-status { position: absolute; bottom: 2.5rem; left: .75rem; color: var(--ui-ink); background: var(--ui-raised); padding: .3rem .5rem; }
  .municipality-status button { min-width: 44px; min-height: 44px; color: inherit; background: transparent; border: 0; text-decoration: underline; cursor: pointer; }
  .map-surface {
    position: relative;
    overflow: hidden;
  }
  .map-host {
    position: absolute;
    inset: 0;
  }
  .overlap-keyboard-marker { position:absolute;z-index:4;width:44px;height:44px;transform:translate(-50%,-50%);padding:0;border:0;border-radius:50%;background:transparent;pointer-events:none; }
  .overlap-keyboard-marker:focus-visible { outline:3px solid #324679;outline-offset:2px;box-shadow:0 0 0 2px #fff8e9; }
  .terrain-status { top:6.8rem; left:.65rem; transform:none; }
  .feature-list-toggle {
    position: absolute;
    z-index: 4;
    right: 0.5rem;
    bottom: 10.5rem;
    min-height: 2rem;
    padding: 0.3rem 0.5rem;
    border: 1px solid #69716a;
    color: #f1efe8;
    background: #171a18e8;
    font: 0.65rem var(--ui-font);
    cursor: pointer;
  }
  .feature-list-toggle span {
    margin-left: 0.3rem;
    color: #c6cbc4;
  }
  .accessible-map-features {
    position: absolute;
    z-index: 6;
    right: 0.5rem;
    bottom: 10.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    width: min(22rem, calc(100vw - 1rem));
    max-height: min(48vh, 25rem);
    overflow: auto;
    padding: 0.6rem;
    border: 1px solid #69716a;
    background: #171a18f2;
    color: #f1efe8;
    font: 0.65rem var(--ui-font);
  }
  .accessible-map-features header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .accessible-map-features header button {
    width: 1.6rem;
    text-align: center;
  }
  .accessible-map-features small {
    color: #c6cbc4;
  }
  .accessible-map-features button {
    padding: 0.35rem 0.45rem;
    border: 1px solid #48504b;
    color: inherit;
    background: #202421;
    text-align: left;
    cursor: pointer;
  }
  .map-status {
    position: absolute;
    z-index: 3;
    top: 1rem;
    left: 50%;
    max-width: min(28rem, 80vw);
    padding: 0.35rem 0.55rem;
    border: 1px solid #48504b;
    background: #171a18e8;
    color: #f1efe8;
    font: 0.65rem var(--ui-font);
    transform: translateX(-50%);
  }
  .startup-status { top: auto; bottom: 2.2rem; width: min(19rem, 72vw); display: grid; gap: 0.45rem; }
  .startup-track { height: 0.26rem; overflow: hidden; background: #48504b; }
  .startup-track i { position: relative; display: block; width: 22%; height: 100%; background: #a5b8a6; }
  .startup-track i.fetching { width: 47%; }
  .startup-track i.indexing { width: 72%; }
  .startup-track i.rendering { width: 94%; }
  .startup-track i::after { content: ""; position: absolute; inset: 0; background: #f1efe899; transform: translateX(-100%); animation: startup-sweep 1.15s ease-in-out infinite; }
  @keyframes startup-sweep { to { transform: translateX(100%); } }
  @media (prefers-reduced-motion: reduce) { .startup-track i::after { animation: none; } }
  .map-surface :global(.precision-legend) { bottom: 3.4rem; }
  .map-surface :global(.maplibregl-ctrl-attrib) {
    border: 1px solid #48504b;
    background: #171a18ed;
    color: #d9ded5;
    font: 0.59rem/1.3 var(--ui-font);
  }
  .map-surface :global(.maplibregl-ctrl-attrib a) { color: #c1d4cf; }
  .map-surface :global(.maplibregl-ctrl-attrib-button) { filter: invert(1); }
  @media (max-width: 40rem) {
    .map-surface :global(.precision-legend) { bottom: 9.4rem; width: auto; max-width: min(15rem, calc(100vw - 1.3rem)); }
    .map-surface :global(.precision-legend.expanded) { top: 3.5rem; bottom: auto; width: min(15rem, calc(100vw - 1.3rem)); }
    .map-surface :global(.maplibregl-ctrl-bottom-right) { right: 0.4rem; bottom: 0.4rem; left: auto; }
    .map-surface :global(.maplibregl-ctrl-attrib) { max-width: 100%; padding: 0.16rem 0.35rem; }
    .map-status {
      top: 3.2rem;
    }
    .startup-status { top: auto; bottom: 3.2rem; }
    .feature-list-toggle {
      bottom: 9rem;
    }
  }
</style>
