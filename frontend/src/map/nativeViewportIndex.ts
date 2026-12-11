import { GeoJSONVT } from '@maplibre/geojson-vt';
import type { GeoJSONSource } from 'maplibre-gl';

export const NATIVE_VIEWPORT_PORT = 'uec-native-viewport-v1';
export const VIEWPORT_CANDIDATE_LIMIT = 8000;
type Properties = Record<string, unknown>;
type Point = { id?: string | number; geometry: number[]; tags?: Properties | null };
type Tree = { ids: ArrayLike<number>; coords: ArrayLike<number>; nodeSize: number; flatData: ArrayLike<number> };
type Index = { options: Record<string, unknown>; tileIndex: { options: { maxZoom: number }; stride: number; points: Point[]; trees: Tree[] }; getTile(z: number, x: number, y: number): unknown };
type State = { token: number; serial: number; display: GeoJSONVT | null; ordinals: number[] | null };
const states = new WeakMap<object, State>();
let nextToken = 0;
export function nativeViewportExpanded(index: unknown): boolean {
  return !!index && typeof index === 'object' && states.get(index)?.display != null;
}
export type ViewportPoint = { ordinal: number; key: string; coordinates: [number, number] };
export type ViewportResult = { token: number; complete: boolean; points: ViewportPoint[]; expanded?: boolean };
export type ViewportRequest = { action: 'query'; bounds: [number, number, number, number] }
  | { action: 'display'; token: number; serial: number; ordinals: number[] | null };
const renderProperties = ['key', 'id', 'facility_id', 'source_id', 'country_code', 'category_key', 'category_keys', 'kind',
  'weight', 'precision', 'cosLatitude', 'municipality_code', 'municipality_name', 'reference_id', '__uecSharedPointKey'];

export function validViewportRequest(value: unknown): value is ViewportRequest {
  if (!value || typeof value !== 'object') return false;
  const r = value as ViewportRequest;
  if (r.action === 'query') return Array.isArray(r.bounds) && r.bounds.length === 4 && r.bounds.every(Number.isFinite)
    && r.bounds[0] <= r.bounds[2] && r.bounds[1] <= r.bounds[3] && r.bounds[2] - r.bounds[0] <= 360 * 8;
  return r.action === 'display' && Number.isSafeInteger(r.token) && r.token > 0 && Number.isSafeInteger(r.serial) && r.serial > 0
    && (r.ordinals === null || Array.isArray(r.ordinals) && r.ordinals.length <= VIEWPORT_CANDIDATE_LIMIT
      && r.ordinals.every(id => Number.isSafeInteger(id) && id >= 0));
}

/** A small display index shares the original source/layers, while the complete
 * native cluster hierarchy and its persisted snapshot remain untouched. */
export function installNativeViewportIndex<T>(value: T, previous?: unknown): T {
  if (!value || typeof value !== 'object' || states.has(value)) return value;
  const index = value as unknown as Index;
  if (typeof index.getTile !== 'function') return value;
  const prior = previous && typeof previous === 'object' ? states.get(previous) : undefined;
  const oldPoints = (previous as Index | undefined)?.tileIndex?.points;
  const newPoints = index.tileIndex?.points;
  // The caller supplies a predecessor only for a settings-only rebuild of
  // the exact same source input. Validate selected render fields as well.
  const reusable = prior?.display && prior.ordinals && oldPoints && newPoints && oldPoints.length === newPoints.length
    && prior.ordinals.every(id => {
      const a = oldPoints[id], b = newPoints[id];
      return a && b && a.id === b.id && a.geometry[0] === b.geometry[0] && a.geometry[1] === b.geometry[1]
        && renderProperties.every(key => JSON.stringify(a.tags?.[key]) === JSON.stringify(b.tags?.[key]));
    });
  const state: State = { token: ++nextToken, serial: 0, display: reusable ? prior.display : null,
    ordinals: reusable ? prior.ordinals : null };
  states.set(value, state);
  const original = index.getTile;
  index.getTile = function(z, x, y) { return state.display ? state.display.getTile(z, x, y) : original.call(this, z, x, y); };
  return value;
}

const longitude = (x: number) => ((x + 180) % 360 + 360) % 360 - 180;
const projectY = (lat: number) => {
  const sin = Math.sin(Math.max(-85.051129, Math.min(85.051129, lat)) * Math.PI / 180);
  return Math.max(0, Math.min(1, .5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)));
};

/** Capped traversal of the existing leaf KD tree. Dense/world views do not
 * allocate an unbounded range result or scan the whole feed on the UI thread. */
export function queryNativeViewport(value: unknown, request: ViewportRequest): ViewportResult | null {
  if (!validViewportRequest(request) || request.action !== 'query' || !value || typeof value !== 'object') return null;
  const index = value as unknown as Index, fields = index.tileIndex, state = states.get(index);
  const tree = fields?.trees?.[fields.options.maxZoom + 1];
  if (!state || !tree?.ids || !tree.coords || !tree.flatData || ![6, 7].includes(fields.stride)) return null;
  const [west, south, east, north] = request.bounds, left = longitude(west), right = longitude(east);
  const ranges = east - west >= 360 ? [[-180, 180]] : left <= right ? [[left, right]] : [[left, 180], [-180, right]];
  const points: ViewportPoint[] = [], seen = new Set<string>();
  let visits = 0, complete = true;
  const minY = projectY(north) - 1e-7, maxY = projectY(south) + 1e-7;
  for (const [w, e] of ranges) {
    const minX = w! / 360 + .5 - 1e-7, maxX = e! / 360 + .5 + 1e-7;
    const stack = [0, tree.ids.length - 1, 0];
    const visit = (i: number) => {
      if (++visits > 50000) return false;
      const x = tree.coords[i * 2]!, y = tree.coords[i * 2 + 1]!;
      if (x < minX || x > maxX || y < minY || y > maxY) return true;
      const ordinal = tree.flatData[tree.ids[i]! * fields.stride + 3]!, point = fields.points[ordinal];
      if (!point) return true;
      const raw = point.tags ?? {}, key = String(raw.__uecSharedPointKey ?? raw.key ?? raw.id ?? raw.facility_id ?? point.id);
      if (seen.has(key)) return true;
      if (points.length >= VIEWPORT_CANDIDATE_LIMIT) return false;
      seen.add(key);
      points.push({ ordinal, key, coordinates: [point.geometry[0]! * 360 - 180,
        Math.atan(Math.sinh(Math.PI * (1 - 2 * point.geometry[1]!))) * 180 / Math.PI] });
      return true;
    };
    while (stack.length) {
      const axis = stack.pop()!, hi = stack.pop()!, lo = stack.pop()!;
      if (hi < lo) continue;
      if (hi - lo <= tree.nodeSize) {
        for (let i = lo; i <= hi; i++) if (!visit(i)) { complete = false; break; }
      } else {
        const mid = (lo + hi) >> 1;
        if (!visit(mid)) complete = false;
        const x = tree.coords[mid * 2]!, y = tree.coords[mid * 2 + 1]!;
        if (axis === 0 ? minX <= x : minY <= y) stack.push(lo, mid - 1, 1 - axis);
        if (axis === 0 ? maxX >= x : maxY >= y) stack.push(mid + 1, hi, 1 - axis);
      }
      if (!complete) break;
    }
    if (!complete) break;
  }
  return { token: state.token, points, complete, expanded: state.display !== null };
}

export function setNativeViewport(value: unknown, request: ViewportRequest): boolean {
  if (!validViewportRequest(request) || request.action !== 'display' || !value || typeof value !== 'object') return false;
  const index = value as unknown as Index, state = states.get(index);
  if (!state || state.token !== request.token || request.serial < state.serial) return false;
  const ordinals = request.ordinals;
  if (ordinals?.some(id => !index.tileIndex.points[id])) return false;
  state.serial = request.serial;
  state.display = ordinals === null ? null : new GeoJSONVT({ type: 'FeatureCollection', features: ordinals.map(id => {
    const point = index.tileIndex.points[id]!, raw = point.tags ?? {};
    return { type: 'Feature', id: point.id, properties: Object.fromEntries(renderProperties.filter(key => Object.hasOwn(raw, key)).map(key => [key, raw[key]])),
      geometry: { type: 'Point', coordinates: [point.geometry[0]! * 360 - 180,
        Math.atan(Math.sinh(Math.PI * (1 - 2 * point.geometry[1]!))) * 180 / Math.PI] } };
  }) } as GeoJSON.FeatureCollection, { ...index.options, cluster: false, updateable: false });
  state.ordinals = ordinals?.slice() ?? null;
  return true;
}

export async function nativeViewportRequest(source: GeoJSONSource, request: ViewportRequest): Promise<ViewportResult | boolean | null> {
  const actor = await (source as unknown as { actorPromise: Promise<{ mapId?: string | number;
    target?: { postMessage(value: unknown, options: { transfer: MessagePort[] }): void };
    sendAsync(value: unknown): Promise<ViewportResult | boolean | null> }> }).actorPromise;
  if (typeof MessageChannel === 'undefined' || !actor.target?.postMessage || actor.mapId === undefined)
    return actor.sendAsync({ type: 'GCC', data: { type: 'geojson', source: 'locations', uecViewport: request } });
  const channel = new MessageChannel();
  return new Promise((resolve, reject) => {
    const finish = () => { clearTimeout(timer); channel.port1.close(); channel.port2.close(); };
    const timer = setTimeout(() => { finish(); reject(new Error('Viewport query timed out')); }, 1000);
    channel.port1.onmessage = event => { finish(); resolve(event.data); };
    try { actor.target!.postMessage({ command: NATIVE_VIEWPORT_PORT, mapId: actor.mapId, request }, { transfer: [channel.port2] }); }
    catch (error) { finish(); reject(error); }
  });
}
