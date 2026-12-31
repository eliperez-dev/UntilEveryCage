import { get } from 'svelte/store';
import { describe, expect, it, vi } from 'vitest';
import { createMapStatus, classifyMapFailure, mapProgressPercent, MapFrameHealth } from '../../src/map/status';

function setup() {
  let now = 0;
  const status = createMapStatus({ now: () => now, autoTick: false });
  status.setReducedMotion(true);
  status.configureAnimation({ marginPercent: 0 });
  return { status, advance: (ms: number) => { now += ms; status.tick(); }, read: () => get(status.notice) };
}

describe('shared map status arbitration', () => {
  it('gives slow warnings the default 35 percent margin and keeps errors immediate', () => {
    let now = 0;
    const status = createMapStatus({ now: () => now, autoTick: false });
    status.setReducedMotion(true);
    status.observe('results', { kind: 'results', context: 'synthetic', state: 'loading' });
    now = 6749; status.tick(); expect(get(status.warningNotice)).toBeNull();
    now = 6750; status.tick(); expect(get(status.warningNotice)?.issue).toBe('slow-results');
    status.warning('failed', 'results-failed'); expect(get(status.warningNotice)?.severity).toBe('error');
    status.destroy();
  });
  it('keeps timed-out searches silent without repeating the same request',()=>{
    const {status,read}=setup();
    const issue=classifyMapFailure({code:'search_timed_out'},'map-data-failed');
    status.observe('matches',{kind:'locations',context:'synthetic',state:'error',issue,retry:vi.fn()});
    expect(read()).toBeNull();
    status.clear('matches');expect(read()).toBeNull();
  });
  it('skips the dataset progress bar for fast checks and shows it for slower checks', () => {
    const { status, advance, read } = setup();
    status.observe('dataset', { kind: 'dataset', context: 'first', state: 'loading' });
    advance(120); expect(read()).toBeNull();
    status.observe('dataset', { kind: 'dataset', context: 'first', state: 'ready' });
    expect(read()).toBeNull();
    status.observe('dataset', { kind: 'dataset', context: 'second', state: 'loading' });
    advance(799); expect(read()).toBeNull();
    advance(1); expect(read()?.task).toBe('dataset');
  });
  it('gives automatic busy retries two seconds before showing a warning', () => {
    const { status, advance } = setup();
    status.observe('results', { kind: 'results', context: 'query', state: 'loading', issue: 'busy' });
    advance(1999); expect(get(status.warningNotice)).toBeNull();
    advance(1); expect(get(status.warningNotice)?.issue).toBe('busy');
    status.observe('results', { kind: 'results', context: 'query', state: 'ready' });
    expect(get(status.warningNotice)).toBeNull();
  });
  it('shows one steady task and its own progress while concurrent tasks change', () => {
    const { status, advance, read } = setup();
    status.observe('feed', { kind: 'locations', context: 'a', state: 'loading' });
    advance(200); expect(read()).toBeNull();
    status.observe('tiles', { kind: 'tiles', context: 'a', state: 'loading', progress: { ready: 2, total: 3 } });
    advance(800); expect(read()?.task).toBe('locations'); expect(mapProgressPercent(read()?.progress)).toBe(0);
    status.observe('details', { kind: 'details', context: 'a', state: 'loading' });
    advance(400); expect(read()?.task).toBe('locations');
    status.clear('feed'); expect(read()?.task).toBe('tiles'); expect(mapProgressPercent(read()?.progress)).toBe(67);
  });
  it('stops its bounded task clock after completion or destruction', () => {
    vi.useFakeTimers();
    const status = createMapStatus();
    try {
      status.observe('feed', { kind: 'locations', context: 'release', state: 'loading' });
      expect(vi.getTimerCount()).toBe(1);
      status.clear('feed'); expect(vi.getTimerCount()).toBe(0);
      status.observe('feed', { kind: 'locations', context: 'release', state: 'loading' });
      status.destroy(); expect(vi.getTimerCount()).toBe(0); expect(get(status.notice)).toBeNull();
    } finally { status.destroy(); vi.useRealTimers(); }
  });
  it('combines concurrent foreground work and removes completed tasks', () => {
    const { status, advance, read } = setup();
    status.observe('feed', { kind: 'locations', context: 'release', state: 'loading' });
    status.observe('tiles', { kind: 'tiles', context: 'view', state: 'loading', progress: { ready: 18, total: 24 } });
    expect(read()).toBeNull(); advance(800);
    expect(read()).toMatchObject({ severity: 'loading', tasks: ['locations', 'tiles'], task: 'locations' });
    expect(read()?.progress).toBeUndefined();
    status.observe('feed', { kind: 'locations', context: 'release', state: 'ready' });
    expect(read()?.tasks).toEqual(['tiles']);
    expect(read()).toMatchObject({ task: 'tiles', progress: { ready: 18, total: 24 } });
    status.clear('tiles'); expect(read()).toBeNull();
  });
  it('lets warnings override loading and restores current work after recovery', () => {
    const { status, advance, read } = setup();
    status.observe('records', { kind: 'results', context: 'query', state: 'loading' });
    status.observe('pins', { kind: 'pins', context: 'query', state: 'loading' });
    advance(5000); expect(read()?.message).toBe('Search results are taking longer than usual.');
    status.clear('records'); expect(read()?.tasks).toEqual(['pins']);
  });
  it('prioritizes errors and keeps equal-ranked warnings stable', () => {
    const { status, read } = setup();
    status.warning('imagery', 'imagery-failed'); status.warning('tiles', 'slow-tiles');
    expect(read()?.id).toBe('imagery');
    status.warning('frames', 'slow-frames'); expect(read()?.id).toBe('imagery');
    status.warning('data', 'results-failed'); expect(read()?.severity).toBe('error');
    status.clear('data'); expect(read()?.id).toBe('imagery');
  });
  it('resets slow timers and stale errors when request context changes', () => {
    const { status, advance, read } = setup();
    status.observe('records', { kind: 'results', context: 'old-query', state: 'loading' }); advance(5000);
    expect(read()?.severity).toBe('warning');
    status.observe('records', { kind: 'results', context: 'new-query', state: 'loading' });
    expect(read()).toBeNull(); advance(800); expect(read()?.severity).toBe('loading');
    status.observe('records', { kind: 'results', context: 'new-query', state: 'error', issue: 'results-failed' });
    status.clear('records'); expect(read()).toBeNull();
  });
  it('measures stalled visible tiles after progress and never warns during movement', () => {
    const { status, advance, read } = setup();
    const tile = { kind: 'tiles' as const, context: 'view', state: 'loading' as const };
    status.observe('tiles', { ...tile, progress: { ready: 1, total: 10 } }); advance(4000);
    expect(read()?.severity).toBe('loading');
    status.observe('tiles', { ...tile, progress: { ready: 2, total: 10 } }); advance(4000);
    expect(read()?.severity).toBe('loading'); advance(4000); expect(read()?.severity).toBe('warning');
    status.observe('tiles', { ...tile, suppressSlow: true }); expect(read()?.severity).toBe('loading');
  });
  it('allows a normal index build and warns only at the separate index threshold', () => {
    const { status, advance, read } = setup();
    status.observe('index', { kind: 'pins', context: 'index', state: 'loading' });
    advance(6700); expect(read()?.severity).toBe('loading');
    advance(8300); expect(read()?.message).toBe('Preparing map pins is taking longer than usual.');
  });
  it('updates retry handlers for new failures and clears state on deactivation', () => {
    const { status, read } = setup(); let retried = '';
    status.observe('request', { kind: 'results', context: 'a', state: 'error', issue: 'results-failed', retry: () => { retried = 'a'; } });
    status.observe('request', { kind: 'results', context: 'b', state: 'error', issue: 'results-failed', retry: () => { retried = 'b'; } });
    read()?.retry?.(); expect(retried).toBe('b');
    status.setActive(false); expect(read()).toBeNull(); status.setActive(true); expect(read()).toBeNull();
  });
  it('does not show an offline error without foreground network work', () => {
    const { status, read } = setup(); status.setOffline(true); expect(read()).toBeNull();
    status.observe('index', { kind: 'pins', context: 'x', state: 'loading' }); expect(read()).toBeNull();
    status.observe('request', { kind: 'results', context: 'x', state: 'loading' }); expect(read()?.id).toBe('offline');
    status.setOffline(false); expect(read()?.severity).not.toBe('error');
  });
  it('classifies safe errors without exposing server payloads', () => {
    expect(classifyMapFailure({ status: 429 }, 'results-failed')).toBe('rate-limited');
    expect(classifyMapFailure({ kind: 'invalid-contract', message: 'private-sentinel' }, 'results-failed')).toBe('verification-failed');
    expect(classifyMapFailure({ kind: 'restricted' }, 'details-failed')).toBe('record-unavailable');
  });
});

it('uses bounded whole percentages and zero for unmeasured stages', () => {
  expect(mapProgressPercent()).toBe(0);
  expect(mapProgressPercent({ ready: 5, total: 0 })).toBe(0);
  expect(mapProgressPercent({ ready: NaN, total: 10 })).toBe(0);
  expect(mapProgressPercent({ ready: 1, total: 3 })).toBe(33);
  expect(mapProgressPercent({ ready: 2, total: 3 })).toBe(67);
  expect(mapProgressPercent({ ready: 10, total: 10 })).toBe(100);
  expect(mapProgressPercent({ ready: 12, total: 10 })).toBe(100);
  expect(mapProgressPercent({ ready: -1, total: 10 })).toBe(0);
});

describe('active-camera frame health', () => {
  it('ignores isolated spikes, detects sustained slow frames and resets cleanly', () => {
    const health = new MapFrameHealth(); health.reset(0); let slow = false;
    for (let at = 16; at <= 3200; at += 16) slow = health.sample(at);
    expect(slow).toBe(false);
    health.sample(3400); expect(health.sample(3416)).toBe(false);
    health.reset(0); for (let at = 80; at <= 2400; at += 80) slow = health.sample(at);
    expect(slow).toBe(false);
    for (let at = 2480; at <= 3200; at += 80) slow = health.sample(at);
    expect(slow).toBe(true);
    health.reset(3000); expect(health.sample(3016)).toBe(false);
  });
});
