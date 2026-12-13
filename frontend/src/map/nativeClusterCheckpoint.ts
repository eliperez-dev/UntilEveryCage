import type { GeoJSONSource } from 'maplibre-gl';
import { nativeClusterNodeParents, nativeSharedPointCount } from './nativeClusterMetadata';
import { nativeViewportSelection } from './nativeViewportIndex';

export const NATIVE_CHECKPOINT_PORT = 'uec-native-checkpoint-v1';
export type CheckpointRequest = { bounds: [number, number, number, number]; zoom: number; limit: number };
export type CheckpointNode = { key: string; id: string | number; kind: 'cluster' | 'point' | 'shared';
  coordinates: [number, number]; properties: Record<string, unknown>; ancestors: string[] };
type Tree = { flatData: ArrayLike<number>; range(west: number, north: number, east: number, south: number): number[] };
type Fields = { stride: number; options: { minZoom: number; maxZoom: number }; trees: (Tree | undefined)[];
  points: { id?: string | number; geometry: number[]; tags?: Record<string, unknown> | null }[]; clusterProps: Record<string, unknown>[] };

export function validCheckpointRequest(value: unknown): value is CheckpointRequest {
  const input = value as CheckpointRequest | undefined;
  return !!input && Array.isArray(input.bounds) && input.bounds.length === 4 && input.bounds.every(Number.isFinite)
    && input.bounds[0] <= input.bounds[2] && input.bounds[1] <= input.bounds[3]
    && Number.isFinite(input.zoom) && input.zoom >= 0 && input.zoom <= 24
    && Number.isInteger(input.limit) && input.limit >= 1 && input.limit <= 2000;
}
const longitude = (value: number) => ((value + 180) % 360 + 360) % 360 - 180;
const projectY = (latitude: number) => {
  const sin = Math.sin(Math.max(-85.051129, Math.min(85.051129, latitude)) * Math.PI / 180);
  return Math.max(0, Math.min(1, .5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)));
};
const propertyKeys = ['key', 'id', 'facility_id', 'category_key', 'category_keys', 'precision', 'kind', 'weight',
  'sharedPointKey', 'representedCount', 'approximateCount'];
function presentation(properties: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(propertyKeys.filter(key => Object.hasOwn(properties, key)).map(key => [key, properties[key]]));
}

/** Read a bounded scene from the pinned GeoJSONVT 6.1.1 tree; never rebuild it.
 * Numeric offsets match the existing index codec and native lineage adapter.
 * Only rendering fields cross the worker boundary. Camera bounds stay in memory.
 */
export function nativeCheckpointScene(index: unknown, request: CheckpointRequest): CheckpointNode[] | null {
  if (!validCheckpointRequest(request)) return null;
  const fields = (index as { tileIndex?: Fields } | undefined)?.tileIndex;
  if (!fields || !fields.options || ![6, 7].includes(fields.stride) || !Array.isArray(fields.points)
    || !Array.isArray(fields.trees) || !Array.isArray(fields.clusterProps)) return null;
  const selection = nativeViewportSelection(index), selected = selection === null ? null : new Set(selection);
  const zoom = selected ? fields.options.maxZoom + 1
    : Math.max(fields.options.minZoom, Math.min(Math.floor(request.zoom), fields.options.maxZoom + 1));
  const tree = fields.trees[zoom]; if (!tree || typeof tree.range !== 'function') return null;
  const [west, south, east, north] = request.bounds;
  const left = longitude(west), right = east === 180 ? 180 : longitude(east);
  const ranges = east - west >= 360 ? [[-180, 180]] : left <= right ? [[left, right]] : [[left, 180], [-180, right]];
  const nodes = new Map<string, CheckpointNode & { ancestorIndex: number }>();
  const visited = new Set<number>();
  for (const [min, max] of ranges) {
    const minX = min! / 360 + .5, maxX = max! / 360 + .5, minY = projectY(north), maxY = projectY(south);
    // An expanded view already has a bounded selection. Do not allocate a
    // world-sized leaf range merely to discard its unselected members.
    const ids = selected ?? tree.range(minX, minY, maxX, maxY);
    for (const item of ids) {
      const offset = item * fields.stride, data = tree.flatData;
      const cluster = selected ? false : data[offset + 5]! > 1, ordinal = selected ? item : data[offset + 3]!;
      const point = cluster ? undefined : fields.points[ordinal];
      if (selected && (!point || Math.fround(point.geometry[0]!) < minX || Math.fround(point.geometry[0]!) > maxX
        || Math.fround(point.geometry[1]!) < minY || Math.fround(point.geometry[1]!) > maxY)) continue;
      if (visited.has(item)) continue; visited.add(item);
      const raw = cluster ? fields.clusterProps[data[offset + 6]!] ?? {} : point?.tags ?? {};
      const sharedKey = !cluster && typeof raw.__uecSharedPointKey === 'string' ? raw.__uecSharedPointKey : undefined;
      const id = cluster ? ordinal : sharedKey ?? raw.key ?? raw.id ?? raw.facility_id ?? point?.id;
      if (typeof id !== 'string' && typeof id !== 'number') continue;
      const key = `${cluster ? 'c' : 'p'}:${id}`;
      if (sharedKey && nodes.has(key)) continue;
      if (nodes.size >= request.limit) return null;
      const properties = cluster ? { ...presentation(raw), cluster: true, cluster_id: ordinal, point_count: data[offset + 5]! }
        : sharedKey ? { key: sharedKey, sharedPointKey: sharedKey, count: Number(nativeSharedPointCount(index, sharedKey) ?? raw.__uecSharedPointCount ?? 1) } : presentation(raw);
      // Point trees use Float32 positions for lookup. Retain the source's
      // double precision geometry so a high-zoom handoff cannot shift a pin.
      const x = cluster ? data[offset]! : point!.geometry[0]!;
      const y = cluster ? data[offset + 1]! : point!.geometry[1]!;
      nodes.set(key, { key, id, kind: cluster ? 'cluster' : sharedKey ? 'shared' : 'point', properties,
        coordinates: [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI],
        ancestors: [], ancestorIndex: ordinal });
    }
  }
  const values = [...nodes.values()];
  const parents = nativeClusterNodeParents(index, values.map(node => node.ancestorIndex)); if (!parents) return null;
  return values.map(({ ancestorIndex: _, ...node }, index) => ({ ...node, ancestors: parents[index]! }));
}

export async function readNativeCheckpoint(source: GeoJSONSource, request: CheckpointRequest): Promise<CheckpointNode[] | null> {
  if (!validCheckpointRequest(request)) return null;
  const actor = await (source as unknown as { actorPromise: Promise<{ mapId?: string | number;
    target?: { postMessage(message: unknown, options: { transfer: MessagePort[] }): void };
    sendAsync(message: unknown): Promise<CheckpointNode[] | null> }> }).actorPromise;
  if (typeof MessageChannel === 'undefined' || !actor.target?.postMessage || actor.mapId === undefined)
    return actor.sendAsync({ type: 'GCC', data: { type: 'geojson', source: 'locations', uecMotionCheckpoint: request } });
  const channel = new MessageChannel();
  return new Promise((resolve, reject) => {
    const close = () => { clearTimeout(timeout); channel.port1.close(); channel.port2.close(); };
    const timeout = setTimeout(() => { close(); reject(new Error('Native checkpoint timed out')); }, 500);
    channel.port1.onmessage = event => {
      close(); const value = event.data;
      if (value === null) { resolve(null); return; }
      if (!Array.isArray(value) || value.length > request.limit || value.some(node => !node || typeof node.key !== 'string'
        || !['cluster', 'point', 'shared'].includes(node.kind) || !Array.isArray(node.coordinates) || node.coordinates.length !== 2
        || !node.coordinates.every(Number.isFinite) || !Array.isArray(node.ancestors) || node.ancestors.length > 32)) {
        reject(new Error('Invalid native checkpoint reply')); return;
      }
      resolve(value);
    };
    try { actor.target!.postMessage({ command: NATIVE_CHECKPOINT_PORT, mapId: actor.mapId, request }, { transfer: [channel.port2] }); }
    catch (error) { close(); reject(error); }
  });
}
