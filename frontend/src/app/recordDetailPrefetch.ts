import type { LocalLocationRepository } from '../api/LocalLocationRepository';

type Detail = Awaited<ReturnType<LocalLocationRepository['detail']>>;
type Entry = {
  expiresAt: number;
  detail?: Detail;
  pending?: Promise<Detail>;
  controller?: AbortController;
};

// Keep the current record and its two neighbors in this view for a short time.
// Every entry comes from the release-pinned endpoint and stays in memory.
export function createRecordDetailPrefetch(repository: LocalLocationRepository) {
  const entries = new Map<string, Entry>();
  let scope: string | undefined;
  const freshnessMs = 30_000;

  function remove(id: string) {
    entries.get(id)?.controller?.abort();
    entries.delete(id);
  }

  function clear() {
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

  function warm(releaseId: string, activeId: string, neighbors: string[]) {
    if (document.visibilityState === 'hidden') return;
    const wanted = new Set([activeId, ...neighbors]);
    for (const id of entries.keys()) if (!wanted.has(id)) remove(id);
    for (const id of wanted) {
      if (id === activeId || read(id)) continue;
      const controller = new AbortController();
      const pending = repository.detail(id, 'official', controller.signal, releaseId);
      const entry = { pending, controller, expiresAt: Date.now() + freshnessMs };
      entries.set(id, entry);
      void pending.then(detail => {
        if (entries.get(id) === entry) rememberLoaded(id, detail);
      }, () => {
        if (entries.get(id) === entry) entries.delete(id);
      });
    }
  }

  function rememberLoaded(id: string, detail: Detail) {
    entries.set(id, { detail, expiresAt: Date.now() + freshnessMs });
  }

  return { useScope, clear, read, remember, warm };
}
