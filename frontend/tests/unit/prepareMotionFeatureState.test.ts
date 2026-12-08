import { describe, expect, it, vi } from 'vitest';
import { prepareMotionFeatureState } from '../../src/map/prepareMotionFeatureState';

describe('prepaint feature-state preparation', () => {
  it('updates only location attributes without repainting the map or advancing camera tasks', () => {
    const context = {}, prepare = vi.fn(), base = vi.fn();
    const map = {
      style: { tileManagers: { locations: { prepare }, base: { prepare: base } } },
      redraw: vi.fn(), _render: vi.fn(), _renderTaskQueue: { run: vi.fn() },
      painter: { context, render: vi.fn() },
    };
    prepareMotionFeatureState(map as any);
    expect(prepare).toHaveBeenCalledOnce(); expect(prepare).toHaveBeenCalledWith(context);
    expect(base).not.toHaveBeenCalled(); expect(map.painter.render).not.toHaveBeenCalled();
    expect(map.redraw).not.toHaveBeenCalled(); expect(map._render).not.toHaveBeenCalled(); expect(map._renderTaskQueue.run).not.toHaveBeenCalled();
  });
  it('flushes the shared-location source alongside native locations without touching imagery', () => {
    const locations = vi.fn(), stacks = vi.fn(), base = vi.fn(), context = {};
    const map = { style: { tileManagers: { locations: { prepare: locations }, 'public-pin-stacks': { prepare: stacks }, base: { prepare: base } } }, painter: { context } };
    prepareMotionFeatureState(map as any, ['locations', 'public-pin-stacks']);
    expect(locations).toHaveBeenCalledWith(context); expect(stacks).toHaveBeenCalledWith(context);
    expect(base).not.toHaveBeenCalled();
  });
  it('does not start a renderer before the native source exists', () => {
    const map = { redraw: vi.fn() };
    prepareMotionFeatureState(map as any); expect(map.redraw).not.toHaveBeenCalled();
  });
  it('does not prepare a removed renderer', () => {
    const prepare = vi.fn(), map = { style: { tileManagers: { locations: { prepare } } }, redraw: vi.fn() };
    prepareMotionFeatureState(map as any);
    expect(prepare).not.toHaveBeenCalled(); expect(map.redraw).not.toHaveBeenCalled();
  });
});
