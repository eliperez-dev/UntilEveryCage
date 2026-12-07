/**
 * Runtime boundary for the V2 public API.
 * Keep this deliberately independent from DOM/map code so the future
 * TypeScript frontend can replace it with generated types without changing
 * publication semantics.
 */
export const V2_PROFILES = Object.freeze(['official', 'secondary', 'community']);
export const V2_SOURCE_TYPES = Object.freeze(['official', 'secondary', 'user_submitted']);
export const V2_DISPLAY_PRECISIONS = Object.freeze(['exact', 'city', 'source_reported', 'approximate', 'unmapped']);
export const V2_GEOMETRY_ORIGINS = Object.freeze([
    'source_coordinates', 'provider_derived', 'verified_coarse_reference',
    'provider_geocode', 'city_reference', 'unmapped'
]);
const V2_GEOMETRY_FIELDS = new Set([
    'origin', 'method', 'source_precision', 'provider', 'provider_status',
    'provider_queried_at', 'confidence', 'confidence_band',
    'coordinate_review_status', 'reference_source_id', 'reference_source',
    'evidence_kind', 'evidence_id'
]);
export const V2_LIFECYCLE_STATUSES = Object.freeze([
    'active_observed',
    'explicitly_closed',
    'not_seen_recently',
    'status_unknown'
]);
export const V2_TAXONOMY_PRIMARY_KEYS = Object.freeze([
    'animal_keeping_and_production', 'slaughter', 'processing_and_preparation',
    'research_and_animal_use', 'other_regulated_premises', 'unclassified'
]);
export const V2_LOCATION_FIELDS = Object.freeze([
    'facility_id', 'canonical_name', 'country_code', 'city', 'category',
    'taxonomy_display_category', 'taxonomy_primary_categories', 'taxonomy_leaf_activities', 'taxonomy_assignments',
    'publication_profile', 'factual_review_status', 'privacy_screening_status',
    'project_approval', 'reviewer_role', 'publication_warning', 'display_precision', 'geometry_provenance',
    'latitude', 'longitude', 'first_observed_at', 'last_observed_at',
    'observation_count', 'lifecycle_status', 'source_type', 'source_rights_status',
    'provenance_source', 'release_id', 'release_ruleset_version',
    'provenance_source_id', 'provenance_source_name', 'provenance_source_url',
    'provenance_retrieved_at', 'search_match', 'search_match_detail'
]);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasString = (record, field) => typeof record[field] === 'string' && record[field].length > 0;
const hasNullableString = (record, field) => record[field] === null || typeof record[field] === 'string';
const isDateTime = value => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const isHttpUrl = value => {
    try {
        const protocol = new URL(value).protocol;
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
};

export function validateV2Location(record) {
    if (!isObject(record)) throw new TypeError('V2 location must be an object');
    const expected = new Set(V2_LOCATION_FIELDS);
    if (Object.keys(record).some(field => !expected.has(field))) {
        throw new TypeError('V2 location contains an unsupported field');
    }
    if (Object.hasOwn(record, 'search_match') && !['exact', 'words', 'partial', 'similar'].includes(record.search_match)) {
        throw new TypeError('V2 location has invalid search_match');
    }
    if (Object.hasOwn(record, 'search_match_detail')) {
        const detail = record.search_match_detail;
        if (!isObject(detail) || Object.keys(detail).length !== 2
            || !['name','location','category','establishment_id','alternate_name','source_classification','source'].includes(detail.kind)
            || !hasString(detail, 'value') || [...detail.value].length > 160) {
            throw new TypeError('V2 location has invalid search_match_detail');
        }
    }
    for (const field of ['facility_id', 'country_code', 'category', 'publication_profile', 'factual_review_status',
        'privacy_screening_status', 'project_approval', 'display_precision', 'lifecycle_status', 'source_type',
        'release_id', 'release_ruleset_version', 'provenance_source_id', 'provenance_source_name',
        'provenance_source_url', 'provenance_retrieved_at', 'source_rights_status']) {
        if (!hasString(record, field)) throw new TypeError(`V2 location missing ${field}`);
    }
    for (const field of ['canonical_name', 'city', 'reviewer_role']) {
        if (!hasNullableString(record, field)) throw new TypeError(`V2 location has invalid ${field}`);
    }
    for (const field of ['first_observed_at', 'last_observed_at', 'provenance_source']) {
        if (!hasNullableString(record, field)) throw new TypeError(`V2 location has invalid ${field}`);
    }
    for (const field of ['latitude', 'longitude', 'observation_count']) {
        if (record[field] !== null && typeof record[field] !== 'number') throw new TypeError(`V2 location has invalid ${field}`);
    }
    if (record.observation_count !== null && (!Number.isInteger(record.observation_count) || record.observation_count < 0)) {
        throw new TypeError('V2 location has invalid observation_count');
    }
    for (const field of ['latitude', 'longitude']) {
        if (record[field] !== null && !Number.isFinite(record[field])) throw new TypeError(`V2 location has invalid ${field}`);
    }
    for (const field of ['first_observed_at', 'last_observed_at', 'provenance_retrieved_at']) {
        if (record[field] !== null && !isDateTime(record[field])) throw new TypeError(`V2 location has invalid ${field}`);
    }
    if (!hasNullableString(record, 'publication_warning')) throw new TypeError('V2 location has invalid publication_warning');
    if (!V2_PROFILES.includes(record.publication_profile)) throw new TypeError('V2 location has invalid publication_profile');
    if (!/^[A-Z]{2}$/.test(record.country_code)) throw new TypeError('V2 location has invalid country_code');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(record.facility_id)) throw new TypeError('V2 location has invalid facility_id');
    if (!isHttpUrl(record.provenance_source_url)) throw new TypeError('V2 location has invalid provenance_source_url');
    if (!V2_SOURCE_TYPES.includes(record.source_type)) throw new TypeError('V2 location has invalid source_type');
    if (!V2_DISPLAY_PRECISIONS.includes(record.display_precision)) throw new TypeError('V2 location has invalid display_precision');
    if (!isObject(record.geometry_provenance) ||
        Object.keys(record.geometry_provenance).some(field => !V2_GEOMETRY_FIELDS.has(field)) ||
        !V2_GEOMETRY_ORIGINS.includes(record.geometry_provenance.origin) ||
        Object.entries(record.geometry_provenance).some(([field, value]) =>
            field !== 'origin' && (typeof value !== 'string' || value.length > 200))) {
        throw new TypeError('V2 location has invalid geometry_provenance');
    }
    if (record.geometry_provenance.provider_queried_at !== undefined &&
        !isDateTime(record.geometry_provenance.provider_queried_at)) {
        throw new TypeError('V2 location has invalid geometry_provenance.provider_queried_at');
    }
    if (!V2_LIFECYCLE_STATUSES.includes(record.lifecycle_status)) throw new TypeError('V2 location has invalid lifecycle_status');
    if (!V2_TAXONOMY_PRIMARY_KEYS.includes(record.taxonomy_display_category) ||
        !Array.isArray(record.taxonomy_primary_categories) ||
        !record.taxonomy_primary_categories.every(key => V2_TAXONOMY_PRIMARY_KEYS.includes(key)) ||
        !Array.isArray(record.taxonomy_leaf_activities) || !Array.isArray(record.taxonomy_assignments)) {
        throw new TypeError('V2 location has invalid taxonomy classification');
    }
    if (record.privacy_screening_status !== 'passed') throw new TypeError('V2 location is not privacy eligible');
    if (record.project_approval !== 'approved' && record.publication_profile !== 'community') {
        throw new TypeError('V2 curated location is not project approved');
    }
    if (record.factual_review_status === 'unreviewed' && record.publication_profile === 'community' &&
        record.publication_warning !== 'Unreviewed community claim — not verified by Until Every Cage') {
        throw new TypeError('unreviewed community location is missing its publication warning');
    }
    if ((record.latitude === null) !== (record.longitude === null) ||
        (record.display_precision === 'unmapped' && (record.latitude !== null || record.longitude !== null)) ||
        (record.display_precision !== 'unmapped' && (record.latitude === null || record.longitude === null))) {
        throw new TypeError('V2 location has an invalid coordinate/display precision combination');
    }
    return record;
}

export function validateV2Envelope(body) {
    if (!isObject(body) || body.api_version !== 'v2' || !isObject(body.meta)) {
        throw new TypeError('V2 response envelope is invalid');
    }
    if (!Array.isArray(body.data) && !isObject(body.data)) throw new TypeError('V2 response data is invalid');
    const records = Array.isArray(body.data) ? body.data : [body.data];
    if (records.length && !V2_PROFILES.includes(body.meta.profile)) {
        throw new TypeError('V2 response has invalid profile');
    }
    records.forEach(record => {
        validateV2Location(record);
        if (record.publication_profile !== body.meta.profile) {
            throw new TypeError('V2 location publication_profile differs from response profile');
        }
    });
    return body;
}
