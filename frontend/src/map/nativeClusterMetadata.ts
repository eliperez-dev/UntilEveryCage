/** Tile-local ancestry from the pinned native index. Never changes source
 * properties, the persisted index, or the public map/API payload. */
export const NATIVE_CLUSTER_PARENTS = '__uecClusterParents';
type Properties = Record<string, unknown>;
type Tile = { features: { id?: string | number; tags?: Properties | null; geometry?: number[][] }[] };
type Fields = { stride: number; points: { id?: string | number; tags?: Properties | null }[]; trees: ({ flatData: ArrayLike<number> } | undefined)[] };
type Index = { options?: { cluster?: boolean }; tileIndex?: Fields; getTile?: (z: number, x: number, y: number) => Tile | null };
const installed = new WeakSet<object>();
const metadata = new WeakMap<object, { parents: Map<number, number>; points: Map<string | number, number>; shared: Map<string, number> }>();
const pointKey = (properties?: Properties | null, id?: string | number) => properties?.key ?? properties?.id ?? properties?.facility_id ?? id;

export function nativeClusterParents(properties: Properties): string[] | undefined {
  const value = properties[NATIVE_CLUSTER_PARENTS];
  if (typeof value !== 'string' || value.length > 512) return;
  if (!value) return [];
  const ids = value.split(',');
  if (ids.length > 32 || ids.some(id => !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)))) return;
  return ids.map(id => `c:${id}`);
}

function linksFor(fields: Fields) {
  // Native updates rebuild the trees in place inside the same array.
  // An actual KDBush instance identifies the generation, not that array.
  const generation = fields.trees.find(tree => tree?.flatData);
  if (!generation) return;
  let links = metadata.get(generation);
  if (!links) {
    links = { parents: new Map(), points: new Map(), shared: new Map() };
    fields.points.forEach((point, i) => {
      const key = pointKey(point.tags, point.id);
      if (typeof key === 'string' || typeof key === 'number') {
        const alreadyCounted = links!.points.has(key);
        links!.points.set(key, i);
        // Wrapped-world copies draw the same facility in another world tile.
        // Keep their ancestry, but count each facility only once.
        if (alreadyCounted) return;
      }
      const shared = point.tags?.__uecSharedPointKey;
      if (typeof shared === 'string' && shared) links!.shared.set(shared, (links!.shared.get(shared) ?? 0) + 1);
    });
    // Original point offsets are below points.length; native cluster IDs
    // start above it, so both can share the same numeric parent table.
    for (const tree of fields.trees) {
      const data = tree?.flatData; if (!data) continue;
      for (let offset = 0; offset < data.length; offset += fields.stride) {
        if (data[offset + 4]! >= 0) links.parents.set(data[offset + 3]!, data[offset + 4]!);
      }
    }
    metadata.set(generation, links);
  }
  return links;
}

export function nativeSharedPointCount(index: unknown, key: string): number | undefined {
  const fields = (index as Index | undefined)?.tileIndex;
  return fields && Array.isArray(fields.points) && Array.isArray(fields.trees) ? linksFor(fields)?.shared.get(key) : undefined;
}

/** Collapse only the tile's display copies. Every member remains in the full
 * native hierarchy, source data and protected persistent index. */
function projectSharedPoints(tile: Tile, counts?: ReadonlyMap<string, number>): Tile {
  const seen = new Set<string>();
  tile.features = tile.features.filter(feature => {
    const raw = feature.tags, key = raw?.__uecSharedPointKey;
    if (raw?.cluster || typeof key !== 'string' || !key) return true;
    const count = Number(counts?.get(key) ?? raw.__uecSharedPointCount);
    if (!Number.isSafeInteger(count) || count < 2) return true;
    const copy = `${key}@${feature.geometry?.[0]?.join(',')}`;
    if (seen.has(copy)) return false;
    seen.add(copy);
    feature.tags = { ...raw, key, sharedPointKey: key, count, representedCount: count };
    feature.id = key;
    return true;
  });
  return tile;
}

/** Read the same cached parent table used by native tile metadata. */
export function nativeClusterNodeParents(index: unknown, ids: readonly number[]): string[][] | null {
  const fields = (index as Index | undefined)?.tileIndex;
  if (!fields || ![6, 7].includes(fields.stride) || !Array.isArray(fields.points) || !Array.isArray(fields.trees)) return null;
  const links = linksFor(fields); if (!links) return null;
  return ids.map(start => {
    const result: string[] = []; let id = start;
    for (let depth = 0; depth < 32; depth++) {
      const parent = links.parents.get(id); if (parent === undefined) break;
      result.push('c:' + parent); id = parent;
    }
    return result;
  });
}

/** One numeric parent-link table per existing tree generation, shared by all
 * its tiles. No spatial index, descendant queries, or per-gesture worker RPCs.
 * The root wrapper also handles native updates that replace tileIndex/trees.
 */
export function installNativeClusterMetadata<T>(value: T): T {
  if (!value || typeof value !== 'object' || installed.has(value)) return value;
  const index = value as Index, getTile = index.getTile;
  if (typeof getTile !== 'function') return value;
  installed.add(value);
  index.getTile = function (z, x, y) {
    const original = getTile.call(this, z, x, y), fields = this.tileIndex;
    // Plain GeoJSONVT tiles are cached. Keep virtual badge IDs and collapsed
    // display members out of that cache and its updateable feature tracking.
    const tile = original ? { ...original, features: original.features.map(feature => ({ ...feature })) } : null;
    if (tile && this.options?.cluster === false) {
      for (const feature of tile.features) feature.tags = { ...feature.tags, [NATIVE_CLUSTER_PARENTS]: '' };
      return projectSharedPoints(tile);
    }
    if (!tile || !fields || ![6, 7].includes(fields.stride) || !Array.isArray(fields.trees) || !Array.isArray(fields.points)) return tile;
    const links = linksFor(fields);
    if (!links) return tile;
    for (const feature of tile.features) {
      const key = pointKey(feature.tags, feature.id);
      let id = typeof feature.tags?.cluster_id === 'number' ? feature.tags.cluster_id
        : typeof key === 'string' || typeof key === 'number' ? links.points.get(key) : undefined;
      if (id === undefined) continue;
      const parents: number[] = [];
      for (let depth = 0; depth < 32; depth++) {
        const parent = links.parents.get(id); if (parent === undefined) break;
        parents.push(parent); id = parent;
      }
      // Point tags can be the index's original source object. Clone them so
      // this derived field cannot enter release hashes or persisted snapshots.
      feature.tags = { ...feature.tags, [NATIVE_CLUSTER_PARENTS]: parents.join(',') };
    }
    return projectSharedPoints(tile, links.shared);
  };
  return value;
}
