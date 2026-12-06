import { FacetsRepository, type FacetResponse } from '../api/FacetsRepository';
import { PublicReleaseRepository } from '../api/PublicReleaseRepository';
import type { TaxonomyPrimaryKey } from '../domain/taxonomy';
import type { ApiError } from '../api/errors';
import { clearLandingSummaryCache, landingSummaryIdentityMatches, landingSummaryStorage, readLandingSummaryCache, writeLandingSummaryCache, type LandingSummaryCacheOptions } from './landingSummaryCache';

export type LandingReleaseSummary = Readonly<{ releaseId: string; records: number; mapped: number; sources: number; countries: number | null }>;
const precisions = new Set(['exact', 'source_reported', 'approximate', 'city', 'coarse', 'unmapped']);
const mappedPrecisions = new Set(['exact', 'source_reported', 'approximate']);

/** Precision is a complete, mutually exclusive dimension. Ordinary country facets are capped;
 * legacy category facets are not the public taxonomy and cannot supply these totals. */
export function landingReleaseSummary(facets: FacetResponse): LandingReleaseSummary {
  const locations = facets.dimensions.display_precision;
  const sources = facets.dimensions.source_id;
  if (!locations || !sources || locations.some(facet => !precisions.has(facet.value)) || sources.some(facet => !facet.value.trim())
    || new Set(locations.map(facet => facet.value)).size !== locations.length
    || new Set(sources.map(facet => facet.value)).size !== sources.length) throw new Error('Incomplete release totals');
  const records = locations.reduce((sum, facet) => sum + facet.count, 0);
  const sourceRecords = sources.reduce((sum, facet) => sum + facet.count, 0);
  if (!Number.isSafeInteger(records) || records !== sourceRecords) throw new Error('Inconsistent release totals');
  const mapped = locations.filter(facet => mappedPrecisions.has(facet.value)).reduce((sum, facet) => sum + facet.count, 0);
  // This dimension uses the same selected facility rows as the precision total.
  // Never substitute the overall country dimension, which includes unmapped rows.
  const countries = facets.dimensions.mapped_country_code;
  const completeCountries = countries !== undefined
    && countries.every(facet => /^[A-Z]{2}$/.test(facet.value) && Number.isSafeInteger(facet.count) && facet.count >= 0)
    && new Set(countries.map(facet => facet.value)).size === countries.length
    && countries.reduce((sum, facet) => sum + facet.count, 0) === mapped;
  return { releaseId: facets.releaseId, records, mapped,
    sources: sources.filter(facet => facet.count > 0).length,
    countries: completeCountries ? countries!.filter(facet => facet.count > 0).length : null };
}

/** Country facets are capped. A count is usable only when every mapped precision
 * partition accounts for its entire known record total, without duplicate keys. */
export function mappedCountryCount(facets: FacetResponse, mapped: readonly FacetResponse[]): number | null {
  const expected = new Map((facets.dimensions.display_precision ?? []).filter(facet => mappedPrecisions.has(facet.value) && facet.count > 0).map(facet => [facet.value, facet.count]));
  if(mapped.length !== expected.size) return null;
  const covered = new Set<string>(), countries = new Set<string>();
  for(const partition of mapped) {
    const precision = partition.dimensions.display_precision;
    const rows = partition.dimensions.country_code;
    if(partition.profile !== facets.profile || partition.releaseId !== facets.releaseId || partition.ruleset !== facets.ruleset ||
      !precision || precision.length !== 1 || !rows) return null;
    const key = precision[0]!.value, total = expected.get(key);
    if(total === undefined || covered.has(key) || precision[0]!.count !== total ||
      rows.some(row => !/^[A-Z]{2}$/.test(row.value) || !Number.isSafeInteger(row.count) || row.count < 0) || new Set(rows.map(row => row.value)).size !== rows.length ||
      rows.reduce((sum,row) => sum + row.count,0) !== total) return null;
    covered.add(key);
    for(const row of rows) if(row.count > 0) countries.add(row.value);
  }
  return countries.size;
}

/** One authoritative unfiltered snapshot carries counts and current restriction
 * identity together. Stored counts are never painted before this fresh response. */
export async function loadLandingReleaseSummary(
  signal: AbortSignal, releaseId?: string, fetcher: typeof fetch = globalThis.fetch,
  onTotals?: (summary: LandingReleaseSummary) => void,
  cacheOptions: LandingSummaryCacheOptions = {},
): Promise<LandingReleaseSummary | null> {
  signal.throwIfAborted();
  const storage = cacheOptions.storage === undefined ? landingSummaryStorage() : cacheOptions.storage;
  try {
    const facets = await new FacetsRepository(fetcher).get('official', {}, releaseId ? {releaseId} : {}, signal);
    signal.throwIfAborted();
    if (!facets.identity) return await loadLegacyLandingReleaseSummary(signal, releaseId, fetcher, onTotals, cacheOptions);
    const summary = landingReleaseSummary(facets);
    clearLandingSummaryCache(storage);
    writeLandingSummaryCache(storage, facets.identity, summary, (cacheOptions.now ?? Date.now)());
    return summary;
  } catch (error) {
    clearLandingSummaryCache(storage);
    if ((error as ApiError | undefined)?.status === 404) return null;
    throw error;
  }
}

/** Compatibility for APIs without an authoritative facet identity. Complete
 * mapped-country facets avoid additional scans. Older APIs publish the
 * main totals after their identity check while country partitions finish independently.
 * Both publications are checked against the same release and current restrictions. */
export async function loadLegacyLandingReleaseSummary(
  signal: AbortSignal, releaseId?: string, fetcher: typeof fetch = globalThis.fetch,
  onTotals?: (summary: LandingReleaseSummary) => void,
  cacheOptions: LandingSummaryCacheOptions = {},
): Promise<LandingReleaseSummary | null> {
  signal.throwIfAborted();
  const storage = cacheOptions.storage === undefined ? landingSummaryStorage() : cacheOptions.storage;
  const now = cacheOptions.now ?? Date.now;
  let cached = readLandingSummaryCache(storage, now());
  if (cached && releaseId && cached.identity.releaseId !== releaseId) { clearLandingSummaryCache(storage); cached = null; }
  const releases = new PublicReleaseRepository(fetcher);
  const repository = new FacetsRepository(fetcher);
  try {
    // Facets do not carry a restriction generation. Finish the authoritative
    // initial identity check before starting any aggregate snapshot request.
    const identity = await releases.current('official', signal, releaseId);
    signal.throwIfAborted();
    if (!identity) { clearLandingSummaryCache(storage); return null; }
    if (releaseId && identity.releaseId !== releaseId) throw new Error('Release totals changed');
    // A stored entry is never displayed offline or before this fresh no-store
    // availability/restriction check. Hits do not renew the entry's age.
    if (cached && landingSummaryIdentityMatches(identity, cached)) return cached.summary;
    if (cached) clearLandingSummaryCache(storage);
    const facets = await repository.get('official', {}, { releaseId: identity.releaseId }, signal);
    signal.throwIfAborted();
    const summary = landingReleaseSummary(facets);
    const checkIdentity = async () => {
      const checked = await releases.current('official', signal, identity.releaseId);
      signal.throwIfAborted();
      if (!checked || checked.releaseId !== identity.releaseId || checked.manifestSha256 !== identity.manifestSha256
        || checked.suppressionGeneration !== identity.suppressionGeneration) throw new Error('Release totals changed');
    };
    if (facets.dimensions.mapped_country_code !== undefined) {
      await checkIdentity();
      signal.throwIfAborted();
      writeLandingSummaryCache(storage, identity, summary, now());
      return summary;
    }
    if (onTotals) {
      // Validate before starting the heavier country queries: on a busy service
      // those queries can otherwise delay this small identity check as well.
      await checkIdentity();
      signal.throwIfAborted();
      onTotals(summary);
      signal.throwIfAborted();
    }
    const countries = await Promise.all((facets.dimensions.display_precision ?? [])
      .filter(facet => mappedPrecisions.has(facet.value) && facet.count > 0)
      .map(facet => repository.get('official', { display_precision: facet.value }, { releaseId: identity.releaseId, ruleset: facets.ruleset }, signal)))
      .then(mapped => mappedCountryCount(facets, mapped), () => null);
    signal.throwIfAborted();
    // Country requests can outlast the first check. Recheck after they finish rather
    // than allowing a later restriction change to publish an obsolete country union.
    await checkIdentity();
    signal.throwIfAborted();
    const complete = { ...summary, countries };
    writeLandingSummaryCache(storage, identity, complete, now());
    return complete;
  } catch (error) { clearLandingSummaryCache(storage); throw error; }
}

export function landingCategoryHref(mapHref: string, releaseId: string | undefined, category: TaxonomyPrimaryKey): string {
  const params = new URLSearchParams(mapHref.split('?')[1] ?? '');
  params.delete('selected'); params.delete('cluster'); params.delete('q');
  params.delete('category'); params.set('category', category);
  if (releaseId) params.set('release_id', releaseId);
  params.set('list', 'open');
  return `#/map?${params}`;
}
