import { LocalLocationRepository, type LocalProfile } from '../api/LocalLocationRepository';
import { PublicGraphRepository } from '../api/PublicGraphRepository';
import type { PublicGraphConnection } from '../api/publicGraphSchema';

export type ConnectionsPage = {
  rows: readonly PublicGraphConnection[];
  names: Readonly<Record<string, string>>;
  nextCursor: string | null;
};
export type InitialConnections = { page: ConnectionsPage } | { error: true };

export async function loadConnectionsPage(
  facilityId: string, releaseId: string, profile: LocalProfile, signal: AbortSignal,
  cursor?: string, knownNames: Readonly<Record<string, string>> = {},
): Promise<ConnectionsPage> {
  const graph = new PublicGraphRepository();
  const locations = new LocalLocationRepository();
  const page = await graph.neighborhood(facilityId, profile, { release_id: releaseId, limit: 20, ...(cursor ? { cursor } : {}) }, signal);
  const ids = new Set(page.data.flatMap(edge => {
    const other = edge.from.entity_id === facilityId ? edge.to : edge.from;
    return other.entity_type === 'facility' && other.entity_id && knownNames[other.entity_id] === undefined ? [other.entity_id] : [];
  }));
  const entries = await Promise.all([...ids].map(async id => {
    try { return [id, (await locations.detail(id, profile, signal, releaseId)).location.name] as const; }
    catch { return null; }
  }));
  signal.throwIfAborted();
  return { rows: page.data, names: Object.fromEntries(entries.filter(entry => entry !== null)), nextCursor: page.nextCursor };
}

export async function loadInitialConnections(facilityId: string, releaseId: string, profile: LocalProfile, signal: AbortSignal): Promise<InitialConnections> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) return { error: true };
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 5_000);
  try { return { page: await loadConnectionsPage(facilityId, releaseId, profile, controller.signal) }; }
  catch { return { error: true }; }
  finally { clearTimeout(timeout); signal.removeEventListener('abort', cancel); }
}
