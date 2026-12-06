import type { LocationFilters } from './LocalLocationRepository';
import type { PublicReleaseIdentity } from './PublicReleaseRepository';
import { municipalityReleaseMatches, parseMunicipalityReferences, type MunicipalityReferences } from '../features/locations/municipalityReference';

export class MunicipalityReferenceRepository {
  constructor(private readonly fetcher: typeof fetch = globalThis.fetch) {}
  async get(identity: PublicReleaseIdentity, filters: LocationFilters, signal: AbortSignal, facilityId?: string): Promise<MunicipalityReferences> {
    const params = new URLSearchParams({ profile: 'official', release_id: identity.releaseId });
    if (facilityId) {
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(facilityId)) throw new Error('Invalid record identity.');
      params.set('facility_id', facilityId);
    }
    for (const key of ['q', 'country_code', 'source_id', 'display_precision'] as const) if (filters[key]) params.set(key, filters[key]!);
    if (filters.category_keys?.length) params.set('category_keys', filters.category_keys.join(','));
    const response = await this.fetcher.call(globalThis, `/api/v2/map/municipality-references?${params}`, { signal, cache: 'no-store', credentials: 'omit' });
    if (response.status === 404) return { schemaVersion: 'uec-municipality-references-v1', ...identity, artifactSha256: null, candidate: false, attribution: '', municipalities: [] };
    if (!response.ok) throw new Error('Municipality references unavailable.');
    const envelope: unknown = await response.json();
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)
      || Object.keys(envelope).some(key => !['api_version', 'data'].includes(key))
      || (envelope as { api_version?: unknown }).api_version !== 'v2') throw new Error('Invalid municipality references.');
    const result = parseMunicipalityReferences((envelope as { data?: unknown }).data);
    if (!municipalityReleaseMatches(result, identity)) throw new Error('Municipality release identity changed.');
    return result;
  }
}
