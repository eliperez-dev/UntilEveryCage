import { describe, expect, it } from 'vitest';
import { emptyAreaSummary, summarizeMappedArea } from '../../src/features/search/areaSummary';
import type { JsonMapFeature } from '../../src/design-lab/components/jsonMapFallback';

const point = (id: string, category: string, source: string, precision: string, longitude = 10, latitude = 50): JsonMapFeature => ({
  type: 'Feature', id, geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties: { facility_id: id, category_key: category, source_id: source, precision, weight: 1 },
});

describe('complete mapped area summary', () => {
  it('counts distinct mapped facilities across pages and retains the bounds', () => {
    const features = Array.from({ length: 350 }, (_, index) => point(`synthetic-${index}`,
      index < 200 ? 'processing_and_preparation' : 'slaughter', index < 300 ? 'source-a' : 'source-b',
      index % 2 ? 'source_reported' : 'approximate', 10 + index / 1000));
    const summary = summarizeMappedArea({ type: 'FeatureCollection', features: [...features, features[0]!] });
    expect(summary.total).toBe(350);
    expect(summary.bounds).toEqual({ west: 10, east: 10.349, south: 50, north: 50 });
  });
  it('ignores invalid points and clears bounds in unavailable states', () => {
    const summary = summarizeMappedArea({ type: 'FeatureCollection', features: [
      point('valid', 'unknown', 'source-a', 'exact'), point('invalid', 'slaughter', 'source-b', 'exact', NaN),
    ] });
    expect(summary.total).toBe(1);
    for (const status of ['loading', 'error'] as const) expect(emptyAreaSummary(status)).toMatchObject({ status, total: 0, bounds: null });
    expect(summarizeMappedArea({ type: 'FeatureCollection', features: [] })).toMatchObject({ status: 'ready', total: 0, bounds: null });
  });
});
