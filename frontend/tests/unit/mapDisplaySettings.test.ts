import { describe, expect, it } from 'vitest';
import { DEFAULT_MAP_DISPLAY_SETTINGS, mergeMapDisplaySettings } from '../../src/design-lab/components/mapDisplaySettings';
import { DEFAULT_FACILITY_PIN_SCALE } from '../../src/design-lab/components/facilityPinScale';
import { DEFAULT_CLUSTER_MAX_ZOOM } from '../../src/design-lab/components/realPreviewMapLayers';
describe('map display settings requests', () => {
  it('shares initial defaults with the renderer and changes only explicitly supplied values', () => {
    expect(DEFAULT_MAP_DISPLAY_SETTINGS).toEqual({ clusterMode: 'auto', pinScale: DEFAULT_FACILITY_PIN_SCALE, clusterMaxZoom: DEFAULT_CLUSTER_MAX_ZOOM, clusterStartCount: 3000, clusterViewportCount: 1000 });
    expect(mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, { clusterMaxZoom: 11.5 })).toEqual({ ...DEFAULT_MAP_DISPLAY_SETTINGS, clusterMaxZoom: 11.5 });
  });
  it('clamps sizes, preserves values for malformed patches and accepts all three cluster states', () => {
    expect(mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, { pinScale: 9, clusterMaxZoom: -1, clusterStartCount: 100_000 })).toEqual({ ...DEFAULT_MAP_DISPLAY_SETTINGS, pinScale: 1.6, clusterMaxZoom: 4, clusterStartCount: 10_000 });
    expect(mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, { pinScale: NaN, clusterMaxZoom: Infinity, clusterMode: 'maybe' } as any)).toEqual(DEFAULT_MAP_DISPLAY_SETTINGS);
    expect(mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, { clusterViewportCount: -1 }).clusterViewportCount).toBe(0);
    expect(mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, { clusterViewportCount: 99999 }).clusterViewportCount).toBe(3000);
    for (const clusterMode of ['auto', 'on', 'off'] as const) expect(mergeMapDisplaySettings(DEFAULT_MAP_DISPLAY_SETTINGS, { clusterMode }).clusterMode).toBe(clusterMode);
  });
});
