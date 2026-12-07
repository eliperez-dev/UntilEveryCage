import { describe, expect, it } from 'vitest';
import { ProgressAnimation, DEFAULT_PROGRESS_SETTINGS, configureProgress } from '../../src/map/progressAnimation';

const settings = configureProgress(DEFAULT_PROGRESS_SETTINGS, { expectedMs: { results: 2000 }, marginPercent: 15 });
describe('logical percentage clock', () => {
  it('takes 500 ms from zero to 100 at 200 ticks/second, then holds for 50 ms', () => {
    const animation = new ProgressAnimation();
    animation.loading(1, 'results', 0, 0, 0, settings); expect(animation.present([1], 0, settings)?.percent).toBe(0);
    animation.complete(1, 0, settings);
    expect(animation.present([], 250, settings)?.percent).toBe(50);
    expect(animation.present([], 499, settings)?.percent).toBe(99);
    expect(animation.present([], 500, settings)?.percent).toBe(100);
    expect(animation.present([], 549, settings)?.percent).toBe(100);
    expect(animation.present([], 550, settings)).toBeNull();
  });
  it('smooths measured 50 to 60 at the same rate, and finishes the remaining distance', () => {
    const animation = new ProgressAnimation();
    animation.loading(1, 'tiles', 0, 50, 0, settings); animation.present([1], 0, settings);
    animation.loading(1, 'tiles', 0, 60, 100, settings);
    expect(animation.present([1], 125, settings)?.percent).toBe(55);
    expect(animation.present([1], 150, settings)?.percent).toBe(60);
    animation.complete(1, 150, settings);
    expect(animation.present([], 350, settings)?.percent).toBe(100);
  });
  it('uses measured averages plus margin and never estimates a pending task to 100', () => {
    const animation = new ProgressAnimation();
    animation.loading(1, 'results', 0, undefined, 0, settings);
    animation.present([1], 0, settings);
    expect(animation.present([1], 1150, settings)?.percent).toBe(50);
    expect(animation.present([1], 2300, settings)?.percent).toBe(90);
    expect(animation.present([1], 10000, settings)?.percent).toBe(90);
  });
  it('starts the next task at its independent measured progress after holding the current one', () => {
    const animation = new ProgressAnimation();
    animation.loading(1, 'results', 0, 50, 0, settings); animation.present([1], 0, settings);
    animation.loading(2, 'tiles', 0, 0, 0, settings); animation.complete(1, 0, settings);
    expect(animation.present([2], 250, settings)).toMatchObject({task:'results',percent:100});
    animation.loading(2, 'tiles', 0, 60, 250, settings);
    expect(animation.present([2], 299, settings)?.task).toBe('results');
    expect(animation.present([2], 300, settings)).toMatchObject({task:'tiles',percent:60});
  });
  it('cancels stale jobs, skips unseen completions and lets warnings interrupt completion', () => {
    const animation = new ProgressAnimation();
    animation.loading(1, 'results', 0, undefined, 0, settings); animation.complete(1, 0, settings);
    expect(animation.present([], 1, settings)).toBeNull();
    animation.loading(2, 'results', 0, 30, 0, settings); animation.present([2], 0, settings);
    animation.complete(2, 0, settings); animation.interrupt(); expect(animation.present([], 500, settings)).toBeNull();
    animation.loading(3, 'tiles', 0, 20, 0, settings); animation.present([3], 0, settings);
    animation.cancel(3); expect(animation.present([], 500, settings)).toBeNull();
  });
  it('bounds all debug inputs and keeps only known task durations', () => {
    const value = configureProgress(settings, { tickHz: Infinity, renderHz: 500, holdMs: -1, expectedMs: { results: 999999 } });
    expect(value).toMatchObject({tickHz:200,renderHz:60,holdMs:0,expectedMs:{results:30000}});
  });
});
