import { describe, expect, it, vi } from 'vitest';
import * as viewportWorker from '../../src/map/nativeViewportIndex';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { installNativeViewportIndex, queryNativeViewport, setNativeViewport, validViewportRequest, VIEWPORT_CANDIDATE_LIMIT } from '../../src/map/nativeViewportIndex';
import { installNativeClusterMetadata, NATIVE_CLUSTER_PARENTS } from '../../src/map/nativeClusterMetadata';
import { viewportCoordinateCount, ViewportClusteringController } from '../../src/map/viewportClustering';
import { exportClusterIndex } from '../../src/map/clusterIndexCodec';
import { nativeCheckpointScene } from '../../src/map/nativeClusterCheckpoint';

function index(count = 100, previous?: unknown) {
  return installNativeClusterMetadata(installNativeViewportIndex(new GeoJSONVT({ type: 'FeatureCollection', features: Array.from({ length: count }, (_, i) => ({
    type: 'Feature', id: `synthetic-${i}`, properties: { key: `synthetic-${i}`, kind: 'source-coordinate', weight: 1, category_key: 'slaughter', privateExtra: 'private-sentinel' },
    geometry: { type: 'Point', coordinates: [5 + (i % 100) * .0001, 45 + Math.floor(i / 100) * .0001] },
  })) }, { cluster: true, extent: 8192, updateable: true, clusterOptions: { maxZoom: 8, radius: 50 } }), previous));
}
const bounds: [number, number, number, number] = [4, 44, 6, 46];

describe('coordinate-only viewport expansion', () => {
  it('emits the same ordered native leaf geometry when expanded', () => {
    const native = index(200), query = queryNativeViewport(native, { action: 'query', bounds })!;
    const signature = (tile: ReturnType<typeof native.getTile>) => tile?.features.map(f => ({ id: f.id, geometry: f.geometry }));
    const before = signature(native.getTile(9, 263, 184));
    setNativeViewport(native, { action: 'display', token: query.token, serial: 1, ordinals: query.points.map(p => p.ordinal).sort((a, b) => a - b) });
    expect(signature(native.getTile(9, 263, 184))).toEqual(before);
  });
  it.each([999, 1000, 1001])('counts %i on-canvas coordinates independently of current clusters', count => {
    const points = Array.from({ length: count }, (_, i) => ({ ordinal: i, key: `synthetic-${i}`, coordinates: [5, 45] as [number, number] }));
    expect(viewportCoordinateCount(points, [4, 6], 390, 844, ([x, y]) => ({ x: (x - 4) * 100, y }), 1000)).toBe(count);
  });

  it('excludes off-canvas coordinates and counts each visible world copy', () => {
    const points = [{ ordinal: 0, key: 'synthetic', coordinates: [0, 0] as [number, number] }];
    expect(viewportCoordinateCount(points, [-180, 180], 360, 100, ([x]) => ({ x: x + 180, y: 101 }), 1000)).toBe(0);
    expect(viewportCoordinateCount(points, [-180, 540], 720, 100, ([x]) => ({ x: x + 180, y: 50 }), 1000)).toBe(2);
  });

  it('reuses the complete hierarchy and preserves its persisted snapshot while displaying a small raw scene', () => {
    const native = index(), original = exportClusterIndex(native);
    const query = queryNativeViewport(native, { action: 'query', bounds })!;
    expect(query.complete).toBe(true); expect(query.points).toHaveLength(100);
    expect(setNativeViewport(native, { action: 'display', token: query.token, serial: 1, ordinals: query.points.slice(0, 10).map(p => p.ordinal) })).toBe(true);
    const tile = native.getTile(0, 0, 0)!;
    expect(tile.features).toHaveLength(10);
    expect(tile.features.every(p => !p.tags?.cluster && typeof p.tags?.[NATIVE_CLUSTER_PARENTS] === 'string')).toBe(true);
    expect(JSON.stringify(tile)).not.toContain('private-sentinel');
    expect(exportClusterIndex(native)).toEqual(original);
    expect(setNativeViewport(native, { action: 'display', token: query.token, serial: 2, ordinals: null })).toBe(true);
    expect(native.getTile(0, 0, 0)!.features.some(p => p.tags?.cluster)).toBe(true);
  });

  it('retains a validated raw display during a settings-only rebuild while preserving the complete cache', () => {
    const previous = index(), query = queryNativeViewport(previous, { action: 'query', bounds })!;
    setNativeViewport(previous, { action: 'display', token: query.token, serial: 1, ordinals: query.points.slice(0, 10).map(p => p.ordinal) });
    const rebuilt = index(100, previous), next = queryNativeViewport(rebuilt, { action: 'query', bounds })!;
    expect(next.expanded).toBe(true); expect(next.token).not.toBe(query.token);
    expect(rebuilt.getTile(0, 0, 0)!.features).toHaveLength(10);
    expect(exportClusterIndex(rebuilt)).toEqual(exportClusterIndex(previous));
    expect(queryNativeViewport(index(99, previous), { action: 'query', bounds })!.expanded).toBe(false);
    expect(setNativeViewport(rebuilt, { action: 'display', token: query.token, serial: 2, ordinals: null })).toBe(false);
  });
  it('retains an expanded shared location when a restored snapshot gains derived count metadata', () => {
    const make = (count: boolean, previous?: unknown) => installNativeClusterMetadata(installNativeViewportIndex(new GeoJSONVT({ type: 'FeatureCollection',
      features: Array.from({ length: 8 }, (_, i) => ({ type: 'Feature', id: `shared-${i}`,
        properties: { key: `shared-${i}`, weight: 1, __uecSharedPointKey: 'shared-0', ...(count ? { __uecSharedPointCount: 8 } : {}) },
        geometry: { type: 'Point', coordinates: [5, 45] } })) },
      { cluster: true, updateable: true, extent: 8192, clusterOptions: { maxZoom: 8, radius: 50 } }), previous));
    const old = make(false), query = queryNativeViewport(old, { action: 'query', bounds })!;
    setNativeViewport(old, { action: 'display', token: query.token, serial: 1, ordinals: query.points.map(p => p.ordinal) });
    const next = make(true, old);
    expect(queryNativeViewport(next, { action: 'query', bounds })!.expanded).toBe(true);
    expect(nativeCheckpointScene(next, { bounds, zoom: 6, limit: 1000 })).toMatchObject([{ properties: { sharedPointKey: 'shared-0', count: 8 } }]);
  });

  it('rejects old generations and out-of-order changes', () => {
    const native = index(), query = queryNativeViewport(native, { action: 'query', bounds })!;
    expect(setNativeViewport(index(), { action: 'display', token: query.token, serial: 1, ordinals: [] })).toBe(false);
    expect(setNativeViewport(native, { action: 'display', token: query.token, serial: 10, ordinals: null })).toBe(true);
    expect(setNativeViewport(native, { action: 'display', token: query.token, serial: 9, ordinals: [] })).toBe(false);
    expect(setNativeViewport(native, { action: 'display', token: query.token, serial: 11, ordinals: [999999] })).toBe(false);
    expect(validViewportRequest({ action: 'display', token: 1, serial: 1, ordinals: [NaN] })).toBe(false);
  });

  it('keeps pan and zoom animation checkpoints consistent with the expanded display', () => {
    const native = index(), query = queryNativeViewport(native, { action: 'query', bounds })!;
    expect(nativeCheckpointScene(native, { bounds, zoom: 6, limit: 1000 })!.some(node => node.kind === 'cluster')).toBe(true);
    setNativeViewport(native, { action: 'display', token: query.token, serial: 1, ordinals: query.points.map(p => p.ordinal) });
    const expanded = nativeCheckpointScene(native, { bounds, zoom: 6, limit: 1000 })!;
    expect(expanded).toHaveLength(100);
    expect(expanded.every(node => node.kind === 'point' && node.ancestors.length > 0)).toBe(true);
    setNativeViewport(native, { action: 'display', token: query.token, serial: 2, ordinals: null });
    expect(nativeCheckpointScene(native, { bounds, zoom: 6, limit: 1000 })!.some(node => node.kind === 'cluster')).toBe(true);
  });
  it('never expands unselected leaves when a fast zoom-out reads a wider checkpoint', () => {
    const native = index(200), query = queryNativeViewport(native, { action: 'query', bounds })!;
    const selected = query.points.slice(0, 10);
    setNativeViewport(native, { action: 'display', token: query.token, serial: 1, ordinals: selected.map(p => p.ordinal) });
    (native as any).tileIndex.trees[(native as any).tileIndex.options.maxZoom + 1].range = () => { throw new Error('Expanded checkpoints must not query the complete leaf range'); };
    const scene = nativeCheckpointScene(native, { bounds: [-180, -85, 180, 85], zoom: 0, limit: 2000 })!;
    expect(scene.map(n => n.key).sort()).toEqual(selected.map(p => 'p:' + p.key).sort());
    expect(scene).toHaveLength(10);
  });

  it('bounds dense queries and does not pretend an incomplete count is a sparse view', () => {
    const query = queryNativeViewport(index(VIEWPORT_CANDIDATE_LIMIT + 100), { action: 'query', bounds })!;
    expect(query.complete).toBe(false); expect(query.points).toHaveLength(VIEWPORT_CANDIDATE_LIMIT);
  });

  it('counts a shared-location badge and a weighted reference once each', () => {
    const native = installNativeViewportIndex(new GeoJSONVT({ type: 'FeatureCollection', features: Array.from({ length: 51 }, (_, i) => ({
      type: 'Feature', id: `synthetic-${i}`, properties: i < 50 ? { key: `synthetic-${i}`, __uecSharedPointKey: 'synthetic-0', weight: 1 }
        : { key: 'reference', weight: 5000, kind: 'reference' }, geometry: { type: 'Point', coordinates: [5 + (i < 50 ? 0 : .1), 45] },
    })) }, { cluster: true, clusterOptions: { maxZoom: 8 } }));
    expect(queryNativeViewport(native, { action: 'query', bounds })!.points).toHaveLength(2);
  });

  it('finds the underlying coordinates on both sides of the date line without tile duplicates', () => {
    const native = installNativeViewportIndex(new GeoJSONVT({ type: 'FeatureCollection', features: [179, -179, 0].map((lon, i) => ({
      type: 'Feature', id: i, properties: { key: `synthetic-${i}` }, geometry: { type: 'Point', coordinates: [lon, 0] },
    })) }, { cluster: true, clusterOptions: { maxZoom: 8 } }));
    expect(queryNativeViewport(native, { action: 'query', bounds: [170, -10, 190, 10] })!.points).toHaveLength(2);
  });

  it.each(['settings', 'data'])('discards a pending expansion after a %s change without publishing stale tiles', async change => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let enabled = true, apply: ((value: boolean) => void) | undefined;
    const events = vi.fn(), source = { fire: events }, beforeChange = vi.fn(), onChange = vi.fn();
    const request = vi.spyOn(viewportWorker, 'nativeViewportRequest').mockImplementation(async (_source, message) => {
      if (message.action === 'query') return { token: 1, complete: true, points: [{ ordinal: 0, key: 'synthetic', coordinates: [5, 45] }] };
      if (message.ordinals === null) return true;
      return new Promise<boolean>(resolve => { apply = resolve; });
    });
    const map = { on() {}, off() {}, triggerRepaint() {}, isZooming: () => false, getZoom: () => 6,
      getPitch: () => 0, getBearing: () => 0, getCenter: () => ({ lng: 5, lat: 45 }),
      getCanvas: () => ({ clientWidth: 390, clientHeight: 844 }), getSource: () => source,
      getBounds: () => ({ getWest: () => 4, getEast: () => 6, getSouth: () => 44, getNorth: () => 46 }),
      project: () => ({ x: 100, y: 100 }) } as unknown as MapLibreMap;
    const controller = new ViewportClusteringController(map, { enabled: () => enabled, threshold: () => 1000,
      cutoff: () => 9, beforeChange, onChange });
    try {
      await vi.advanceTimersByTimeAsync(360);
      expect(apply).toBeTypeOf('function');
      if (change === 'settings') { enabled = false; controller.refresh(true); } else controller.invalidate();
      apply!(true);
      await vi.advanceTimersByTimeAsync(120);
      if (change === 'settings') expect(request.mock.calls.at(-1)?.[1]).toMatchObject({ action: 'display', ordinals: null });
      else expect(request.mock.calls.filter(([, message]) => message.action === 'display' && message.ordinals === null)).toHaveLength(0);
      expect(onChange.mock.calls.some(([expanded]) => expanded)).toBe(false);
      expect(beforeChange).toHaveBeenCalledWith(true);
      const applying = request.mock.calls.findIndex(([, message]) => message.action === 'display' && message.ordinals !== null);
      expect(beforeChange.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[applying]!);
      if (change === 'settings') expect(events).toHaveBeenCalled(); else expect(events).not.toHaveBeenCalled();
    } finally { controller.dispose(); request.mockRestore(); vi.useRealTimers(); }
  });

  it('keeps a pending display change when only the camera moves, and does not invent a merge at the native cutoff', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let center = 5, zoom = 6, apply: ((value: boolean) => void) | undefined;
    const source = { fire: vi.fn() }, beforeChange = vi.fn(), onChange = vi.fn();
    const request = vi.spyOn(viewportWorker, 'nativeViewportRequest').mockImplementation(async (_source, message) => {
      if (message.action === 'query') return { token: 1, complete: true, points: [{ ordinal: 0, key: 'synthetic', coordinates: [5, 45] }] };
      if (message.ordinals === null) return true;
      return new Promise<boolean>(resolve => { apply = resolve; });
    });
    const map = { on() {}, off() {}, triggerRepaint() {}, isZooming: () => false, getZoom: () => zoom,
      getPitch: () => 0, getBearing: () => 0, getCenter: () => ({ lng: center, lat: 45 }),
      getCanvas: () => ({ clientWidth: 390, clientHeight: 844 }), getSource: () => source,
      getBounds: () => ({ getWest: () => center - 1, getEast: () => center + 1, getSouth: () => 44, getNorth: () => 46 }),
      project: ([lon]: [number, number]) => ({ x: (lon - center + 1) * 100, y: 100 }) } as unknown as MapLibreMap;
    const controller = new ViewportClusteringController(map, { enabled: () => true, threshold: () => 1000,
      cutoff: () => 9, beforeChange, onChange });
    try {
      await vi.advanceTimersByTimeAsync(360);
      expect(apply).toBeTypeOf('function');
      center += .1; controller.refresh(); apply!(true);
      await vi.advanceTimersByTimeAsync(240);
      expect(onChange).toHaveBeenCalledWith(true, 1);
      expect(request.mock.calls.filter(([, message]) => message.action === 'display' && message.ordinals === null)).toHaveLength(0);
      expect(beforeChange).toHaveBeenCalledTimes(1);
      zoom = 9.1; controller.refresh();
      await vi.advanceTimersByTimeAsync(120);
      expect(request.mock.calls.filter(([, message]) => message.action === 'display' && message.ordinals === null)).toHaveLength(0);
      expect(beforeChange).not.toHaveBeenCalledWith(false);
    } finally { controller.dispose(); request.mockRestore(); vi.useRealTimers(); }
  });
});
