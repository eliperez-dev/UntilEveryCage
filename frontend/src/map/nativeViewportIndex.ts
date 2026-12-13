import type { GeoJSONSource } from 'maplibre-gl';

export const NATIVE_VIEWPORT_PORT = 'uec-native-viewport-v1';
export const VIEWPORT_CANDIDATE_LIMIT = 8000;
type Properties = Record<string, unknown>;
type Point = { id?: string | number; geometry: number[]; tags?: Properties | null };
type Tree = { ids: ArrayLike<number>; coords: ArrayLike<number>; nodeSize: number; flatData: ArrayLike<number> };
type Index = { options: Record<string, unknown>; tileIndex: { options: { maxZoom: number; extent: number; radius: number; generateId?: boolean }; stride: number; points: Point[]; trees: Tree[] }; getTile(z: number, x: number, y: number): unknown };
type State = { token: number; serial: number; display: number[] | null; ordinals: number[] | null; order?: Uint32Array };
const states = new WeakMap<object, State>();
let nextToken = 0;
export function nativeViewportExpanded(index: unknown): boolean {
  return !!index && typeof index === 'object' && states.get(index)?.display != null;
}
export function nativeViewportSelection(index: unknown): readonly number[] | null {
  return index && typeof index === 'object' ? states.get(index)?.display ?? null : null;
}
export type ViewportPoint = { ordinal: number; key: string; coordinates: [number, number] };
export type ViewportResult = { token: number; complete: boolean; points: ViewportPoint[]; expanded?: boolean };
export type ViewportRequest = { action: 'query'; bounds: [number, number, number, number] }
  | { action: 'display'; token: number; serial: number; ordinals: number[] | null };
const renderProperties = ['key', 'id', 'facility_id', 'source_id', 'country_code', 'category_key', 'category_keys', 'kind',
  'weight', 'precision', 'cosLatitude', 'municipality_code', 'municipality_name', 'reference_id', '__uecSharedPointKey', '__uecSharedPointCount'];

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
        && renderProperties.every(key => key === '__uecSharedPointCount' || JSON.stringify(a.tags?.[key]) === JSON.stringify(b.tags?.[key]));
    });
  const state: State = { token: ++nextToken, serial: 0, display: null, ordinals: null };
  if (reusable) selectNativePoints(index, state, prior.ordinals!);
  states.set(value, state);
  const original = index.getTile;
  index.getTile = function(z, x, y) { return state.display ? nativePointTile(index, state.display, z, x, y) : original.call(this, z, x, y); };
  return value;
}

/** KDBush range queries are a filtered traversal of this fixed order. Keep its
 * native tie order without scanning the complete tree for every display tile. */
function selectNativePoints(index: Index, state: State, ordinals: number[]): void {
  const fields = index.tileIndex, tree = fields.trees[fields.options.maxZoom + 1]!;
  if (!state.order) {
    const order = state.order = new Uint32Array(fields.points.length);
    let rank = 0;
    const visit = (position: number) => { order[tree.flatData[tree.ids[position]! * fields.stride + 3]!] = rank++; };
    const stack = [0, tree.ids.length - 1];
    while (stack.length) {
      const hi = stack.pop()!, lo = stack.pop()!;
      if (hi < lo) continue;
      if (hi - lo <= tree.nodeSize) { for (let i = lo; i <= hi; i++) visit(i); }
      else { const mid = (lo + hi) >> 1; visit(mid); stack.push(lo, mid - 1, mid + 1, hi); }
    }
  }
  state.ordinals = ordinals.slice();
  state.display = ordinals.slice().sort((a, b) => state.order![a]! - state.order![b]!);
}

/** Same extent, Float32 lookup, double-precision anchors, rounding, wrapping,
 * and feature order as ClusterTileIndex.getTile at its leaf level. A second
 * GeoJSONVT projection changes those details and therefore the visible pin. */
function nativePointTile(index: Index, ordinals: number[], z: number, x: number, y: number) {
  if (z < 0 || z > 24) return null;
  const fields = index.tileIndex, extent = fields.options.extent, z2 = 2 ** z, p = fields.options.radius / extent;
  const top = (y - p) / z2, bottom = (y + 1 + p) / z2;
  const features: { type: number; geometry: number[][]; id: string | number | undefined; tags: Properties }[] = [];
  const append = (left: number, right: number, tileX: number) => {
    for (const ordinal of ordinals) {
      const point = fields.points[ordinal]!, px = Math.fround(point.geometry[0]!), py = Math.fround(point.geometry[1]!);
      if (px < left || px > right || py < top || py > bottom) continue;
      const raw = point.tags ?? {};
      features.push({ type: 1, id: fields.options.generateId ? ordinal : point.id,
        geometry: [[Math.round(extent * (point.geometry[0]! * z2 - tileX)), Math.round(extent * (point.geometry[1]! * z2 - y))]],
        tags: Object.fromEntries(renderProperties.filter(key => Object.hasOwn(raw, key)).map(key => [key, raw[key]])) });
    }
  };
  append((x - p) / z2, (x + 1 + p) / z2, x);
  if (x === 0) append(1 - p / z2, 1, z2);
  if (x === z2 - 1) append(0, p / z2, -1);
  return { transformed: true, features, source: null, x, y, z };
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
  if (!index.tileIndex?.points || ![6, 7].includes(index.tileIndex.stride) || ordinals?.some(id => !index.tileIndex.points[id])) return false;
  state.serial = request.serial;
  if (ordinals === null) { state.display = null; state.ordinals = null; }
  else selectNativePoints(index, state, ordinals);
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
