export const SATELLITE_TILE_TEMPLATE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const STREET_TILE_TEMPLATE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/** A tile window centered at the published point, with denser tiles for imagery. */
export function locationTileWindow(latitude: number, longitude: number, previewZoom: number, imagery: 'satellite' | 'roads') {
  const satellite = imagery === 'satellite';
  const zoom = satellite ? previewZoom + 1 : previewZoom;
  const columns = satellite ? 3 : 2;
  const template = satellite ? SATELLITE_TILE_TEMPLATE : STREET_TILE_TEMPLATE;
  const count = 2 ** zoom;
  const radians = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI / 180;
  const x = (longitude + 180) / 360 * count;
  const y = Math.max(0, Math.min(count, (1 - Math.asinh(Math.tan(radians)) / Math.PI) * count / 2));
  const centerOffset = (columns - 1) / 2;
  const left = Math.floor(x - centerOffset);
  const top = Math.max(0, Math.min(count - columns, Math.floor(y - centerOffset)));
  const tiles = Array.from({ length: columns * columns }, (_, index) => {
    const column = (left + index % columns + count) % count;
    const row = top + Math.floor(index / columns);
    return template.replace('{z}', String(zoom)).replace('{y}', String(row)).replace('{x}', String(column));
  });
  return { tiles, satellite, columns, offsetX: (left - x) * 100 / columns, offsetY: (top - y) * 100 / columns };
}
