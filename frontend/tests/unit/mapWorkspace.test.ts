import { describe, expect, it, vi } from 'vitest';
import { CLUSTERING_POPULATION_THRESHOLD, clusterFilteredPopulation, maskPublicMapMatches, representedMappedCount, resizeWorkspaceMap } from '../../src/design-lab/components/mapWorkspace';
import type { JsonMapCollection } from '../../src/design-lab/components/jsonMapFallback';

const feature = (id: string, weight = 1) => ({
  type: 'Feature' as const,
  id,
  geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] },
  properties: { facility_id: id, weight },
});
const collection = (...features: ReturnType<typeof feature>[]): JsonMapCollection => ({ type: 'FeatureCollection', features });

describe('map workspace population', () => {
  it('uses the complete filtered represented population, including weighted references', () => {
    expect(CLUSTERING_POPULATION_THRESHOLD).toBe(3000);
    const below = collection(feature('reference', 2998), feature('coordinate'));
    expect(representedMappedCount(below)).toBe(2999);
    expect(clusterFilteredPopulation(representedMappedCount(below))).toBe(false);
    const threshold = collection(feature('reference', 2999), feature('coordinate'));
    expect(clusterFilteredPopulation(representedMappedCount(threshold))).toBe(true);
    expect(clusterFilteredPopulation(0)).toBe(false);
  });

  it('retains explicit debug choices on either side of the automatic threshold', () => {
    expect(clusterFilteredPopulation(1, true)).toBe(true);
    expect(clusterFilteredPopulation(4000, false)).toBe(false);
    expect(clusterFilteredPopulation(50, null, 50)).toBe(true);
    expect(clusterFilteredPopulation(50, null, 51)).toBe(false);
  });

  it('uses every matching mapped ID rather than the loaded result page', () => {
    const full = collection(...Array.from({ length: 350 }, (_, index) => feature(`unit-${index}`)));
    const matches = new Set(['unit-1', 'unit-150', 'unit-349']);
    const filtered = maskPublicMapMatches(full, matches, 'ready');
    expect(filtered.features.map(item => item.id)).toEqual(['unit-1', 'unit-150', 'unit-349']);
    expect(full.features).toHaveLength(350);
    expect(maskPublicMapMatches(full, null, 'idle')).toBe(full);
    expect(maskPublicMapMatches(full, new Set(), 'ready').features).toHaveLength(0);
  });

  it('never falls back to all pins while a matching request loads or fails', () => {
    const full = collection(feature('previous-match'));
    for (const status of ['loading', 'error'] as const) {
      expect(maskPublicMapMatches(full, null, status).features).toHaveLength(0);
      expect(maskPublicMapMatches(full, new Set(['previous-match']), status).features).toHaveLength(0);
    }
  });
});

describe('map workspace resize', () => {
  it('retains popup space when an explicitly focused map resizes', () => {
    const map = { resize: vi.fn(), jumpTo: vi.fn(), easeTo: vi.fn() };
    resizeWorkspaceMap(map, [0, 51], false, [0, 110]);
    expect(map.easeTo).toHaveBeenCalledWith({ center: [0, 51], offset: [0, 110], duration: 0 });
    expect(map.jumpTo).not.toHaveBeenCalled();
  });
  it('resizes during a flight and after deselection without replacing the camera or touching sources', () => {
    const map = { resize: vi.fn(), jumpTo: vi.fn(), getSource: vi.fn(), addSource: vi.fn() };
    resizeWorkspaceMap(map, [0, 51], true);
    resizeWorkspaceMap(map, null, false);
    expect(map.resize).toHaveBeenCalledTimes(2);
    expect(map.jumpTo).not.toHaveBeenCalled();
    expect(map.getSource).not.toHaveBeenCalled();
    expect(map.addSource).not.toHaveBeenCalled();
  });

  it('keeps an explicitly selected pin centered after its flight has finished', () => {
    const map = { resize: vi.fn(), jumpTo: vi.fn() };
    resizeWorkspaceMap(map, [0, 51], false);
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [0, 51] });
  });
});
