import { writable } from 'svelte/store';
import { serializeRoute } from './routeState';

type RecordResultBrowse = Readonly<{
  releaseId: string;
  releaseIdentity: string;
  returnMapHref: string;
  ids: readonly string[];
  scrollTop: number;
  phoneSearch: boolean;
}>;

// Keep the result sequence and scroll position only for this in-app visit.
export const recordResultBrowse = writable<RecordResultBrowse | null>(null);
export const RECORD_PREFETCH_DISTANCE = 3;

export function neighboringRecordIds(ids: readonly string[], index: number): string[] {
  const nearby: string[] = [];
  if (index < 0) return nearby;
  for (let distance = 1; distance <= RECORD_PREFETCH_DISTANCE; distance++) {
    const next = ids[index + distance], previous = ids[index - distance];
    if (next) nearby.push(next);
    if (previous) nearby.push(previous);
  }
  return nearby;
}

export function resultRecordHref(id: string, releaseId: string, returnMapHref: string): string {
  return serializeRoute({ kind: 'record', facilityId: id, profile: 'official', releaseId, returnMapHref });
}
