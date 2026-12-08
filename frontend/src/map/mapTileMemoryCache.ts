/** MapLibre 6.11 has constructor cache limits but no live public setter.
 * Keep the version-sensitive access in one guarded compatibility boundary.
 * TileManager.updateCacheSize immediately evicts excess out-of-view tiles;
 * no source is reloaded and the current viewport remains intact.
 */
export const RAM_TILE_SOURCE_IDS = ['base', 'alternate-base', 'transport', 'world-streets', 'world-satellite', 'world-satellite-overview', 'locations', 'mapterhorn-terrain'] as const;
const BASEMAP_RETAINED_ZOOM_LEVELS = 8;
export type RamTileCacheDiagnostic = Readonly<{ source: string; cachedTiles: number; capacity: number }>;

/** Current in-view tile work only; never export tile identities or coordinates. */
export function getVisibleMapTileProgress(map: unknown, sources: readonly string[]): { ready: number; total: number; failed: number } {
  const managers = (map as { style?: { tileManagers?: Record<string, { _inViewTiles?: { getAllTiles?: () => { state: string }[] } }> } } | null)?.style?.tileManagers;
  let ready = 0, total = 0, failed = 0;
  for (const source of sources) {
    const tiles = managers?.[source]?._inViewTiles?.getAllTiles?.() ?? [];
    for (const tile of tiles) { total++; if (tile.state === 'loaded') ready++; else if (tile.state === 'errored') failed++; }
  }
  return { ready, total, failed };
}

/** Only aggregate unused-tile counts; never tile keys, coordinates or URLs. */
export function getMapTileMemoryCacheDiagnostics(map: unknown): RamTileCacheDiagnostic[] {
  const managers = (map as { style?: { tileManagers?: Record<string, { _outOfViewCache?: { order?: unknown[]; max?: number } }> } } | null)?.style?.tileManagers;
  if (!managers) return [];
  return RAM_TILE_SOURCE_IDS.flatMap(source => {
    const cache = managers[source]?._outOfViewCache;
    return cache && Array.isArray(cache.order) && Number.isSafeInteger(cache.max) && cache.max! >= 0
      ? [{ source, cachedTiles: cache.order.length, capacity: cache.max! }] : [];
  });
}

export function updateMapTileMemoryCache(map: unknown, requested: number): boolean {
  if (!map || !Number.isFinite(requested)) return false;
  const instance = map as {
    _maxTileCacheSize?: number; _camera?: { transform?: unknown };
    style?: { tileManagers?: Record<string, { _maxTileCacheSize?: number; _maxTileCacheZoomLevels?: number; updateCacheSize?: (transform: unknown) => void }> };
  };
  if (typeof instance._maxTileCacheSize !== 'number' && instance._maxTileCacheSize !== null) return false;
  const managers = instance.style?.tileManagers;
  const transform = instance._camera?.transform;
  if (!managers || !transform) return false;
  const limit = Math.round(Math.max(32, Math.min(256, requested)));
  instance._maxTileCacheSize = limit;
  for (const [source, manager] of Object.entries(managers)) {
    if (typeof manager.updateCacheSize !== 'function' || !('_maxTileCacheSize' in manager)) continue;
    manager._maxTileCacheSize = limit;
    // Retain more previously viewed imagery for fast zoom-outs, within the
    // same hard tile cap and with no new off-screen requests.
    if ((source === 'base' || source === 'alternate-base') && typeof manager._maxTileCacheZoomLevels === 'number')
      manager._maxTileCacheZoomLevels = BASEMAP_RETAINED_ZOOM_LEVELS;
    manager.updateCacheSize(transform);
  }
  return true;
}
