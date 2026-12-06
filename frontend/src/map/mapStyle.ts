export type MapStyle = 'automatic' | 'vector' | 'satellite';

const storageKey = 'uec-map-style';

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
