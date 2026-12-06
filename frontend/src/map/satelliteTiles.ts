export const SATELLITE_TILE_TEMPLATE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

/** A two-by-two tile window centered at the published point. */
export function satelliteTileWindow(latitude: number, longitude: number, zoom: number) {
  const count = 2 ** zoom;
  const radians = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI / 180;
  const x = (longitude + 180) / 360 * count;
  const y = Math.max(0, Math.min(count, (1 - Math.asinh(Math.tan(radians)) / Math.PI) * count / 2));
  const left = Math.floor(x - 0.5);
  const top = Math.max(0, Math.min(count - 2, Math.floor(y - 0.5)));
  const tiles = [0, 1, 2, 3].map(index => {
    const column = (left + index % 2 + count) % count;
    const row = top + Math.floor(index / 2);
    return SATELLITE_TILE_TEMPLATE.replace('{z}', String(zoom)).replace('{y}', String(row)).replace('{x}', String(column));
  });
  return { tiles, offsetX: (left - x) * 50, offsetY: (top - y) * 50 };
}
