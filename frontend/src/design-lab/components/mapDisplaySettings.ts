import type { MapDisplaySettings } from '../contract';
import { DEFAULT_FACILITY_PIN_SCALE } from './facilityPinScale';
import { DEFAULT_CLUSTER_MAX_ZOOM } from './realPreviewMapLayers';
import { CLUSTERING_POPULATION_THRESHOLD, MAX_CLUSTER_START_COUNT } from './mapWorkspace';

export const DEFAULT_MAP_DISPLAY_SETTINGS: MapDisplaySettings = Object.freeze({
  clusterMode: 'auto', clusterMaxZoom: DEFAULT_CLUSTER_MAX_ZOOM,
  clusterStartCount: CLUSTERING_POPULATION_THRESHOLD, pinScale: DEFAULT_FACILITY_PIN_SCALE,
});

/** Accept partial UI requests, retaining current values for malformed input. */
export function mergeMapDisplaySettings(current: MapDisplaySettings, patch: Partial<MapDisplaySettings>): MapDisplaySettings {
  const bounded = (value: unknown, fallback: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  return {
    clusterMode: patch.clusterMode === 'auto' || patch.clusterMode === 'on' || patch.clusterMode === 'off' ? patch.clusterMode : current.clusterMode,
    clusterMaxZoom: bounded(patch.clusterMaxZoom, current.clusterMaxZoom, 4, 14),
    clusterStartCount: Math.round(bounded(patch.clusterStartCount, current.clusterStartCount, 1, MAX_CLUSTER_START_COUNT)),
    pinScale: bounded(patch.pinScale, current.pinScale, 0.6, 1.6),
  };
}
