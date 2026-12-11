// Disabled while we reconsider map onboarding. Keep the implementation for later.
export const MAP_TIPS_ENABLED = false;

export const mapTips = {
  search: 'Try searching for “slaughterhouses in Ohio”.',
  pin: 'Select a pin for a quick summary.',
  filters: 'Narrow results by activity, country, or source.',
  'result-location': 'Show this facility on the map.',
  'record-preview': 'Preview this record without leaving the map.',
  'full-record': 'Open the full record for sources and details.',
  legend: 'Open the legend to see what the pin colors mean.',
} as const;

export type MapTipId = keyof typeof mapTips;
export const mapTipsStorageKey = 'uec.mapTips.completed';

export function readMapTips(): Set<MapTipId> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(mapTipsStorageKey) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id): id is MapTipId =>
      typeof id === 'string' && Object.hasOwn(mapTips, id)) : []);
  } catch {
    return new Set();
  }
}

export function completeMapTip(id: MapTipId, completed: ReadonlySet<MapTipId>): Set<MapTipId> {
  const next = new Set([...readMapTips(), ...completed, id]);
  try { localStorage.setItem(mapTipsStorageKey, JSON.stringify([...next])); }
  catch { /* Keep the preference in memory when storage is unavailable. */ }
  return next;
}

export function resetMapTips(): Set<MapTipId> {
  try { localStorage.removeItem(mapTipsStorageKey); }
  catch { /* Reset the in-memory preference when storage is unavailable. */ }
  return new Set();
}
