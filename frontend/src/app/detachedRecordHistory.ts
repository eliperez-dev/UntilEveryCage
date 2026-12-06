const storagePrefix = 'uec-detached-record-history:';
const facilityId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A release's visited IDs live in this browser, with no time-based expiry. */
export function createDetachedRecordHistory() {
  const inMemory = new Map<string, readonly string[]>();

  function read(release: string): readonly string[] {
    const remembered = inMemory.get(release) ?? [];
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(`${storagePrefix}${release}`) ?? 'null');
      if (Array.isArray(saved)) {
        const ids = saved.filter((id): id is string => typeof id === 'string' && facilityId.test(id));
        return [...new Set([...ids, ...remembered])];
      }
    } catch { /* Storage may be unavailable in this browser. */ }
    return remembered;
  }

  function write(release: string, ids: readonly string[]) {
    inMemory.set(release, ids);
    try { localStorage.setItem(`${storagePrefix}${release}`, JSON.stringify(ids)); }
    catch { /* Keep navigation usable if storage is unavailable or full. */ }
    return ids;
  }

  function visit(release: string, id: string) {
    const ids = read(release);
    return ids.includes(id) ? ids : write(release, [...ids, id]);
  }

  function remove(release: string, id: string) {
    return write(release, read(release).filter(visited => visited !== id));
  }

  return { visit, remove };
}
