import { describe, expect, it, vi } from 'vitest';
import { addCoarseAreaLayers, coarseAreaBounds, coarseAreaCenter, COARSE_FILL, COARSE_OUTLINE, type CoarseBoundary } from '../../src/features/locations/coarseArea';

describe('coarse administrative display geometry', () => {
  it('centres a boundary instead of following a city reference near its edge, without changing that source point', () => {
    const boundary: CoarseBoundary = { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]] };
    const source: [number, number] = [.1, .1];
    expect(coarseAreaCenter(boundary, source)).toEqual([2, 2]);
    expect(source).toEqual([.1, .1]);
    expect(coarseAreaBounds(boundary)).toEqual([[0, 0], [4, 4]]);
  });
  it('keeps a concave shape anchor inside its land area when the centroid falls outside', () => {
    const boundary: CoarseBoundary = { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 1], [1, 1], [1, 3], [4, 3], [4, 4], [0, 4], [0, 0]]] };
    const [x, y] = coarseAreaCenter(boundary, [.1, .1]);
    expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(4);
    expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(4);
    expect(x < 1 || y < 1 || y > 3).toBe(true);
  });
  it('avoids holes and anchors disconnected municipalities in their largest component', () => {
    const outer = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
    const hole = [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]];
    const point = coarseAreaCenter({ type: 'Polygon', coordinates: [outer, hole] }, [.1, .1]);
    expect(point[0] < 1 || point[0] > 3 || point[1] < 1 || point[1] > 3).toBe(true);
    const island: CoarseBoundary = { type: 'MultiPolygon', coordinates: [[outer], [[[10, 10], [11, 10], [11, 11], [10, 11], [10, 10]]]] };
    expect(coarseAreaCenter(island, [10.2, 10.2])).toEqual([2, 2]);
    expect(coarseAreaBounds(island)).toEqual([[0, 0], [11, 11]]);
  });
  it('uses approximation red and a bolder boundary below ordinary and shared pins', () => {
    const addLayer = vi.fn();
    addCoarseAreaLayers({ getStyle: () => ({ layers: [{ id: 'base' }, { id: 'clusters', source: 'locations' }, { id: 'pins', source: 'locations' }, { id: 'shared', source: 'public-pin-stacks' }] }), addLayer } as never, 'area');
    expect(addLayer.mock.calls[0]).toEqual([expect.objectContaining({ type: 'fill', paint: { 'fill-color': COARSE_FILL, 'fill-opacity': .16 } }), 'clusters']);
    expect(addLayer.mock.calls[1]).toEqual([expect.objectContaining({ type: 'line', paint: { 'line-color': COARSE_OUTLINE, 'line-opacity': .92, 'line-width': 3 } }), 'clusters']);
  });
});
