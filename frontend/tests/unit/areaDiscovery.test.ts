import { describe, expect, it } from 'vitest';
import { DEFAULT_LAB_STATE } from '../../src/design-lab/contract';
import { encodeLabHash, reduceLabState } from '../../src/design-lab/state';
import { emptyAreaSummary, summarizeMappedArea } from '../../src/features/search/areaSummary';
import { publicSearchFilters } from '../../src/features/search/powerSearch';
import type { JsonMapFeature } from '../../src/design-lab/components/jsonMapFallback';

const point = (id: string, category: string, source: string, precision: string, longitude = 10, latitude = 50): JsonMapFeature => ({
  type: 'Feature', id, geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties: { facility_id: id, category_key: category, source_id: source, precision, weight: 1 },
});

describe('complete mapped area summary', () => {
  it('counts all distinct facilities across pages and makes display categories add up once', () => {
    const features = Array.from({ length: 350 }, (_, index) => point(`synthetic-${index}`,
      index < 200 ? 'processing_and_preparation' : 'slaughter', index < 300 ? 'source-a' : 'source-b',
      index % 2 ? 'source_reported' : 'approximate', 10 + index / 1000));
    const summary = summarizeMappedArea({ type: 'FeatureCollection', features: [...features, features[0]!] });
    expect(summary.total).toBe(350);
    expect(summary.categories.reduce((sum, item) => sum + item.count, 0)).toBe(350);
    expect(summary.categories.find(item => item.key === 'processing_and_preparation')?.count).toBe(200);
    expect(summary.sourceCount).toBe(2);
    expect(summary.sourceReportedCount).toBe(175);
    expect(summary.approximateCount).toBe(175);
    expect(summary.bounds).toEqual({ west: 10, east: 10.349, south: 50, north: 50 });
  });
  it('does not invent animal totals or retain stale counts in unavailable states', () => {
    const summary = summarizeMappedArea({ type: 'FeatureCollection', features: [
      point('valid', 'unknown', 'source-a', 'exact'), point('invalid', 'slaughter', 'source-b', 'exact', NaN),
    ] });
    expect(summary.total).toBe(1);
    expect(summary.categories.find(item => item.key === 'unclassified')?.count).toBe(1);
    expect(summary).not.toHaveProperty('animals');
    for (const status of ['loading', 'error'] as const) expect(emptyAreaSummary(status)).toMatchObject({ status, total: 0, bounds: null, sourceCount: 0 });
    expect(summarizeMappedArea({ type: 'FeatureCollection', features: [] })).toMatchObject({ status: 'ready', total: 0, bounds: null });
  });
});

describe('explicit area search', () => {
  it('closes the workspace and clears its area without moving the map', () => {
    const before = { ...DEFAULT_LAB_STATE, query: 'synthetic evidence', selectedId: 'synthetic-id', listOpen: true };
    const radius = { kind: 'radius' as const, label: 'Sample city', latitude: 39.12512, longitude: -95.74883, radiusKm: 25 };
    const scoped = reduceLabState(before, { type: 'scope', value: radius });
    expect(publicSearchFilters(scoped)).toMatchObject({ q: before.query, latitude: radius.latitude, longitude: radius.longitude, radius_km: 25 });
    expect(encodeLabHash(scoped, false, true)).not.toMatch(/evidence|radius|95\.74883/);
    expect(reduceLabState(scoped, { type: 'explore-map' })).toMatchObject({
      viewport: before.viewport, query: before.query, searchScope: null, selectedId: null, listOpen: false,
    });
  });
  it('opens results for every query and nonempty spatial search while preserving the active selection when requested', () => {
    const selected = { ...DEFAULT_LAB_STATE, selectedId: 'synthetic-selected' };
    expect(reduceLabState(DEFAULT_LAB_STATE, { type: 'query', value: 'synthetic' }).listOpen).toBe(true);
    const scope = { kind: 'area' as const, bounds: { west: 1, east: 2, south: 3, north: 4 } };
    const scoped = reduceLabState(selected, { type: 'scope', value: scope, preserveWorkspace: true });
    expect(scoped).toMatchObject({ searchScope: scope, selectedId: 'synthetic-selected', listOpen: true });
    expect(reduceLabState(DEFAULT_LAB_STATE, { type: 'scope', value: null, preserveWorkspace: true }).listOpen).toBe(false);
  });
});
