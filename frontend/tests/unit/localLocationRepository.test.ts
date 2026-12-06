import{describe,expect,it,vi}from'vitest';import{LocalLocationRepository}from'../../src/api/LocalLocationRepository';
const row={facility_id:'550e8400-e29b-41d4-a716-446655440000',canonical_name:'Local V2 Fixture',city:'North Coast',country_code:'DK',category:'dairy',source_type:'official',publication_profile:'official',factual_review_status:'reviewed',privacy_screening_status:'passed',project_approval:'approved',reviewer_role:null,publication_warning:null,display_precision:'city',latitude:55,longitude:10,first_observed_at:null,last_observed_at:'2026-01-01T00:00:00Z',observation_count:1,lifecycle_status:'active_observed',provenance_source_id:'source-1',provenance_source:null,provenance_source_name:'Synthetic local source',provenance_source_url:'https://example.test/source',provenance_retrieved_at:'2026-01-01T00:00:00Z',source_rights_status:'cleared',release_id:'rel-1',release_ruleset_version:'rules-1'};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});const envelope=(data=[row],meta={release_id:'rel-1',ruleset_version:'rules-1',profile:'official',next_cursor:null,coverage_note:'Local promoted release.'})=>({data,api_version:'v2',meta});
describe('LocalLocationRepository',()=>{it('maps a valid Rust-shaped envelope',async()=>{const result=await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope()))).list();expect(result.locations[0]).toMatchObject({id:row.facility_id,name:'Local V2 Fixture',lat:55});});it('fails closed when no release is promoted',async()=>{await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([],{release_id:null,profile:'official',coverage_note:'No promoted release.'})))).list()).rejects.toMatchObject({kind:'no-release'});});it('classifies server failures as unavailable',async()=>{await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response({},503))).list()).rejects.toMatchObject({kind:'unavailable',status:503});});it('rejects malformed or restricted payloads',async()=>{await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response({...envelope(),api_version:'v1'}))).list()).rejects.toMatchObject({kind:'invalid-contract'});await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{...row,privacy_screening_status:'failed'}])))).list()).rejects.toMatchObject({kind:'invalid-contract'});});});
describe('LocalLocationRepository query contract', () => {
  it('pins the public list to the requested release and rejects a different response release', async () => {
    const fetcher = vi.fn().mockResolvedValue(response(envelope()));
    const result = await new LocalLocationRepository(fetcher).list('official', {}, undefined, 'rel-1');
    expect(new URL(String(fetcher.mock.calls[0]?.[0]), 'https://example.test').searchParams.get('release_id')).toBe('rel-1');
    expect(result.releaseId).toBe('rel-1');

    const otherRelease = vi.fn().mockResolvedValue(response(envelope([row], { ...envelope().meta, release_id: 'rel-2' })));
    await expect(new LocalLocationRepository(otherRelease).list('official', {}, undefined, 'rel-1')).rejects.toMatchObject({ kind: 'restricted' });
  });

  it('passes server-side search, region, supported filters, and opaque cursor', async () => {
    const fetcher = vi.fn().mockResolvedValue(response(envelope([], { ...envelope().meta, next_cursor: 'cursor-2' })));
    const result = await new LocalLocationRepository(fetcher).list('official', { q: 'North Coast', country_code: 'DK', region: 'North Coast', category: 'dairy', category_keys: ['slaughter', 'processing_and_preparation'], source_type: 'official', display_precision: 'city', lifecycle_status: 'active_observed', min_lon: 8, min_lat: 54, max_lon: 13, max_lat: 58, cursor: 'cursor-1' });
    const request = String(fetcher.mock.calls[0]?.[0]);
    expect(request).toContain('profile=official');
    expect(request).toContain('q=North+Coast');
    expect(request).toContain('country_code=DK');
    expect(request).toContain('region=North+Coast');
    expect(request).toContain('category=dairy');
    expect(request).toContain('category_keys=slaughter%2Cprocessing_and_preparation');
    expect(request).toContain('source_type=official');
    expect(request).toContain('display_precision=city');
    expect(request).toContain('lifecycle_status=active_observed');
    expect(request).toContain('min_lon=8');
    expect(request).toContain('max_lat=58');
    expect(request).toContain('cursor=cursor-1');
    expect(result.nextCursor).toBe('cursor-2');
  });
  it('retains compatibility offset while allowing the preferred cursor to remain explicit', async () => {
    const fetcher = vi.fn().mockResolvedValue(response(envelope([], { ...envelope().meta, next_cursor: null })));
    await new LocalLocationRepository(fetcher).list('official', { offset: 20, limit: 10 });
    const request = String(fetcher.mock.calls[0]?.[0]);
    expect(request).toContain('offset=20');
    expect(request).toContain('limit=10');
    expect(request).not.toContain('cursor=');
  });

  it('keeps global search and bounded viewport queries separate', async () => {
    const globalFetcher = vi.fn().mockResolvedValue(response(envelope()));
    const viewportFetcher = vi.fn().mockResolvedValue(response(envelope()));
    await new LocalLocationRepository(globalFetcher).list('official', { q: 'North Coast' });
    await new LocalLocationRepository(viewportFetcher).list('official', { min_lon: 8, min_lat: 54, max_lon: 13, max_lat: 58 });
    const globalRequest = new URL(String(globalFetcher.mock.calls[0]?.[0]), 'https://example.test');
    const viewportRequest = new URL(String(viewportFetcher.mock.calls[0]?.[0]), 'https://example.test');
    expect(globalRequest.searchParams.get('q')).toBe('North Coast');
    expect(['min_lon', 'min_lat', 'max_lon', 'max_lat'].some(key => globalRequest.searchParams.has(key))).toBe(false);
    expect(viewportRequest.searchParams.has('q')).toBe(false);
    expect(['min_lon', 'min_lat', 'max_lon', 'max_lat'].every(key => viewportRequest.searchParams.has(key))).toBe(true);
  });
  it('distinguishes a generated name placeholder from an identical source-provided name', async () => {
    const body = { ...envelope(), data: [{ ...row, canonical_name: null }, { ...row, facility_id: '550e8400-e29b-41d4-a716-446655440001', canonical_name: 'Name not provided' }] };
    const result = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(body))).list();
    expect(result.locations).toMatchObject([
      { name: 'Name not provided', nameProvided: false },
      { name: 'Name not provided', nameProvided: true },
    ]);
  });
});

describe('current V2 wire edge cases', () => {
  const detailMeta = { release_id: 'rel-1', ruleset_version: 'rules-1', release_created_at: '2026-01-01T00:00:00Z', profile: 'official' };
  it('accepts a public DBA list published as one long alternate name', async () => {
    const alternateNames = [Array.from({ length: 16 }, (_, index) => `Synthetic DBA ${index + 1}`).join(', ')];
    const data = { ...row, alternate_names: alternateNames };
    const body = { api_version: 'v2', meta: detailMeta, data };
    const result = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(body))).detail(row.facility_id);
    expect(result.location.sourceFacts?.alternateNames).toEqual(alternateNames);
  });
  for (const length of [248, 324]) it(`preserves a ${length}-character provider attribution in list and detail`, async () => {
    const provider = 'Synthetic source reference attribution; '.repeat(12).slice(0, length);
    const record = { ...row, geometry_provenance: { origin: 'verified_coarse_reference', provider, reference_source_id: 'synthetic-reference' } };
    const list = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([record])))).list();
    expect(list.locations[0]?.evidence?.geometryProvenance?.provider).toBe(provider);
    const detail = await new LocalLocationRepository(vi.fn().mockResolvedValue(response({ api_version: 'v2', meta: detailMeta, data: record }))).detail(row.facility_id, 'official');
    expect(detail.location.evidence?.geometryProvenance?.provider).toBe(provider);
  });
  it('keeps provider attribution bounded at 500 characters in list and detail', async () => {
    const record = { ...row, geometry_provenance: { origin: 'verified_coarse_reference', provider: 'x'.repeat(501) } };
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([record])))).list()).rejects.toMatchObject({ kind: 'invalid-contract' });
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response({ api_version: 'v2', meta: detailMeta, data: record }))).detail(row.facility_id, 'official')).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
  it('accepts five geometry precision states, preserves allowlisted provenance, and rejects unexpected payload fields', async () => {
    const provenance = { origin: 'provider_derived', method: 'provider_geocode', source_precision: 'municipality', provider: 'Example', provider_status: 'accepted', confidence_band: 'high', evidence_id: 'evidence-1' };
    const reported = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, display_precision: 'source_reported', geometry_provenance: { ...provenance, origin: 'source_coordinates' } }])))).list();
    expect(reported.locations[0]?.evidence).toMatchObject({ displayPrecision: 'source_reported', geometryProvenance: { origin: 'source_coordinates', evidence_id: 'evidence-1' } });
    const approximate = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, display_precision: 'approximate', geometry_provenance: provenance }])))).list();
    expect(approximate.locations[0]?.evidence?.displayPrecision).toBe('approximate');
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, geometry_provenance: { origin: 'provider_derived', raw_provider_response: 'private' } }])))).list()).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
  it('accepts the bounded public reference-source label length emitted by the release projection', async () => {
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{
      ...row,
      geometry_provenance: { origin: 'city_reference', reference_source: 'r'.repeat(366) },
    }])))).list()).resolves.toMatchObject({ locations: [{ evidence: { geometryProvenance: { origin: 'city_reference' } } }] });
  });
  it('accepts a null canonical name and exposes an explicit safe display label', async () => {
    const fetcher = vi.fn().mockResolvedValue(response(envelope([{ ...row, canonical_name: null }])));
    await expect(new LocalLocationRepository(fetcher).list()).resolves.toMatchObject({ locations: [{ name: 'Name not provided' }] });
  });
  it('classifies structured server failures for first-class UI states', async () => {
    const unavailable = vi.fn().mockResolvedValue(new Response(JSON.stringify({ api_version: 'v2', error: { code: 'database_pool_unavailable', message: 'database unavailable' } }), { status: 503 }));
    await expect(new LocalLocationRepository(unavailable).list()).rejects.toMatchObject({ kind: 'unavailable', code: 'database_pool_unavailable', status: 503 });
    const restricted = vi.fn().mockResolvedValue(new Response(JSON.stringify({ api_version: 'v2', error: { code: 'location_not_found', message: 'location not found' } }), { status: 404 }));
    await expect(new LocalLocationRepository(restricted).detail(row.facility_id)).rejects.toMatchObject({ kind: 'restricted', code: 'location_not_found', status: 404 });
  });
  it('accepts additive taxonomy on lists, preserves the legacy category, and normalizes unknown keys safely', async () => {
    const taxonomy = {
      taxonomy_display_category: 'slaughter',
      taxonomy_primary_categories: ['processing_and_preparation', 'slaughter'],
      taxonomy_leaf_activities: [{ key: 'animal-slaughter', label: 'Animal slaughter' }],
      taxonomy_assignments: [{
        primary_key: 'slaughter', leaf_key: 'animal-slaughter', leaf_label: 'Animal slaughter',
        source_code_reference: 'table-1', source_label_reference: 'column-2', source_code: 'SH', source_label: 'Slaughterhouse',
        method: 'direct', status: 'mapped', taxonomy_version: 'uec-taxonomy-v1', crosswalk_version: 'dk-smiley-v1',
        ruleset_version: 'release-rules-v1', observation_id: 'observation-1', source_record_id: 'record-1', artifact_id: 'artifact-1',
      }],
    };
    const result = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, ...taxonomy }])))).list();
    expect(result.locations[0]).toMatchObject({
      category: 'dairy', taxonomy: {
        displayCategory: 'slaughter', primaryCategories: ['slaughter', 'processing_and_preparation'],
        leafActivities: [{ key: 'animal-slaughter', label: 'Animal slaughter' }],
        assignments: [{ method: 'direct', status: 'mapped', sourceCode: 'SH', sourceLabel: 'Slaughterhouse', taxonomyVersion: 'uec-taxonomy-v1' }],
      },
    });
    const unknown = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, taxonomy_display_category: 'future-key', taxonomy_primary_categories: ['future-key'] }])))).list();
    expect(unknown.locations[0]?.taxonomy).toMatchObject({ displayCategory: 'unclassified', primaryCategories: ['unclassified'] });
  });
  it.each([404, 410])('fails closed with a safe restricted state for public list status %s', async status => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'suppressed', message: 'sensitive server detail' } }), { status }));
    await expect(new LocalLocationRepository(fetcher).list('official', {}, undefined, 'rel-1')).rejects.toMatchObject({ kind: 'restricted', status, message: 'This location snapshot is unavailable.' });
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('/api/v2/locations?');
  });
});

describe('community list safety', () => {
  const community = { ...row, source_type: 'user_submitted', publication_profile: 'community', factual_review_status: 'unreviewed', project_approval: 'pending', publication_warning: 'Unreviewed community claim — not verified by Until Every Cage' };
  const communityMeta = { ...envelope().meta, profile: 'community' };
  it('accepts screened unreviewed claims only in the explicit community profile and retains review context', async () => {
    const result = await new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([community], communityMeta)))).list('community');
    expect(result.locations[0]).toMatchObject({ evidence: { sourceType: 'user_submitted', factualReviewStatus: 'unreviewed', projectApproval: 'pending', publicationWarning: community.publication_warning, sourceUrl: row.provenance_source_url } });
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([community])))).list()).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
  it.each([{ privacy_screening_status: 'failed' }, { factual_review_status: 'rejected' }])('rejects unsafe community rows: %o', async (change) => {
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...community, ...change }], communityMeta)))).list('community')).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
  it('rejects a row profile that disagrees with the requested envelope', async () => {
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, publication_profile: 'community' }])))).list()).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
  it('rejects a non-web source URL before it can become a detail link', async () => {
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, provenance_source_url: 'javascript:alert(1)' }])))).list()).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
  it('retains source rights context and rejects unknown rights states', async () => {
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope()))).list()).resolves.toMatchObject({ locations: [{ evidence: { sourceRightsStatus: 'cleared', provenanceSource: null } }] });
    await expect(new LocalLocationRepository(vi.fn().mockResolvedValue(response(envelope([{ ...row, source_rights_status: 'restricted' }])))).list()).rejects.toMatchObject({ kind: 'invalid-contract' });
  });
});
