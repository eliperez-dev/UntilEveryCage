import { describe, expect, it } from 'vitest';
import { DEFAULT_MAP_DISPLAY_SETTINGS, mergeMapDisplaySettings, readMapDisplaySettings, saveMapDisplaySettings } from '../../src/design-lab/components/mapDisplaySettings';
import { DEFAULT_FACILITY_PIN_SCALE } from '../../src/design-lab/components/facilityPinScale';
import { DEFAULT_CLUSTER_MAX_ZOOM } from '../../src/design-lab/components/realPreviewMapLayers';
describe('map display settings requests', () => {
  it('updates legacy defaults while preserving custom and newly chosen values', () => {
    localStorage.setItem('uec-map-display-settings', JSON.stringify({ pinScale: .96, clusterViewportCount: 1000, clusterMaxZoom: 11 }));
    expect(readMapDisplaySettings()).toMatchObject({ pinScale: .90, clusterViewportCount: 200, clusterMaxZoom: 11 });
    saveMapDisplaySettings({ pinScale: .96, clusterViewportCount: 1000 });
    expect(readMapDisplaySettings()).toMatchObject({ pinScale: .96, clusterViewportCount: 1000 });
    localStorage.setItem('uec-map-display-settings', JSON.stringify({ pinScale: 1.2, clusterViewportCount: 0 }));
    expect(readMapDisplaySettings()).toMatchObject({ pinScale: 1.2, clusterViewportCount: 0 });
    localStorage.setItem('uec-map-display-settings', JSON.stringify({ defaultsVersion: 2, pinScale: .82, clusterViewportCount: 200 }));
    expect(readMapDisplaySettings()).toMatchObject({ pinScale: .90, clusterViewportCount: 200 });
    localStorage.setItem('uec-map-display-settings', JSON.stringify({ defaultsVersion: 2, pinScale: .96, clusterViewportCount: 1000 }));
    expect(readMapDisplaySettings()).toMatchObject({ pinScale: .96, clusterViewportCount: 1000 });
    saveMapDisplaySettings({ pinScale: .82 });
    expect(readMapDisplaySettings().pinScale).toBe(.82);
    localStorage.clear();
  });
  it('shares initial defaults with the renderer and changes only explicitly supplied values', () => {
    expect(DEFAULT_MAP_DISPLAY_SETTINGS).toEqual({ clusterMode: 'auto', pinScale: DEFAULT_FACILITY_PIN_SCALE, clusterMaxZoom: DEFAULT_CLUSTER_MAX_ZOOM, clusterStartCount: 3000, clusterViewportCount: 200 });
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
