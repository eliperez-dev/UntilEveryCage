import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { ViewportBounds } from '../contract';

type Boundary = GeoJSON.Polygon | GeoJSON.MultiPolygon;
const SOURCE = 'place-search-boundary';

export function syncSearchBoundary(map: MapLibreMap, boundary: Boundary | null): void {
  const source = map.getSource<GeoJSONSource>(SOURCE);
  if (!source && !boundary) return;

  const data: GeoJSON.FeatureCollection<Boundary> = {
    type: 'FeatureCollection',
    features: boundary ? [{ type: 'Feature', geometry: boundary, properties: {} }] : [],
  };
  if (source) {
    source.setData(data);
    return;
  }

  const before = map.getStyle().layers.find(layer => 'source' in layer &&
    ['locations', 'mvt-locations', 'public-pin-stacks'].includes(String(layer.source)))?.id;
  map.addSource(SOURCE, { type: 'geojson', data });
  map.addLayer({
    id: `${SOURCE}-halo`, type: 'line', source: SOURCE,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': '#182b39', 'line-width': 4.5, 'line-opacity': .85 },
  }, before);
  map.addLayer({
    id: `${SOURCE}-outline`, type: 'line', source: SOURCE,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': '#7cd5ee', 'line-width': 2.5 },
  }, before);
}

export function searchBoundaryBounds(boundary: Boundary): ViewportBounds | null {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const polygons = boundary.type === 'Polygon' ? [boundary.coordinates] : boundary.coordinates;
  for (const polygon of polygons) for (const ring of polygon) for (const [longitude, latitude] of ring) {
    west = Math.min(west, longitude!);
    south = Math.min(south, latitude!);
    east = Math.max(east, longitude!);
    north = Math.max(north, latitude!);
  }
  // A simple west/east range is misleading for a shape crossing the date line.
  return east - west <= 180 && west < east && south < north ? { west, south, east, north } : null;
}
