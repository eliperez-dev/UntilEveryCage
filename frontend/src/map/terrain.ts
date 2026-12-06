/** Public Terrarium elevation tiles. */
export const TERRAIN_SOURCE_ID = 'mapterhorn-terrain';
export const TERRAIN_SOURCE = Object.freeze({
  type: 'raster-dem' as const,
  tiles: Object.freeze(['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp']),
  tileSize: 512,
  encoding: 'terrarium' as const,
  attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
});
export const TERRAIN_EXAGGERATION = 1;

export type TerrainMode = 'disabled' | 'always' | 'automatic';
export const DEFAULT_TERRAIN_MODE: TerrainMode = 'automatic';
const terrainModeKey = 'uec-map-terrain-mode';

export function parseTerrainMode(value: string | null): TerrainMode {
  return value === 'disabled' || value === 'always' ? value : DEFAULT_TERRAIN_MODE;
}

export function readTerrainMode(): TerrainMode {
  try { return parseTerrainMode(localStorage.getItem(terrainModeKey)); }
  catch { return DEFAULT_TERRAIN_MODE; }
}

export function saveTerrainMode(mode: TerrainMode): void {
  try { localStorage.setItem(terrainModeKey, mode); }
  catch { /* The setting still applies in this tab. */ }
}
