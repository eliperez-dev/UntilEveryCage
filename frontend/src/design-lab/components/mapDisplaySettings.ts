import type { MapDisplaySettings } from '../contract';
import { DEFAULT_FACILITY_PIN_SCALE } from './facilityPinScale';
import { DEFAULT_CLUSTER_MAX_ZOOM } from './realPreviewMapLayers';
import { CLUSTERING_POPULATION_THRESHOLD, MAX_CLUSTER_START_COUNT } from './mapWorkspace';

export const DEFAULT_MAP_DISPLAY_SETTINGS: MapDisplaySettings = Object.freeze({
  clusterMode: 'auto', clusterMaxZoom: DEFAULT_CLUSTER_MAX_ZOOM,
  clusterStartCount: CLUSTERING_POPULATION_THRESHOLD, clusterViewportCount: 200, pinScale: DEFAULT_FACILITY_PIN_SCALE,
});

const displaySettingsKey = 'uec-map-display-settings';

export function readMapDisplaySettings(): MapDisplaySettings {
  try {
    const stored = JSON.parse(localStorage.getItem(displaySettingsKey) ?? 'null');
    if (stored && typeof stored === 'object') {
      // Older clients persisted untouched defaults along with custom choices.
      if (!stored.defaultsVersion || stored.defaultsVersion < 2) {
        if (stored.pinScale === .96) stored.pinScale = DEFAULT_FACILITY_PIN_SCALE;
        if (stored.clusterViewportCount === 1000) stored.clusterViewportCount = DEFAULT_MAP_DISPLAY_SETTINGS.clusterViewportCount;
      }
      if ((stored.defaultsVersion ?? 0) < 3 && stored.pinScale === .82) stored.pinScale = DEFAULT_FACILITY_PIN_SCALE;
      return mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, stored);
    }
  } catch { /* Preferences may be blocked or malformed. */ }
  return DEFAULT_MAP_DISPLAY_SETTINGS;
}

export function saveMapDisplaySettings(patch: Partial<MapDisplaySettings>): void {
  try { localStorage.setItem(displaySettingsKey, JSON.stringify({ ...mergeMapDisplaySettings(readMapDisplaySettings(), patch), defaultsVersion: 3 })); }
  catch { /* This tab can still use the chosen settings. */ }
}

/** Accept partial UI requests, retaining current values for malformed input. */
export function mergeMapDisplaySettings(current: MapDisplaySettings, patch: Partial<MapDisplaySettings>): MapDisplaySettings {
  const bounded = (value: unknown, fallback: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  return {
    clusterMode: patch.clusterMode === 'auto' || patch.clusterMode === 'on' || patch.clusterMode === 'off' ? patch.clusterMode : current.clusterMode,
    clusterMaxZoom: bounded(patch.clusterMaxZoom, current.clusterMaxZoom, 4, 14),
    clusterStartCount: Math.round(bounded(patch.clusterStartCount, current.clusterStartCount, 1, MAX_CLUSTER_START_COUNT)),
    clusterViewportCount: Math.round(bounded(patch.clusterViewportCount, current.clusterViewportCount, 0, 3000)),
    pinScale: bounded(patch.pinScale, current.pinScale, 0.6, 1.6),
  };
}
