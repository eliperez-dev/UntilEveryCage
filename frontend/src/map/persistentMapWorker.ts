import { installNativeViewportIndex, queryNativeViewport, setNativeViewport, validViewportRequest, NATIVE_VIEWPORT_PORT, type ViewportRequest } from './nativeViewportIndex';
import NativeWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs';
import { decodePublicMapTransport } from './publicMapSourceTransport';
import { exportClusterIndex, restoreClusterIndex } from './clusterIndexCodec';
import { matchNativeClusterLineage, NATIVE_LINEAGE_PORT, validNativeLineageRequest, type NativeLineageRequest } from './nativeClusterLineage';
import { installNativeClusterMetadata } from './nativeClusterMetadata';
import { nativeCheckpointScene, NATIVE_CHECKPOINT_PORT, validCheckpointRequest, type CheckpointRequest } from './nativeClusterCheckpoint';
import { clusterIndexKey, INDEX_CACHE_CHANNEL, INDEX_CACHE_FIELD, publicIndexIdentity, readClusterIndex, writeClusterIndex, indexCacheFailureReason, type IndexCacheDiagnostic, type IndexCacheFailureReason, type IndexCacheTimings } from './clusterIndexCache';

type Index = unknown;
type Parameters = {
  source?: string; data?: { type: string; features?: unknown[]; [INDEX_CACHE_FIELD]?: unknown };
  geojsonVtOptions?: { cluster?: boolean }; clusterProperties?: unknown; updateCluster?: boolean; filter?: unknown;
};
type Source = {
  _geoJSONIndex: Index;
  tileState?: { clearLoaded(): void };
  getClusterChildren(parameters: { clusterId: number; uecMotionLineage?: NativeLineageRequest; uecMotionCheckpoint?: CheckpointRequest; uecViewport?: ViewportRequest }): unknown;
  _createGeoJSONIndex(data: unknown, parameters: Parameters): Index;
  loadAndProcessGeoJSON(parameters: Parameters, controller: AbortController): Promise<unknown>;
  removeSource(parameters: unknown): Promise<void>;
};
type WorkerPrototype = {
  self?: { addEventListener(type: 'message', listener: (event: MessageEvent) => void): void };
  workerSources?: Record<string, { geojson?: Record<string, Source> }>;
  _getWorkerSource(mapId: string, type: string, sourceId: string): Source;
};
const prototype = (NativeWorker as unknown as { prototype: WorkerPrototype }).prototype;
const originalGetSource = prototype._getWorkerSource;
const installed = new WeakSet<object>();
const lineagePorts = new WeakSet<object>();
const empty = { type: 'FeatureCollection', features: [] };
const counts = new Map<string, { builds: number; restores: number }>();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(INDEX_CACHE_CHANNEL);
const tuning = new Map<string, { enabled: boolean; maxMiB: number }>();
if (channel) channel.onmessage = event => {
  const value = event.data;
  if (value?.command === 'settings' && typeof value.session === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value.session)
    && typeof value.enabled === 'boolean' && Number.isFinite(value.maxMiB)) {
    tuning.set(value.session, { enabled: value.enabled, maxMiB: Math.max(8, Math.min(64, value.maxMiB)) });
  }
};

/**
 * Version-locked worker-only adapter. MapLibre does not expose an index import
 * API. Its native source/factory and reducer compilation remain unchanged;
 * the codec rehydrates a validated empty native shell on a cache hit.
 */
if (typeof originalGetSource === 'function') {
  prototype._getWorkerSource = function(mapId, type, sourceId) {
    const source = originalGetSource.call(this, mapId, type, sourceId);
    if (type !== 'geojson' || !['locations', 'locations-default-cache'].includes(sourceId) || installed.has(source)
      || typeof source.loadAndProcessGeoJSON !== 'function' || typeof source._createGeoJSONIndex !== 'function') return source;
    installed.add(source);
    if (this.self?.addEventListener && !lineagePorts.has(this)) {
      lineagePorts.add(this);
      this.self.addEventListener('message', event => {
        const value = event.data, port = event.ports[0];
        const viewport = value?.command === NATIVE_VIEWPORT_PORT;
        if (viewport && port) {
          try {
            const target = this.workerSources?.[String(value.mapId)]?.geojson?.locations;
            if (!target || !validViewportRequest(value.request)) { port.postMessage(null); return; }
            const result = value.request.action === 'query' ? queryNativeViewport(target._geoJSONIndex, value.request) : setNativeViewport(target._geoJSONIndex, value.request);
            if (value.request.action === 'display' && result === true) target.tileState?.clearLoaded();
            port.postMessage(result);
          } catch { port.postMessage(null); } finally { port.close(); }
          return;
        }
        const checkpoint = value?.command === NATIVE_CHECKPOINT_PORT;
        if ((!checkpoint && value?.command !== NATIVE_LINEAGE_PORT) || !port) return;
        try {
          const index = (typeof value.mapId === 'string' || typeof value.mapId === 'number')
            && (checkpoint ? validCheckpointRequest(value.request) : validNativeLineageRequest(value.request))
            ? this.workerSources?.[String(value.mapId)]?.geojson?.locations?._geoJSONIndex : undefined;
          port.postMessage(checkpoint ? index ? nativeCheckpointScene(index, value.request) : null
            : index ? matchNativeClusterLineage(index, value.request) : []);
        } catch { /* An expired animation request must not interrupt tile work. */ }
        finally { port.close(); }
      });
    }
    const originalChildren = source.getClusterChildren;
    source.getClusterChildren = function(parameters) {
      if (parameters.uecViewport) {
        const result = parameters.uecViewport.action === 'query' ? queryNativeViewport(this._geoJSONIndex, parameters.uecViewport) : setNativeViewport(this._geoJSONIndex, parameters.uecViewport);
        if (parameters.uecViewport.action === 'display' && result === true) this.tileState?.clearLoaded();
        return result;
      }
      if (parameters.uecMotionCheckpoint) return nativeCheckpointScene(this._geoJSONIndex, parameters.uecMotionCheckpoint);
      if (parameters.uecMotionLineage) return matchNativeClusterLineage(this._geoJSONIndex, parameters.uecMotionLineage);
      return originalChildren.call(this, parameters);
    };
    const originalLoad = source.loadAndProcessGeoJSON;
    const originalFactory = source._createGeoJSONIndex;
    const restorations = new WeakMap<Parameters, Index>();
    const indexInputs = new WeakMap<object, Parameters['data']>();
    source._createGeoJSONIndex = function(data, parameters) {
      const previous = this._geoJSONIndex;
      const predecessor = parameters.updateCluster && previous && typeof previous === 'object'
        && indexInputs.get(previous) === parameters.data ? previous : undefined;
      let index: Index;
      if (restorations.has(parameters)) {
        index = restorations.get(parameters)!;
        restorations.delete(parameters);
      } else index = originalFactory.call(this, data, parameters);
      if (index && typeof index === 'object') indexInputs.set(index, parameters.data);
      return installNativeClusterMetadata(installNativeViewportIndex(index, predecessor));
    };
    let publicData: Parameters['data'];
    let loadGeneration = 0;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const originalRemove = source.removeSource;
    source.removeSource = function(parameters) {
      loadGeneration++; clearTimeout(saveTimer); saveTimer = undefined;
      return originalRemove.call(this, parameters);
    };
    source.loadAndProcessGeoJSON = async function(parameters, controller) {
      const generation = ++loadGeneration;
      clearTimeout(saveTimer);
      saveTimer = undefined;
      const started = performance.now();
      const transport = decodePublicMapTransport(parameters.data);
      if (parameters.data) parameters.data = transport.data as NonNullable<Parameters['data']>;
      if (parameters.data) publicData = publicIndexIdentity(parameters.data[INDEX_CACHE_FIELD]) ? parameters.data : undefined;
      const input = parameters.updateCluster && !parameters.data && publicData ? { ...parameters, data: publicData } : parameters;
      parameters = input;
      const identity = publicIndexIdentity(parameters.data?.[INDEX_CACHE_FIELD]);
      // setClusterOptions can reuse the original data metadata. A changed
      // hierarchy must never replace its protected default snapshot.
      if (identity && (parameters.updateCluster || identity.defaultFeatureCount !== parameters.data?.features?.length)) delete identity.slot;
      const settings = identity ? tuning.get(identity.session) : undefined;
      if (!identity || settings?.enabled === false || (parameters.data?.[INDEX_CACHE_FIELD] as { enabled?: boolean })?.enabled === false
        || !parameters.geojsonVtOptions?.cluster || !parameters.data?.features?.length) return originalLoad.call(this, parameters, controller);
      if (settings) identity.maxMiB = settings.maxMiB;
      const counterKey = identity.session + (identity.background ? '/background' : '');
      const counter = counts.get(counterKey) ?? { builds: 0, restores: 0 };
      counts.set(counterKey, counter);
      const timings: IndexCacheTimings = { transportEncodeMs: transport.encodeMs, transportParseMs: transport.parseMs,
        hashMs: 0, databaseMs: 0, inflateMs: 0, parseMs: 0, validationMs: 0, reconstructionMs: 0, nativeLoadMs: 0, totalMs: 0 };
      const report = (state: IndexCacheDiagnostic['state'], reason?: IndexCacheFailureReason, storedBytes?: number) => {
        timings.totalMs = performance.now() - started;
        try { channel?.postMessage({ session: identity.session, state, ...counter, ...(reason ? { reason } : {}), ...(storedBytes !== undefined ? { storedBytes } : {}), timings,
          ...(identity.slot ? { slot: identity.slot } : {}), ...(identity.background ? { background: true } : {}),
          identity: { releaseId: identity.releaseId, manifestSha256: identity.manifestSha256, suppressionGeneration: identity.suppressionGeneration },
          startedAtEpochMs: performance.timeOrigin + started, reportedAtEpochMs: performance.timeOrigin + performance.now() } satisfies IndexCacheDiagnostic); } catch { /* Metrics never prevent rendering. */ }
      };
      report('lookup');
      let key: string | undefined;
      let epoch = 0;
      let restored: Index | null = null;
      let writable = false;
      let storedBytes: number | undefined;
      try {
        key = await clusterIndexKey(identity, parameters.data.features, [parameters.geojsonVtOptions, parameters.filter ?? null], parameters.clusterProperties, transport.featuresJson);
        timings.hashMs = performance.now() - started - transport.parseMs;
        const cached = await readClusterIndex(key, identity.maxMiB, parameters.data.features, identity);
        if (cached.timings) Object.assign(timings, cached.timings);
        epoch = cached.epoch; writable = true;
        storedBytes = cached.storedBytes;
        if (controller.signal.aborted) return;
        if (cached.snapshot) restored = restoreClusterIndex(cached.snapshot, () => originalFactory.call(this, empty, parameters), value => Object.assign(timings, value));
      } catch (error) { report('unavailable', indexCacheFailureReason(error)); }
      if (controller.signal.aborted) return;
      if (restored) {
        // Keep the factory stable across overlapping requests. Only this exact
        // parameter object may consume its restored native index.
        restorations.set(parameters, restored);
        try {
          const loading = performance.now();
          const result = await originalLoad.call(this, parameters, controller);
          timings.nativeLoadMs = performance.now() - loading;
          if (!controller.signal.aborted) { counter.restores++; report('restored', undefined, storedBytes); }
          return result;
        } finally { restorations.delete(parameters); }
      }
      counter.builds++; report('building');
      const loading = performance.now();
      const result = await originalLoad.call(this, parameters, controller);
      timings.nativeLoadMs = performance.now() - loading;
      if (controller.signal.aborted || generation !== loadGeneration) return result;
      if (!key || !writable) { report('unavailable', 'storage-unavailable'); return result; }
      const builtIndex = this._geoJSONIndex;
      const snapshotKey = key;
      const canStore = () => !controller.signal.aborted && generation === loadGeneration
        && tuning.get(identity.session)?.enabled !== false;
      // Let MapLibre request its first tiles before packing a disk snapshot.
      saveTimer = setTimeout(async () => {
        saveTimer = undefined;
        const latestSettings = tuning.get(identity.session);
        if (!canStore() || this._geoJSONIndex !== builtIndex) return;
        if (latestSettings) identity.maxMiB = latestSettings.maxMiB;
        try {
          // Fully validate persisted bytes on restore. The freshly built index
          // belongs to the pinned native engine.
          const snapshot = exportClusterIndex(builtIndex, false, false);
          if (!snapshot) { report('unavailable', 'invalid-snapshot'); return; }
          const stored = await writeClusterIndex(snapshotKey, snapshot, epoch, identity, canStore, bytes => { storedBytes = bytes; }, parameters.data?.features);
          if (canStore()) report(stored ? 'stored' : 'unavailable', stored ? undefined : 'cleared-during-build', stored ? storedBytes : undefined);
        } catch (error) { if (canStore()) report('unavailable', indexCacheFailureReason(error)); }
      }, 200);
      return result;
    };
    return source;
  };
}
