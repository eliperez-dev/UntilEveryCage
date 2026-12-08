import { describe, expect, it } from 'vitest';
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { nativeCheckpointScene, validCheckpointRequest } from '../../src/map/nativeClusterCheckpoint';
import { matchNativeClusterLineage } from '../../src/map/nativeClusterLineage';
import { exportClusterIndex } from '../../src/map/clusterIndexCodec';

const data: GeoJSON.FeatureCollection<GeoJSON.Point> = { type: 'FeatureCollection', features: Array.from({ length: 400 }, (_, i) => ({
  type: 'Feature', id: `synthetic-${i}`, properties: { key: `synthetic-${i}`, weight: 1, category_key: 'slaughter', privateExtra: 'private-sentinel' },
  geometry: { type: 'Point', coordinates: [-122 + i % 20 * .02, 37 + Math.floor(i / 20) * .02] },
})) };
const options = { cluster: true, updateable: true, clusterOptions: { maxZoom: 9, radius: 50 } };
const bounds: [number, number, number, number] = [-124, 35, -120, 39];

describe('intermediate native cluster scenes', () => {
  it('reads exact levels from the existing tree without mutating or copying private source properties', () => {
    const index = new GeoJSONVT(data, options), before = exportClusterIndex(index);
    for (const zoom of [3, 6, 9, 12]) {
      const expected = (index as any).tileIndex.getClusters(bounds, zoom);
      const scene = nativeCheckpointScene(index, { bounds, zoom, limit: 1200 })!;
      expect(scene.map(node => node.key).sort()).toEqual(expected.map((feature: any) =>
        feature.properties.cluster ? `c:${feature.properties.cluster_id}` : `p:${feature.properties.key}`).sort());
      for (const node of scene) {
        const match = expected.find((feature: any) => (feature.properties.cluster ? `c:${feature.properties.cluster_id}` : `p:${feature.properties.key}`) === node.key);
        expect(node.coordinates[0]).toBeCloseTo(match.geometry.coordinates[0], 7);
        expect(node.coordinates[1]).toBeCloseTo(match.geometry.coordinates[1], 7);
        for (const parent of node.ancestors)
          expect(matchNativeClusterLineage(index, { parents: [parent], targets: [node.key] })).toEqual([[parent, node.key]]);
      }
      expect(JSON.stringify(scene)).not.toContain('private-sentinel');
    }
    expect(exportClusterIndex(index)).toEqual(before);
  });
  it('collapses an exact shared location into its existing count badge after the cutoff', () => {
    const shared = new GeoJSONVT({ type: 'FeatureCollection', features: Array.from({ length: 8 }, (_, i) => ({
      type: 'Feature', id: `shared-${i}`, properties: { key: `shared-${i}`, __uecSharedPointKey: 'shared-0', weight: 1 },
      geometry: { type: 'Point', coordinates: [5, 45] },
    })) }, options);
    const scene = nativeCheckpointScene(shared, { bounds: [4, 44, 6, 46], zoom: 12, limit: 1 })!;
    expect(scene).toHaveLength(1);
    expect(scene[0]).toMatchObject({ key: 'p:shared-0', kind: 'shared', properties: { count: 8, sharedPointKey: 'shared-0' } });
    expect(scene[0]!.ancestors.length).toBeGreaterThan(0);
  });
  it('covers wrapped viewports once and skips oversized scenes instead of truncating them', () => {
    const index = new GeoJSONVT({ type: 'FeatureCollection', features: [179, -179, 0].map((lon, i) => ({
      type: 'Feature', id: i, properties: { key: `dateline-${i}` }, geometry: { type: 'Point', coordinates: [lon, 0] },
    })) }, options);
    expect(nativeCheckpointScene(index, { bounds: [170, -10, 190, 10], zoom: 12, limit: 2 })!.map(node => node.key).sort())
      .toEqual(['p:dateline-0', 'p:dateline-1']);
    expect(nativeCheckpointScene(index, { bounds: [-540, -80, 540, 80], zoom: 12, limit: 2 })).toBeNull();
    expect(validCheckpointRequest({ bounds, zoom: Infinity, limit: 1 })).toBe(false);
    expect(validCheckpointRequest({ bounds, zoom: 3, limit: 2001 })).toBe(false);
  });
});
