import { get } from 'svelte/store';
import { expect, it, vi } from 'vitest';
import { createMapStatus } from '../../src/map/status';

function setup() {
  let at = 0;
  const status = createMapStatus({ now: () => at, autoTick: false });
  status.setReducedMotion(false);
  return { status, tick: (time: number) => { at = time; status.tick(); }, read: () => get(status.notice) };
}
it('finishes at a fixed rate, holds 100 and never exposes private request contexts', () => {
  const { status, tick, read } = setup();
  status.observe('dataset', { kind:'dataset', context:'private-query-sentinel', state:'loading', progress:{ready:0,total:1} });
  expect(read()).toMatchObject({percent:0,iteration:1});
  status.observe('dataset', { kind:'dataset', context:'private-query-sentinel', state:'ready' });
  tick(250); expect(read()?.percent).toBe(50);
  tick(500); expect(read()?.percent).toBe(100);
  tick(540); expect(read()?.percent).toBe(100);
  tick(600); expect(read()).toBeNull();
  expect(JSON.stringify(status.diagnostics())).not.toContain('sentinel');
});
it('keeps index phases on one pass and numbers the next actual build', () => {
  const { status, tick, read } = setup();
  status.observe('pin-index', {kind:'pins',context:'projection-a',label:'Checking **index cache**',state:'loading'});
  tick(400); expect(read()).toMatchObject({iteration:1,label:'Checking **index cache**'});
  status.observe('pin-index', {kind:'pins',context:'projection-a',state:'loading'});
  tick(1000); expect(read()).toMatchObject({percent:100,iteration:1,label:'Checking **index cache**'});
  tick(1100); expect(read()).toMatchObject({task:'pins',iteration:1});
  status.observe('pin-index', {kind:'pins',context:'projection-b',state:'loading'});
  tick(1500); expect(read()?.iteration).toBe(2); expect(read()?.percent).toBeLessThan(100);
});
it('lets errors interrupt immediately and cancels on navigation instead of showing success', () => {
  const { status, tick, read } = setup();
  status.observe('dataset', {kind:'dataset',context:'a',state:'loading'}); tick(100);
  status.warning('failed', 'results-failed'); expect(read()?.severity).toBe('error');
  status.setActive(false); tick(5000); expect(read()).toBeNull();
});
it('reduced motion restores immediate measured updates and hides immediately at completion', () => {
  const { status, tick, read } = setup(); status.setReducedMotion(true);
  status.observe('tiles', {kind:'tiles',context:'a',state:'loading',progress:{ready:5,total:10}}); tick(400);
  expect(read()).toMatchObject({progress:{ready:5,total:10}}); expect(read()?.percent).toBeUndefined();
  status.observe('tiles', {kind:'tiles',context:'a',state:'ready'}); expect(read()).toBeNull();
});
it('does not run a high-frequency timer and stops its display clock while hidden', () => {
  vi.useFakeTimers();
  const status = createMapStatus(); status.setReducedMotion(false);
  try {
    status.observe('dataset', {kind:'dataset',context:'a',state:'loading'});
    expect(vi.getTimerCount()).toBe(1);
    status.setVisible(false); expect(vi.getTimerCount()).toBe(0);
    status.setVisible(true); expect(vi.getTimerCount()).toBe(1);
    status.destroy(); expect(vi.getTimerCount()).toBe(0);
  } finally { status.destroy(); vi.useRealTimers(); }
});
