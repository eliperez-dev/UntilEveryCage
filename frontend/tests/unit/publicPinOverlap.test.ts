import { describe, expect, it } from 'vitest';
import { coordinateKey, createPublicOverlapIndex, overlapPanelFrame, publicOverlapMember, withSharedPointKeys } from '../../src/design-lab/components/publicPinOverlap';
import { GeoJSONVT, type Supercluster } from '@maplibre/geojson-vt';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { addRealPreviewMapLayers } from '../../src/design-lab/components/realPreviewMapLayers';
import type { JsonMapCollection, JsonMapFeature } from '../../src/design-lab/components/jsonMapFallback';

const point = (n: number, coordinates: [number, number] = [12, 34], precision = 'source_reported'): JsonMapFeature => ({
  type: 'Feature', id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  geometry: { type: 'Point', coordinates },
  properties: { key: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, weight: 1, precision, kind: precision === 'approximate' ? 'reference' : 'source-coordinate' },
});
const collection = (...features: JsonMapFeature[]): JsonMapCollection => ({ type: 'FeatureCollection', features });

describe('public pin overlaps', () => {
  it('retains a shared location pin at every clustered zoom, but joins other locations in geographic bubbles', () => {
    let source: any;
    const layers: any[] = [];
    addRealPreviewMapLayers({ getSource: () => undefined, addSource: (id: string, value: any) => { if (id === 'locations') source = value; }, addLayer: (layer: any) => layers.push(layer) } as any, collection());
    const expressions = Object.entries(source.clusterProperties).map(([key, spec]: any) => {
      const [op, map] = spec;
      const compile = (value: any) => {
        const result = createExpression(value, 'test');
        expect(result.result).toBe('success');
        if (result.result !== 'success') throw Error('Invalid cluster expression');
        return result.value;
      };
      return { key, map: compile(map), reduce: compile(typeof op === 'string' ? [op, ['accumulated'], ['get', key]] : op) };
    });
    const clusterOptions = { minZoom: 0, maxZoom: 8, extent: 8192, radius: 800, nodeSize: 64,
      map: (properties: any) => Object.fromEntries(expressions.map(e => [e.key, e.map.evaluate({zoom: 0}, {properties})])),
      reduce: (acc: any, properties: any) => { for (const e of expressions) acc[e.key] = e.reduce.evaluate({zoom: 0, accumulated: acc[e.key]}, {properties}); },
    };
    const first = point(1), second = point(2, [12, 34], 'locality_reference_coarse');
    const original = collection(first, second);
    const prepared = withSharedPointKeys(original);
    expect(original.features.every(f => !('__uecSharedPointKey' in f.properties))).toBe(true);
    expect(prepared.features.map(f => f.id)).toEqual(original.features.map(f => f.id));
    const hierarchy = (data: JsonMapCollection) => (new GeoJSONVT(data as GeoJSON.FeatureCollection<GeoJSON.Point>, {
      cluster: true, extent: 8192, buffer: 128, clusterOptions,
    }) as unknown as {tileIndex: Supercluster}).tileIndex;
    const alone = hierarchy(prepared);
    for (let z = 0; z <= 8; z++) {
      const marks = alone.getClusters([-180,-90,180,90], z);
      expect(marks).toHaveLength(1);
      expect(marks[0]!.properties).toMatchObject({sharedPointKey: first.id, representedCount: 2});
    }
    for (const extra of [point(3, [12.01, 34]), point(3, [12.01, 34], 'locality_reference_coarse')]) {
      const mixed = hierarchy(withSharedPointKeys(collection(first, second, extra)));
      const bubble = mixed.getClusters([-180,-90,180,90], 4)[0]!;
      expect(bubble.properties).toMatchObject({sharedPointKey: '', representedCount: 3});
      expect(mixed.getClusterExpansionZoom(bubble.properties.cluster_id)).toBeGreaterThan(4);
    }
    expect(withSharedPointKeys(collection(first))).toEqual(collection(first));
    expect(layers.find(l => l.id === 'shared-cluster-shadows').layout['icon-image']).toBe('v1-pin-shadow');
    const shadow = layers.find(l => l.id === 'approx-reference-shadows');
    expect(JSON.stringify(shadow.filter)).toContain('locality_reference_coarse');
    expect(layers.indexOf(shadow)).toBeLessThan(layers.findIndex(l => l.id === 'approx-reference-points'));
  });
  it('finds the complete shared-point group from a single rendered member and preserves individual precision', () => {
    const features = Array.from({ length: 81 }, (_, i) => point(i, [12, 34], i % 2 ? 'approximate' : 'source_reported'));
    const index = createPublicOverlapIndex(collection(...features));
    const result = index.group(String(features[75]!.id));
    expect(result).toHaveLength(81);
    expect(new Set(result.map(member => member.feature.properties.precision)).size).toBe(2);
    expect(result[0]!.feature).toBe(features[0]);
  });
  it('does not carry old release/filter membership into a replacement collection', () => {
    const first = point(1), second = point(2);
    const previous = createPublicOverlapIndex(collection(first, second));
    const filtered = createPublicOverlapIndex(collection(second));
    expect(previous.group(String(second.id))).toHaveLength(2);
    expect(filtered.group(String(second.id))).toHaveLength(1);
    expect(filtered.group(String(first.id))).toEqual([]);
  });
  it('has stable deduplicated IDs and excludes clusters, private reference keys, weighted aggregates and invalid coordinates', () => {
    const first = point(1), second = point(2);
    const invalid = [
      { ...point(3), properties: { key: 'a'.repeat(32), weight: 1 } },
      { ...point(4), properties: { ...point(4).properties, cluster_id: 12 } },
      { ...point(5), properties: { ...point(5).properties, kind: 'aggregate' } },
      { ...point(6), properties: { ...point(6).properties, weight: 81 } },
      point(7, [0, 91]), point(8, [181, 0]), point(9, [NaN, 0]),
    ];
    const index = createPublicOverlapIndex(collection(second, ...invalid, first, second));
    expect([...index.byId.keys()]).toHaveLength(2);
    expect(index.group(String(first.id)).map(member => member.id)).toEqual([String(first.id), String(second.id)]);
    for (const feature of invalid) expect(publicOverlapMember(feature)).toBeNull();
  });
  it('supports wrapped world copies without changing real member geometry', () => {
    const feature = point(1, [180, 0]);
    const other = point(2, [-180, 0]);
    const index = createPublicOverlapIndex(collection(feature, other));
    expect(coordinateKey([180, 0])).toBe(coordinateKey([-180, 0]));
    expect(index.group(String(feature.id))).toHaveLength(2);
    const wrapped = { ...feature, geometry: { type: 'Point', coordinates: [540, 0] } };
    const matches = index.group(publicOverlapMember(wrapped, true)!.id);
    expect(matches).toHaveLength(2);
    expect(matches.find(member => member.id === feature.id)?.coordinates).toEqual([180, 0]);
  });
  it('keeps nearby facilities at different points separate', () => {
    const first = point(1, [1, 1]), second = point(2, [1.00001, 1]);
    const index = createPublicOverlapIndex(collection(first, second));
    expect(index.sharedGroups()).toEqual([]);
    expect(index.group(String(first.id)).map(member => member.id)).toEqual([String(first.id)]);
  });
});

describe('overlap panel positioning', () => {
  const bounds = { left: 12, right: 1100, top: 80, bottom: 800 };

  it('places the list beside the pin when there is room', () => {
    expect(overlapPanelFrame(bounds, { x: 550, y: 400 }, 5)).toEqual({
      left: 575, top: 353, width: 304, maxHeight: 382,
    });
    expect(overlapPanelFrame(bounds, { x: 1050, y: 100 }, 5)).toMatchObject({ left: 721, top: 80 });
  });

  it('keeps a long list above the bottom and within a narrow viewport', () => {
    expect(overlapPanelFrame(bounds, { x: 500, y: 790 }, 614)).toMatchObject({ top: 418 });
    expect(overlapPanelFrame({ left: 12, right: 302, top: 80, bottom: 350 }, { x: 200, y: 250 }, 214))
      .toEqual({ left: 12, top: 80, width: 290, maxHeight: 270 });
  });
});
