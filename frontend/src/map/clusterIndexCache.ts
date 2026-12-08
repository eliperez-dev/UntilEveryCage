import type { PublicReleaseIdentity } from '../api/PublicReleaseRepository';
import { decodeStoredClusterIndex, encodeStoredClusterIndex, storedClusterIndexBytes, PackedIndexError } from './packedClusterIndex';
import type { ClusterIndexSnapshot } from './clusterIndexCodec';

export const INDEX_CACHE_ENGINE = 'maplibre-6.11.0/geojson-vt-6.1.1/kdbush-4.1.0';
export const INDEX_CACHE_DB = 'uec-public-cluster-index-v1';
export const INDEX_CACHE_CHANNEL = 'uec-public-cluster-index-diagnostics-v1';
export const INDEX_CACHE_FIELD = 'uec_public_index';
export type IndexCacheIdentity = PublicReleaseIdentity & { profile: 'official'; session: string; maxMiB: number; slot?: 'default'; defaultFeatureCount?: number; background?: boolean };
export type IndexCacheDiagnostic = {
  session: string;
  slot?: 'default';
  background?: boolean;
  identity?: PublicReleaseIdentity;
  state: 'lookup' | 'building' | 'stored' | 'restored' | 'unavailable';
  builds: number;
  restores: number;
  reason?: IndexCacheFailureReason;
  storedBytes?: number;
  timings?: IndexCacheTimings;
  startedAtEpochMs?: number;
  reportedAtEpochMs?: number;
};
export type IndexCacheTimings = { transportEncodeMs: number; transportParseMs: number; hashMs: number; databaseMs: number; inflateMs: number; parseMs: number; validationMs: number; reconstructionMs: number; nativeLoadMs: number; totalMs: number };
export type IndexCacheFailureReason = 'cache-limit' | 'compression-unavailable' | 'storage-unavailable' | 'invalid-snapshot' | 'cleared-during-build';
export function indexCacheFailureReason(error: unknown): IndexCacheFailureReason {
  return error instanceof PackedIndexError ? error.reason : 'storage-unavailable';
}

export function publicIndexIdentity(value: unknown): IndexCacheIdentity | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (item.profile !== 'official' || typeof item.releaseId !== 'string' || !/^[A-Za-z0-9._-]{1,160}$/.test(item.releaseId)
    || typeof item.manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.manifestSha256)
    || !Number.isSafeInteger(item.suppressionGeneration) || Number(item.suppressionGeneration) < 0
    || typeof item.session !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(item.session)) return null;
  return { profile: 'official', releaseId: item.releaseId, manifestSha256: item.manifestSha256,
    suppressionGeneration: Number(item.suppressionGeneration), session: item.session,
    maxMiB: typeof item.maxMiB === 'number' && Number.isFinite(item.maxMiB) ? Math.max(8, Math.min(64, item.maxMiB)) : 64,
    ...(item.slot === 'default' && Number.isSafeInteger(item.defaultFeatureCount) && Number(item.defaultFeatureCount) > 0
      ? { slot: 'default' as const, defaultFeatureCount: Number(item.defaultFeatureCount) } : {}), ...(item.background === true ? { background: true } : {}) };
}

/** No query text, scopes or device camera are part of the persisted identity. */
export async function clusterIndexKey(identity: IndexCacheIdentity, features: unknown, options: unknown, properties: unknown, featuresJson?: string): Promise<string> {
  const header = [INDEX_CACHE_ENGINE, identity.profile, identity.releaseId,
    identity.manifestSha256, identity.suppressionGeneration, options, properties];
  // Match the previous full-array encoding so existing snapshots stay readable.
  const text = featuresJson === undefined ? JSON.stringify([...header, features])
    : JSON.stringify(header).slice(0, -1) + ',' + featuresJson + ']';
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

type StoredIndex = { key: string; engine: string; snapshot: unknown; bytes: number };
export type IndexSlot = Pick<StoredIndex, 'key' | 'bytes'> & { scope: string; slot?: 'default' };
const STORE = 'index';
const LEGACY_SLOT = 'active';
const CATALOG = 'catalog';
const MAX_INDEX_SLOTS = 4;
const MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024;

function cacheScope(identity: IndexCacheIdentity): string {
  return JSON.stringify([INDEX_CACHE_ENGINE, identity.profile, identity.releaseId, identity.manifestSha256, identity.suppressionGeneration]);
}

function knownSlots(value: unknown): IndexSlot[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is IndexSlot => !!item && /^[a-f0-9]{64}$/.test(item.key)
    && typeof item.scope === 'string' && Number.isSafeInteger(item.bytes) && item.bytes > 0);
}

// Metadata is most-recent-first. Eviction reads no large snapshots.
export function keepIndexSlots(slots: IndexSlot[], budget: number): IndexSlot[] {
  let bytes = 0;
  const retained = new Set<string>();
  // Reserve the default before considering LRU filtered entries. There is one
  // protected index in the current release scope, within the same total budget.
  const baseline = slots.find(slot => slot.slot === 'default');
  for (const slot of [baseline, ...slots.filter(slot => slot.slot !== 'default')]) {
    if (!slot || retained.size >= MAX_INDEX_SLOTS || bytes + slot.bytes > budget) continue;
    bytes += slot.bytes; retained.add(slot.key);
  }
  return slots.filter(slot => retained.has(slot.key));
}

async function openIndexDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Storage unavailable')); return; }
    let settled = false;
    const timeout = setTimeout(() => { settled = true; reject(new Error('Storage timed out')); }, 1500);
    const request = indexedDB.open(INDEX_CACHE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => { clearTimeout(timeout); settled = true; reject(request.error); };
    request.onblocked = () => { clearTimeout(timeout); settled = true; reject(new Error('Storage blocked')); };
    request.onsuccess = () => { clearTimeout(timeout); if (settled) request.result.close(); else { settled = true; resolve(request.result); } };
  });
}

export async function readClusterIndex(key: string, maxMiB = 64, currentInput?: readonly unknown[], identity?: IndexCacheIdentity): Promise<{ snapshot: unknown | null; epoch: number; storedBytes?: number; timings?: { databaseMs: number; inflateMs: number; parseMs: number } }> {
  const started = performance.now();
  const db = await openIndexDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const catalog = store.get(CATALOG);
      const request = store.get(key);
      const epoch = store.get('epoch');
      let item: StoredIndex | undefined;
      request.onsuccess = () => {
        item = request.result;
        const slots = knownSlots(catalog.result);
        const slot = slots.find(entry => entry.key === key);
        if (slot && item?.key === key && item.engine === INDEX_CACHE_ENGINE && item.bytes === slot.bytes
          && item.bytes <= maxMiB * 1048576) {
          if (slots[0] !== slot || identity?.slot === 'default') store.put([
            { ...slot, ...(identity?.slot ? { slot: identity.slot } : {}) },
            ...slots.filter(entry => entry.key !== key).map(entry => identity?.slot && entry.slot ? { key: entry.key, bytes: entry.bytes, scope: entry.scope } : entry),
          ], CATALOG);
        } else if (!item && !slots.length) {
          // Preserve warm reloads from browsers that still have the old single snapshot.
          const legacy = store.get(LEGACY_SLOT);
          legacy.onsuccess = () => { item = legacy.result; };
        }
      };
      transaction.oncomplete = async () => {
        try {
          const cached = item;
          const eligible = cached?.key === key && cached.engine === INDEX_CACHE_ENGINE && Number.isFinite(cached.bytes) && cached.bytes > 0 && cached.bytes <= maxMiB * 1024 * 1024;
          const timings = { databaseMs: performance.now() - started, inflateMs: 0, parseMs: 0 };
          const snapshot = eligible ? await decodeStoredClusterIndex(cached.snapshot, maxMiB * 1048576, value => Object.assign(timings, value), currentInput) : null;
          resolve({ snapshot, timings, epoch: typeof epoch.result === 'number' ? epoch.result : 0, ...(eligible ? { storedBytes: cached.bytes } : {}) });
        } catch (error) { reject(error); }
      };
      request.onerror = () => reject(request.error);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export async function writeClusterIndex(key: string, snapshot: ClusterIndexSnapshot, epoch: number, identity: IndexCacheIdentity, canStore: () => boolean, onStoredBytes?: (bytes: number) => void, currentInput?: readonly unknown[]): Promise<boolean> {
  // Finish the immutable capture synchronously before yielding to another load.
  const packed = await encodeStoredClusterIndex(snapshot, currentInput);
  if (!canStore()) return false;
  // Bound the persisted payload before opening a transaction. Array buffers are
  // counted separately because JSON represents them as empty objects.
  const bytes = storedClusterIndexBytes(packed);
  const budget = Math.min(MAX_SNAPSHOT_BYTES, identity.maxMiB * 1048576);
  if (bytes > budget) throw new PackedIndexError('cache-limit');
  onStoredBytes?.(bytes);
  const db = await openIndexDatabase();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const catalog = store.get(CATALOG);
      const current = store.get('epoch');
      let stored = false;
      let limited = false;
      current.onsuccess = () => {
        if (canStore() && (current.result ?? 0) === epoch) {
          const scope = cacheScope(identity);
          const previous = knownSlots(catalog.result);
          const slots = keepIndexSlots([{ key, bytes, scope, ...(identity.slot ? { slot: identity.slot } : {}) }, ...previous.filter(slot => slot.key !== key && slot.scope === scope)], budget);
          const retained = new Set(slots.map(slot => slot.key));
          for (const slot of previous) if (!retained.has(slot.key)) store.delete(slot.key);
          store.delete(LEGACY_SLOT);
          store.put(slots, CATALOG);
          if (retained.has(key)) {
            store.put({ key, engine: INDEX_CACHE_ENGINE, snapshot: packed, bytes } satisfies StoredIndex, key);
            stored = true;
          } else limited = true;
        }
      };
      transaction.oncomplete = () => limited ? reject(new PackedIndexError('cache-limit')) : resolve(stored);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export async function clearClusterIndexCache(): Promise<void> {
  if (!globalThis.indexedDB) return;
  const db = await openIndexDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const current = store.get('epoch');
      current.onsuccess = () => { store.clear(); store.put(Number(current.result ?? 0) + 1, 'epoch'); };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export async function trimClusterIndexCache(maxMiB: number): Promise<void> {
  const db = await openIndexDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const catalog = store.get(CATALOG), active = store.get(LEGACY_SLOT), epoch = store.get('epoch');
      epoch.onsuccess = () => {
        const entry = active.result as StoredIndex | undefined;
        const budget = maxMiB * 1048576;
        if (entry && (!Number.isFinite(entry.bytes) || entry.bytes < 1 || entry.bytes > budget)) store.delete(LEGACY_SLOT);
        const previous = knownSlots(catalog.result);
        const kept = keepIndexSlots(previous, budget);
        const retained = new Set(kept.map(slot => slot.key));
        for (const slot of previous) if (!retained.has(slot.key)) store.delete(slot.key);
        if (previous.length !== kept.length) store.put(kept, CATALOG);
        // Cancel any pending writer that captured the previous budget.
        store.put(Number(epoch.result ?? 0) + 1, 'epoch');
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
