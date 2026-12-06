import type { AreaSummary, ViewportBounds } from '../../design-lab/contract';
import type { JsonMapCollection } from '../../design-lab/components/jsonMapFallback';

export function emptyAreaSummary(status: AreaSummary['status']): AreaSummary {
  return { status, total: 0, bounds: null };
}

/** Uses original complete point features, never rendered clusters or a paginated list. */
export function summarizeMappedArea(collection: JsonMapCollection): AreaSummary {
  const ids = new Set<string>();
  let bounds: ViewportBounds | null = null;
  for (const feature of collection.features) {
    const id = feature.properties.facility_id ?? feature.properties.id ?? feature.id;
    const [longitude, latitude] = feature.geometry.coordinates;
    if (typeof id !== 'string' || ids.has(id) || !Number.isFinite(longitude) || !Number.isFinite(latitude)
      || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) continue;
    ids.add(id);
    bounds = bounds ? { west: Math.min(bounds.west, longitude), east: Math.max(bounds.east, longitude),
      south: Math.min(bounds.south, latitude), north: Math.max(bounds.north, latitude) }
      : { west: longitude, east: longitude, south: latitude, north: latitude };
  }
  return { status: 'ready', total: ids.size, bounds };
}
