export type MapStyle = 'automatic' | 'vector' | 'satellite';

const storageKey = 'uec-map-style';
const satelliteZoomKey = 'uec-map-satellite-zoom';
export const DEFAULT_SATELLITE_ZOOM = 9;

export function readSatelliteZoom(): number {
  try {
    const value = Number(localStorage.getItem(satelliteZoomKey));
    if (Number.isFinite(value) && value >= 4 && value <= 18) return value;
  } catch { /* Preferences may be blocked. */ }
  return DEFAULT_SATELLITE_ZOOM;
}

export function saveSatelliteZoom(zoom: number): void {
  try { localStorage.setItem(satelliteZoomKey, String(zoom)); }
  catch { /* This tab can still use the chosen zoom. */ }
}

export function parseMapStyle(value: string | null): MapStyle | undefined {
  if (value === 'automatic' || value === 'vector' || value === 'satellite') return value;
}

export function readMapStyle(): MapStyle | undefined {
  try { return parseMapStyle(localStorage.getItem(storageKey)); }
  catch { return undefined; }
}

export function saveMapStyle(style: MapStyle): void {
  try { localStorage.setItem(storageKey, style); }
  catch { /* This tab can still use the chosen style. */ }
}
