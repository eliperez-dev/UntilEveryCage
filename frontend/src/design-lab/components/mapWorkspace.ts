import type { JsonMapCollection } from './jsonMapFallback';

/** V1 enabled clustering for the filtered population, never viewport density. */
export const CLUSTERING_POPULATION_THRESHOLD = 3000;
export const MAX_CLUSTER_START_COUNT = 10_000;

export function representedMappedCount(collection: JsonMapCollection): number {
  return collection.features.reduce((total, feature) => {
    const weight = Number(feature.properties.weight ?? 1);
    return total + (Number.isFinite(weight) && weight > 0 ? weight : 1);
  }, 0);
}

export function clusterFilteredPopulation(count: number, override: boolean | null = null, threshold = CLUSTERING_POPULATION_THRESHOLD): boolean {
  return override ?? count >= threshold;
}

/** Within the same verified feed, filtering reuses native features but can
 * regenerate the flat municipality reference features. */
export function sameVisibleMapFeatures(previous: JsonMapCollection | undefined, next: JsonMapCollection): boolean {
  if (!previous) return false;
  if (previous.features === next.features) return true;
  return previous.features.length === next.features.length && next.features.every((feature, index) => {
    const before = previous.features[index]!;
    if (before === feature) return true;
    if (feature.properties.precision !== 'locality_reference_coarse'
      || before.properties.precision !== 'locality_reference_coarse' || before.id !== feature.id
      || before.geometry.coordinates[0] !== feature.geometry.coordinates[0]
      || before.geometry.coordinates[1] !== feature.geometry.coordinates[1]) return false;
    const keys = Object.keys(feature.properties);
    return keys.length === Object.keys(before.properties).length && keys.every(key => {
      const old = before.properties[key];
      const value = feature.properties[key];
      return Object.hasOwn(before.properties, key) && (old === value
        || (Array.isArray(old) && Array.isArray(value) && old.length === value.length && value.every((item, i) => item === old[i])));
    });
  });
}

/** IDs come from the complete, identity-validated public matches endpoint. */
export function maskPublicMapMatches(
  collection: JsonMapCollection,
  ids: ReadonlySet<string> | null,
  status: 'idle' | 'loading' | 'ready' | 'error',
): JsonMapCollection {
  if (status === 'loading' || status === 'error') return { ...collection, features: [] };
  if (ids === null) return collection;
  return { ...collection, features: collection.features.filter(feature => {
    const id = feature.properties.facility_id ?? feature.properties.id ?? feature.id;
    return typeof id === 'string' && ids.has(id);
  }) };
}

/** A layout change only resizes the existing renderer; it does not touch data. */
export function resizeWorkspaceMap(
  map: { resize(): unknown; jumpTo(camera: { center: [number, number] }): unknown; easeTo?(camera: { center: [number, number]; offset: [number, number]; duration: number }): unknown },
  activeSelectionCenter: [number, number] | null,
  flying: boolean,
  offset?: [number, number],
): void {
  map.resize();
  // Only an explicit selection flight owns a focus. A selected shared URL or
  // a manually panned camera must not be recentered when the panel resizes.
  if (activeSelectionCenter && !flying) {
    if (offset && map.easeTo) map.easeTo({ center: activeSelectionCenter, offset, duration: 0 });
    else map.jumpTo({ center: activeSelectionCenter });
  }
}
