import type { LocalLocationRepository } from '../api/LocalLocationRepository';

type Detail = Awaited<ReturnType<LocalLocationRepository['detail']>>;
type Entry = {
  expiresAt: number;
  detail?: Detail;
  pending?: Promise<Detail>;
  controller?: AbortController;
};

// Keep the current record and its nearest neighbors in this view for a short time.
// Every entry comes from the release-pinned endpoint and stays in memory.
export function createRecordDetailPrefetch(repository: LocalLocationRepository) {
  const entries = new Map<string, Entry>();
  let scope: string | undefined;
  let warmGeneration = 0;
  let cancelIdle: (() => void) | undefined;
  const freshnessMs = 30_000;

  function remove(id: string) {
    entries.get(id)?.controller?.abort();
    entries.delete(id);
  }

  function clear() {
    warmGeneration++;
    cancelIdle?.();
    for (const id of entries.keys()) remove(id);
  }

  function useScope(nextScope: string | undefined) {
    if (nextScope === scope) return;
    clear();
    scope = nextScope;
  }

  function read(id: string) {
    const entry = entries.get(id);
    if (entry && entry.expiresAt > Date.now()) return entry;
    if (entry) remove(id);
  }

  function remember(id: string, detail: Detail) {
    if (!read(id)) rememberLoaded(id, detail);
  }

  function load(releaseId: string, id: string): Promise<Detail> {
    const existing = read(id);
    if (existing?.detail) return Promise.resolve(existing.detail);
    if (existing?.pending) return existing.pending;
    const controller = new AbortController();
    const pending = repository.detail(id, 'official', controller.signal, releaseId, 'low');
    const entry = { pending, controller, expiresAt: Date.now() + freshnessMs };
    entries.set(id, entry);
    void pending.then(detail => {
      if (entries.get(id) === entry) rememberLoaded(id, detail);
    }, () => {
      if (entries.get(id) === entry) entries.delete(id);
    });
    return pending;
  }

  function warm(releaseId: string, activeId: string, neighbors: readonly string[]) {
    const generation = ++warmGeneration;
    cancelIdle?.();
    if (document.visibilityState === 'hidden') return;
    const wanted = new Set([activeId, ...neighbors]);
    for (const id of entries.keys()) if (!wanted.has(id)) remove(id);
    const queue = [...wanted].filter(id => id !== activeId && !read(id)?.detail);
    function schedule() {
      if (generation !== warmGeneration || !queue.length || document.visibilityState === 'hidden') return;
      function next() {
        cancelIdle = undefined;
        const id = queue.shift();
        if (id && generation === warmGeneration) void load(releaseId, id).then(schedule, schedule);
      }
      if ('requestIdleCallback' in window) {
        const handle = window.requestIdleCallback(next, { timeout: 750 });
        cancelIdle = () => window.cancelIdleCallback(handle);
      } else {
        const handle = setTimeout(next, 80);
        cancelIdle = () => clearTimeout(handle);
      }
    }
    schedule();
  }

  function rememberLoaded(id: string, detail: Detail) {
    entries.set(id, { detail, expiresAt: Date.now() + freshnessMs });
  }

  return { useScope, clear, read, remember, warm, load };
}
