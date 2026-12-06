import type { Map as MapLibreMap } from 'maplibre-gl';

export type CoarseBoundary = GeoJSON.Polygon | GeoJSON.MultiPolygon;
export const COARSE_FILL = '#d8473f';
export const COARSE_OUTLINE = '#ff695c';
const centres = new WeakMap<CoarseBoundary, [number, number]>();

export function coarseAreaBounds(boundary: CoarseBoundary): [[number, number], [number, number]] {
  const polygons = boundary.type === 'Polygon' ? [boundary.coordinates] : boundary.coordinates;
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const polygon of polygons) for (const ring of polygon) for (const [x, y] of ring) {
    west = Math.min(west, x!); east = Math.max(east, x!); south = Math.min(south, y!); north = Math.max(north, y!);
  }
  return [[west, south], [east, north]];
}

function ringMass(ring: number[][]) {
  let area = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!, b = ring[i]!, cross = a[0]! * b[1]! - b[0]! * a[1]!;
    area += cross; x += (a[0]! + b[0]!) * cross; y += (a[1]! + b[1]!) * cross;
  }
  return { area: Math.abs(area / 2), point: [x / (3 * area), y / (3 * area)] as [number, number] };
}
function distance(point: number[], polygon: number[][][]): number {
  let inside = false, squared = Infinity;
  const [x, y] = point as [number, number];
  for (const ring of polygon) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!, b = ring[i]!;
    if ((a[1]! > y) !== (b[1]! > y) && x < (b[0]! - a[0]!) * (y - a[1]!) / (b[1]! - a[1]!) + a[0]!) inside = !inside;
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (y - a[1]!) * dy) / length)) : 0;
    squared = Math.min(squared, (x - a[0]! - t * dx) ** 2 + (y - a[1]! - t * dy) ** 2);
  }
  return (inside ? 1 : -1) * Math.sqrt(squared);
}

/** Display anchor only: centroid of the largest component, with a bounded
 * interior search for concave polygons/holes. Source coordinates stay intact. */
export function coarseAreaCenter(boundary: CoarseBoundary, sourcePoint: [number, number]): [number, number] {
  const cached = centres.get(boundary); if (cached) return cached;
  const polygons = boundary.type === 'Polygon' ? [boundary.coordinates] : boundary.coordinates;
  const polygon = [...polygons].sort((a, b) => ringMass(b[0]!).area - ringMass(a[0]!).area)[0]!;
  const masses = polygon.map(ringMass);
  const area = masses.reduce((sum, mass, i) => sum + (i ? -1 : 1) * mass.area, 0);
  const centroid: [number, number] = [0, 1].map(axis => masses.reduce((sum, mass, i) => sum + (i ? -1 : 1) * mass.area * mass.point[axis]!, 0) / area) as [number, number];
  let result = centroid;
  if (!centroid.every(Number.isFinite) || distance(centroid, polygon) <= 0) {
    const [[west, south], [east, north]] = coarseAreaBounds({ type: 'Polygon', coordinates: polygon });
    const cell = (x: number, y: number, h: number) => { const d = distance([x, y], polygon); return { x, y, h, d, max: d + h * Math.SQRT2 }; };
    const queue = [cell((west + east) / 2, (south + north) / 2, Math.max(east - west, north - south) / 2)];
    let best = cell(sourcePoint[0], sourcePoint[1], 0);
    const tolerance = Math.max(east - west, north - south) / 1000;
    for (let iteration = 0; queue.length && iteration < 256; iteration++) {
      queue.sort((a, b) => b.max - a.max);
      const current = queue.shift()!;
      if (current.d > best.d) best = current;
      if (current.max - best.d <= tolerance) continue;
      const h = current.h / 2;
      for (const dx of [-h, h]) for (const dy of [-h, h]) queue.push(cell(current.x + dx, current.y + dy, h));
    }
    result = best.d > 0 ? [best.x, best.y] : sourcePoint;
  }
  centres.set(boundary, result); return result;
}

/** Keep uncertainty geometry below every record, cluster and shared-point pin. */
export function addCoarseAreaLayers(map: Pick<MapLibreMap, 'getStyle' | 'addLayer'>, source: string) {
  const before = map.getStyle()?.layers.find(layer => ['locations', 'public-pin-stacks', 'record-location'].includes(String('source' in layer ? layer.source : '')))?.id;
  map.addLayer({ id: source + '-fill', type: 'fill', source, paint: { 'fill-color': COARSE_FILL, 'fill-opacity': .16 } }, before);
  map.addLayer({ id: source + '-outline', type: 'line', source, paint: { 'line-color': COARSE_OUTLINE, 'line-opacity': .92, 'line-width': 3 } }, before);
}
