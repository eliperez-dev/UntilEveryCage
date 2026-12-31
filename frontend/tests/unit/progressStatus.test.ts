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
  tick(800);
  expect(read()).toMatchObject({percent:0,iteration:1});
  status.observe('dataset', { kind:'dataset', context:'private-query-sentinel', state:'ready' });
  tick(1050); expect(read()?.percent).toBe(50);
  tick(1300); expect(read()?.percent).toBe(100);
  tick(1340); expect(read()?.percent).toBe(100);
  tick(1400); expect(read()).toBeNull();
  expect(JSON.stringify(status.diagnostics())).not.toContain('sentinel');
});
it('keeps index phases on one pass and numbers the next actual build', () => {
  const { status, tick, read } = setup();
  status.observe('pin-index', {kind:'pins',context:'projection-a',label:'Checking **index cache**',state:'loading'});
  tick(800); expect(read()).toMatchObject({iteration:1,label:'Checking **index cache**'});
  status.observe('pin-index', {kind:'pins',context:'projection-a',state:'loading'});
  tick(1400); expect(read()).toMatchObject({percent:100,iteration:1,label:'Checking **index cache**'});
  tick(1650); expect(read()).toMatchObject({task:'pins',iteration:1});
  status.observe('pin-index', {kind:'pins',context:'projection-b',state:'loading'});
  tick(2450); expect(read()?.iteration).toBe(2); expect(read()?.percent).toBeLessThan(100);
});
it('lets errors interrupt immediately and cancels on navigation instead of showing success', () => {
  const { status, tick, read } = setup();
  status.observe('dataset', {kind:'dataset',context:'a',state:'loading'}); tick(100);
  status.warning('failed', 'results-failed'); expect(read()?.severity).toBe('error');
  status.setActive(false); tick(5000); expect(read()).toBeNull();
});
it('reduced motion restores immediate measured updates and hides immediately at completion', () => {
  const { status, tick, read } = setup(); status.setReducedMotion(true);
  status.observe('tiles', {kind:'tiles',context:'a',state:'loading',progress:{ready:5,total:10}}); tick(800);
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

it('keeps loading and completion progress running beside an independent warning', () => {
  const { status, tick } = setup();
  status.observe('dataset', {kind:'dataset',context:'a',state:'loading',progress:{ready:0,total:1}});
  tick(800);
  status.warning('imagery', 'imagery-failed');
  expect(get(status.warningNotice)?.issue).toBe('imagery-failed');
  expect(get(status.loadingNotice)?.percent).toBe(0);
  status.observe('dataset', {kind:'dataset',context:'a',state:'ready'});
  tick(1050); expect(get(status.loadingNotice)?.percent).toBe(50);
  tick(1300); expect(get(status.loadingNotice)?.percent).toBe(100);
  tick(1400); expect(get(status.loadingNotice)).toBeNull();
  expect(get(status.warningNotice)?.issue).toBe('imagery-failed');
  status.clear('imagery'); expect(get(status.warningNotice)).toBeNull();
});

it('counts known operations in each batch and resets after the batch settles', () => {
  const { status, tick } = setup(); status.setReducedMotion(true);
  status.observe('results', {kind:'results',context:'a',state:'loading'});
  status.observe('feed', {kind:'locations',context:'a',state:'loading'});
  tick(800); expect(get(status.loadingNotice)).toMatchObject({step:1,total:2});
  status.observe('results', {kind:'results',context:'a',state:'ready'});
  expect(get(status.loadingNotice)).toMatchObject({task:'locations',step:2,total:2});
  status.clear('feed');
  status.observe('results', {kind:'results',context:'b',state:'loading'});
  tick(1600); expect(get(status.loadingNotice)).toMatchObject({step:1,total:1});
});

it('keeps index phase fractions and actual tile zoom through completion', () => {
  const { status, tick } = setup();
  status.observe('pins', {kind:'pins',context:'a',label:'Checking **index cache**',state:'loading'});
  tick(800);
  status.observe('pins', {kind:'pins',context:'a',state:'loading'});
  tick(1400); expect(get(status.loadingNotice)).toMatchObject({step:1,total:2,percent:100});
  tick(1650); expect(get(status.loadingNotice)).toMatchObject({step:2,total:2});
  status.clear('pins');
  status.observe('tiles', {kind:'tiles',context:'view',zoom:11.2,state:'loading',progress:{ready:5,total:10}});
  tick(2450); expect(get(status.loadingNotice)).toMatchObject({zoom:11.2,percent:50});
  status.observe('tiles', {kind:'tiles',context:'view',zoom:11.2,state:'ready'});
  tick(2750); expect(get(status.loadingNotice)).toMatchObject({zoom:11.2,percent:100});
});
