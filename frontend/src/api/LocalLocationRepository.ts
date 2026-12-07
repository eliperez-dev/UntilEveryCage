import { detailEnvelopeSchema, envelopeSchema, type WireDetailLocation, type WireLocation } from './wireSchema';
import type { ApiError } from './errors';
import type { Location } from '../domain/location';
import { isTaxonomyPrimaryKey, TAXONOMY_PRIMARY_KEYS, TAXONOMY_VERSION, type TaxonomyAssignment, type TaxonomyPrimaryKey } from '../domain/taxonomy';
import type { SearchMode, SearchSnapshot } from '../features/search/rankedSearch';
import type { FsisFilters } from '../features/search/fsisFilters';

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type LocalProfile = 'official' | 'secondary' | 'community';
export type LocationFilters = Readonly<FsisFilters & {  q?: string | undefined; search_mode?: SearchMode | undefined; include_total?: boolean | undefined; include_match_detail?: boolean | undefined; defer_total?: boolean | undefined; country_code?: string | undefined; source_id?: string | undefined; region?: string | undefined; us_state?: string | undefined; category?: string | undefined; category_keys?: readonly TaxonomyPrimaryKey[] | undefined; source_type?: string | undefined; precision?: string | undefined; display_precision?: string | undefined; lifecycle_status?: string | undefined; min_lon?: number | undefined; min_lat?: number | undefined; max_lon?: number | undefined; max_lat?: number | undefined; latitude?: number | undefined; longitude?: number | undefined; radius_km?: number | undefined; cursor?: string | undefined; offset?: number | undefined; limit?: number | undefined }>;
export type LocalListResult = Readonly<{ locations: readonly Location[]; releaseId: string; profile: LocalProfile; coverageNote: string; coverageScope?: string; countSemantics?: string; nextCursor: string | null; totalCount?: number; ruleset?: string; mapMatches?: unknown; search?: SearchSnapshot }>;
export const localOrigin = (value: string | undefined): string | undefined => { if (!value) return undefined; const url = new URL(value); if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) throw new Error('Local API origin must be loopback HTTP.'); return url.origin; };
const fail = (kind: ApiError['kind'], message: string, status?: number, code?: string): ApiError => Object.assign(new Error(message), { kind, ...(status === undefined ? {} : { status }), ...(code ? { code } : {}) });
export const mapWireLocation = (r: WireLocation | WireDetailLocation): Location => {
  const rawCategories = r.taxonomy_primary_categories ?? (r.taxonomy_display_category ? [r.taxonomy_display_category] : []);
  const primaryCategories = [...new Set((rawCategories.length ? rawCategories : ['unclassified']).map(key => isTaxonomyPrimaryKey(key) ? key : 'unclassified' as const))]
    .sort((a, b) => TAXONOMY_PRIMARY_KEYS.indexOf(a) - TAXONOMY_PRIMARY_KEYS.indexOf(b));
  const assignments: readonly TaxonomyAssignment[] = (r.taxonomy_assignments ?? []).map(item => ({
    primaryKey: isTaxonomyPrimaryKey(item.primary_key) ? item.primary_key : 'unclassified', leafKey: item.leaf_key ?? null, leafLabel: item.leaf_label ?? null,
    sourceCodeReference: item.source_code_reference ?? null, sourceLabelReference: item.source_label_reference ?? null,
    sourceCode: item.source_code ?? null, sourceLabel: item.source_label ?? null,
    method: item.method, status: item.status, taxonomyVersion: item.taxonomy_version,
    crosswalkVersion: item.crosswalk_version ?? null, rulesetVersion: item.ruleset_version ?? null,
    observationId: item.observation_id ?? null, sourceRecordId: item.source_record_id ?? null, artifactId: item.artifact_id ?? null,
  }));
  const category = r.taxonomy_display_category && isTaxonomyPrimaryKey(r.taxonomy_display_category)
    ? r.taxonomy_display_category
    : r.taxonomy_display_category !== undefined ? 'unclassified'
      : primaryCategories.length === 1 ? primaryCategories[0]! : 'unclassified';
  const native = r as Partial<WireDetailLocation>;
  const sourceFacts = {
    ...(native.alternate_names ? { alternateNames: native.alternate_names } : {}),
    ...(native.species_slaughtered ? { speciesSlaughtered: native.species_slaughtered } : {}),
    ...(native.processing_activities ? { processingActivities: native.processing_activities } : {}),
    ...(native.source_volume_categories ? { sourceVolumeCategories: native.source_volume_categories.map(category => ({
      code: category.code,
      ...(category.provenance === undefined ? {} : { provenance: typeof category.provenance === 'string'
        ? category.provenance
        : { ...(category.provenance.source_field ? { sourceField: category.provenance.source_field } : {}), ...(category.provenance.method ? { method: category.provenance.method } : {}) } }),
    })) } : {}),
    ...(native.derived_source_volume_ranges ? { derivedSourceVolumeRanges: native.derived_source_volume_ranges.map(range => ({
      ordinalCode: range.ordinal_code, lower: range.lower, upper: range.upper, bounds: range.bounds,
      unit: range.unit, period: range.period, methodVersion: range.method_version,
      sourceCodebookUrl: range.source_codebook_url, verificationState: range.verification_state,
    })) } : {}),
    ...(native.aphis_annual_reports ? { aphisAnnualReports: native.aphis_annual_reports.map(report => ({
      fiscalYear: report.fiscal_year, speciesCounts: report.species_counts.map(species => ({ species: species.species, count: species.count })),
      sourceUrl: report.source_url, safeProvenance: { sourceId: report.safe_provenance.source_id, evidenceType: report.safe_provenance.evidence_type,
        matchMethod: report.safe_provenance.match_method, matchedIdentifierTypes: report.safe_provenance.matched_identifier_types,
        ...(report.safe_provenance.identifier_alias_mapping ? { identifierAliasMapping: report.safe_provenance.identifier_alias_mapping } : {}) },
    })) } : {}),
    ...(native.aphis_dated_inspections ? { aphisDatedInspections: native.aphis_dated_inspections.map(inspection => ({
      inspectionDate: inspection.inspection_date, sourceUrl: inspection.source_url,
      safeProvenance: { sourceId: inspection.safe_provenance.source_id, evidenceType: inspection.safe_provenance.evidence_type,
        matchMethod: inspection.safe_provenance.match_method, matchedIdentifierTypes: inspection.safe_provenance.matched_identifier_types,
        ...(inspection.safe_provenance.identifier_alias_mapping ? { identifierAliasMapping: inspection.safe_provenance.identifier_alias_mapping } : {}) },
    })) } : {}),
    ...(native.establishment_id ? { establishmentId: native.establishment_id } : {}),
    ...(native.establishment_number ? { establishmentNumber: native.establishment_number } : {}),
    ...(native.grant_date ? { grantDate: native.grant_date } : {}),
    ...(native.native_activity_code ? { nativeActivityCode: native.native_activity_code } : {}),
    ...(native.native_activity_label ? { nativeActivityLabel: native.native_activity_label } : {}),
  };
  return {
  id: r.facility_id, name: r.canonical_name ?? 'Name not provided', nameProvided: r.canonical_name !== null, region: r.city ?? r.country_code, category: r.category,
  sourceId: r.provenance_source_id, countryCode: r.country_code,
  taxonomy: {
    displayCategory: category as TaxonomyPrimaryKey,
    primaryCategories,
    leafActivities: [...new Map((r.taxonomy_leaf_activities ?? []).map(item => [item.key, item])).values()].sort((a, b) => a.key.localeCompare(b.key)),
    assignments,
    taxonomyVersion: assignments[0]?.taxonomyVersion ?? TAXONOMY_VERSION,
  },
  lat: r.latitude, lon: r.longitude, observed: r.last_observed_at ?? r.first_observed_at ?? 'unknown', source: r.provenance_source_name,
  ...(r.search_match ? { searchMatch: r.search_match } : {}),
  ...(r.search_match_detail ? { searchMatchDetail: r.search_match_detail } : {}),
  evidence: {
    sourceType: r.source_type, factualReviewStatus: r.factual_review_status, reviewerRole: r.reviewer_role,
  privacyScreeningStatus: r.privacy_screening_status, projectApproval: r.project_approval,
    publicationProfile: r.publication_profile, publicationWarning: r.publication_warning,
    sourceId: r.provenance_source_id, sourceUrl: r.provenance_source_url, provenanceSource: r.provenance_source, sourceRightsStatus: r.source_rights_status,
    retrievedAt: r.provenance_retrieved_at, displayPrecision: r.display_precision, ...(r.source_location_role ? { sourceLocationRole: r.source_location_role } : {}), ...(r.geometry_provenance ? { geometryProvenance: r.geometry_provenance } : {}), lifecycleStatus: r.lifecycle_status, observationCount: r.observation_count,
  },
  ...(sourceFacts && Object.keys(sourceFacts).length ? { sourceFacts } : {}),
};
};
const query = (profile: LocalProfile, filters: LocationFilters, releaseId?: string, includeMapMatches = false, deferTotal = false) => { const params = new URLSearchParams({ profile }); for (const [key, value] of Object.entries(filters)) if (key !== 'category_keys' && value !== undefined && value !== '') params.set(key, String(value)); const categoryKeys = [...new Set(filters.category_keys ?? [])]; if (categoryKeys.length) params.set('category_keys', categoryKeys.join(',')); if (releaseId !== undefined) params.set('release_id', releaseId); if (includeMapMatches) params.set('include_map_matches', 'true'); if (deferTotal) params.set('defer_total', 'true'); return `/api/v2/locations?${params}`; };
// Eligibility is a conservative client-side check, not a publication decision;
// the server's current public projection and suppression rules remain authoritative.
const eligible = (row: WireLocation, profile: LocalProfile, releaseId: string, ruleset: string): boolean =>
  row.publication_profile === profile && row.release_id === releaseId && row.release_ruleset_version === ruleset &&
  row.privacy_screening_status === 'passed' && row.factual_review_status !== 'rejected' &&
  (row.project_approval === 'approved' || (profile === 'community' && row.source_type === 'user_submitted' && row.factual_review_status === 'unreviewed')) &&
  ['cleared', 'attribution_required'].includes(row.source_rights_status);

export class LocalLocationRepository {
  readonly #base: string | undefined;
  constructor(private readonly fetcher: FetchLike = globalThis.fetch, baseUrl?: string) { this.#base = localOrigin(baseUrl); }
  private async json(path: string, signal?: AbortSignal, priority?: RequestPriority) { const init: RequestInit = { cache: 'no-store' }; if (signal) init.signal = signal; if (priority) init.priority = priority; const response = await this.fetcher.call(globalThis, `${this.#base ?? ''}${path}`, init); if (!response.ok) { let code: string | undefined; let message = `Local V2 request failed with status ${response.status}.`; try { const payload = await response.json() as { error?: { code?: string; message?: string } }; code = payload.error?.code; message = payload.error?.message ?? message; } catch { /* Keep the status-safe message. */ } const restricted = response.status === 404 || response.status === 410; const kind: ApiError['kind'] = restricted ? 'restricted' : response.status === 429 ? 'rate-limited' : response.status >= 500 ? 'unavailable' : 'http'; throw fail(kind, restricted ? 'This location snapshot is unavailable.' : message, response.status, code); } try { return await response.json(); } catch { throw fail('invalid-contract', 'Local V2 response was not valid JSON.'); } }
  async list(profile: LocalProfile = 'official', filters: LocationFilters = {}, signal?: AbortSignal, releaseId?: string, includeMapMatches = false, deferTotal = false): Promise<LocalListResult> {
    try {
      const b = envelopeSchema.safeParse(await this.json(query(profile, filters, releaseId, includeMapMatches, deferTotal), signal));
      if (!b.success || b.data.meta.profile !== profile) throw fail('invalid-contract', 'Local V2 list response was rejected.');
      if (b.data.meta.release_id === null && releaseId !== undefined) throw fail('restricted', 'The requested location release is unavailable.');
      if (b.data.meta.release_id === null) throw fail('no-release', b.data.meta.coverage_note);
      const { release_id, ruleset_version } = b.data.meta;
      if (releaseId !== undefined && release_id !== releaseId) throw fail('restricted', 'The requested location release is unavailable.');
      if (ruleset_version === undefined || b.data.data.some(row => !eligible(row, profile, release_id, ruleset_version))) throw fail('invalid-contract', 'Local V2 list snapshot was rejected.');
      const meta = b.data.meta;
      let search: SearchSnapshot | undefined;
      if (meta.search_mode !== undefined) {
        if (meta.search_mode !== filters.search_mode || !meta.count_state || !meta.manifest_sha256 || meta.suppression_generation === undefined
          || (meta.count_state === 'exact' && meta.total_count === undefined) || (meta.count_state === 'deferred' && meta.total_count !== undefined)
          || b.data.data.some(row => !row.search_match)) throw fail('invalid-contract', 'Ranked search returned an invalid snapshot.');
        search = { mode: meta.search_mode, countState: meta.count_state, manifestSha256: meta.manifest_sha256, suppressionGeneration: meta.suppression_generation };
      }
      return { locations: b.data.data.map(mapWireLocation), releaseId: release_id, profile, coverageNote: meta.coverage_note, coverageScope: meta.coverage_scope ?? 'selected promoted release public facilities', countSemantics: meta.count_semantics ?? 'Eligible public facility projection rows, not animals or a story-wide total.', nextCursor: meta.next_cursor ?? null, ...(meta.total_count === undefined ? {} : { totalCount: meta.total_count }), ruleset: ruleset_version, ...(includeMapMatches && meta.map_matches !== undefined ? { mapMatches: meta.map_matches } : {}), ...(search ? { search } : {}) };
    } catch (e) { if (e && typeof e === 'object' && 'kind' in e) throw e; if (e instanceof DOMException && e.name === 'AbortError') throw fail('aborted', 'Local V2 request was aborted.'); if (e instanceof TypeError) throw fail('network', 'Local V2 request could not connect.'); throw fail('invalid-contract', 'Local V2 response could not be read safely.'); }
  }
  async detail(id: string, profile: LocalProfile = 'official', signal?: AbortSignal, releaseId?: string, priority?: RequestPriority) {
    try {
      const params = new URLSearchParams({ profile }); if (releaseId !== undefined) params.set('release_id', releaseId);
      const b = detailEnvelopeSchema.safeParse(await this.json(`/api/v2/locations/${encodeURIComponent(id)}?${params}`, signal, priority));
      if (!b.success || b.data.meta.profile !== profile || (releaseId !== undefined && b.data.meta.release_id !== releaseId) || !eligible(b.data.data, profile, b.data.meta.release_id, b.data.meta.ruleset_version) || b.data.data.facility_id !== id) throw fail(releaseId !== undefined && b.success && b.data.meta.release_id !== releaseId ? 'restricted' : 'invalid-contract', 'Local V2 detail response was rejected.');
      return { location: mapWireLocation(b.data.data), releaseId: b.data.meta.release_id, profile };
    } catch (e) { if (e && typeof e === 'object' && 'kind' in e) throw e; if (e instanceof DOMException && e.name === 'AbortError') throw fail('aborted', 'Local V2 request was aborted.'); if (e instanceof TypeError) throw fail('network', 'Local V2 request could not connect.'); throw fail('invalid-contract', 'Local V2 response could not be read safely.'); }
  }
}
