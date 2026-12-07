import { afterEach, expect, it, vi } from 'vitest';
import { retrySearchBusy } from '../../src/features/search/retrySearchBusy';

afterEach(() => vi.useRealTimers());

it('reports bounded admission recovery and clears the warning after retry', async () => {
  vi.useFakeTimers();
  const request = vi.fn().mockRejectedValueOnce({ code: 'search_busy' }).mockResolvedValueOnce('ready');
  const busy = vi.fn();
  const pending = retrySearchBusy(request, new AbortController().signal, busy);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await pending).toBe('ready');
  expect(busy.mock.calls).toEqual([[true], [false]]);
  expect(request).toHaveBeenCalledTimes(2);
});

it('clears busy status on navigation without sending a stale retry', async () => {
  const controller = new AbortController(), busy = vi.fn();
  const request = vi.fn().mockRejectedValue({ code: 'search_busy' });
  const pending = retrySearchBusy(request, controller.signal, busy);
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await Promise.resolve(); controller.abort(); await rejected;
  expect(busy.mock.calls).toEqual([[true], [false]]);
  expect(request).toHaveBeenCalledTimes(1);
});
