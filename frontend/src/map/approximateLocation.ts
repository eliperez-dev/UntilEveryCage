const EARTH_RADIUS_KM = 6371.0088;

// A presentation area around the published point, independent of its source precision.
export const APPROXIMATE_LOCATION_RADIUS_KM = 0.75;
export const APPROXIMATE_LOCATION_FILL = '#d8473f';
export const APPROXIMATE_LOCATION_OUTLINE = '#ff695c';

export function isApproximateLocation(precision: string | null | undefined): boolean {
  return precision === 'approximate' || precision === 'city' || precision === 'provider_locality_approximate';
}

export function locationCircleRing(longitude: number, latitude: number, radiusKm: number): [number, number][] | null {
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180 || !Number.isFinite(latitude) || Math.abs(latitude) > 90
    || !Number.isFinite(radiusKm) || radiusKm <= 0) return null;

  const angular = radiusKm / EARTH_RADIUS_KM;
  const lat1 = latitude * Math.PI / 180;
  const lon1 = longitude * Math.PI / 180;
  const ring: [number, number][] = [];
  for (let bearing = 0; bearing < 360; bearing += 15) {
    const angle = bearing * Math.PI / 180;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(angle));
    const lon2 = lon1 + Math.atan2(Math.sin(angle) * Math.sin(angular) * Math.cos(lat1), Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2));
    ring.push([((lon2 * 180 / Math.PI + 540) % 360) - 180, lat2 * 180 / Math.PI]);
  }
  ring.push(ring[0]!);
  return ring;
}

/** The circle's diameter as a percentage of a two-tile Mercator window. */
export function approximateLocationDiameterPercent(latitude: number, zoom: number): number {
  const projectedLatitude = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI / 180;
  const parallelDistanceKm = 2 * Math.PI * EARTH_RADIUS_KM * Math.cos(projectedLatitude);
  return 100 * APPROXIMATE_LOCATION_RADIUS_KM * 2 ** zoom / parallelDistanceKm;
}
