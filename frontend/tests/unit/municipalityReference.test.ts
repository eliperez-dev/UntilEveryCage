import { describe, expect, it, vi } from 'vitest';
import { mergeMunicipalityReferences, municipalityReleaseMatches, parseMunicipalityReferences } from '../../src/features/locations/municipalityReference';
import { MunicipalityReferenceRepository } from '../../src/api/MunicipalityReferenceRepository';
import { createPublicOverlapIndex } from '../../src/design-lab/components/publicPinOverlap';
import { representedMappedCount } from '../../src/design-lab/components/mapWorkspace';
import { GeoJSONVT, type Supercluster } from '@maplibre/geojson-vt';

const fixture = () => ({ schemaVersion: 'uec-municipality-references-v1', releaseId: 'fixture', manifestSha256: 'a'.repeat(64),
  suppressionGeneration: 7, artifactSha256: 'b'.repeat(64), candidate: false, attribution: 'Synthetic geography attribution',
  municipalities: [{ code: '9999999', name: 'Fixture', uf: 'SP', point: [-46, -23],
    boundary: { type: 'Polygon', coordinates: [[[-47, -24], [-45, -24], [-45, -22], [-47, -24]]] },
    members: [1, 2].map(n => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, categoryKeys: ['unclassified'] })),
  }],
});
const identity = { releaseId: 'fixture', manifestSha256: 'a'.repeat(64), suppressionGeneration: 7 };
describe('municipality references', () => {
  it('joins coarse members and ordinary pins in one native collection and the existing cyan shared-point index', () => {
    const groups = parseMunicipalityReferences(fixture()).municipalities;
    const ordinary = { type: 'Feature' as const, id: '00000000-0000-4000-8000-000000000003',
      geometry: { type: 'Point' as const, coordinates: [-46.01, -23] as [number, number] },
      properties: { key: '00000000-0000-4000-8000-000000000003', kind: 'source-coordinate', weight: 1 } };
    const collection = mergeMunicipalityReferences({ type: 'FeatureCollection', features: [ordinary] }, groups);
    expect(collection.features).toHaveLength(3);
    expect(collection.features[0]).toBe(ordinary);
    expect(representedMappedCount(collection)).toBe(3);
    const index = createPublicOverlapIndex(collection), member = groups[0]!.members[0]!;
    expect(index.group(member.id)).toHaveLength(2);
    expect(index.sharedGroups()).toHaveLength(1);
    expect(collection.features[1]!.properties).toMatchObject({ key: member.id, kind: 'reference', precision: 'locality_reference_coarse', weight: 1 });
    const native = new GeoJSONVT(collection as GeoJSON.FeatureCollection<GeoJSON.Point>, {
      cluster: true, extent: 8192, buffer: 128,
      clusterOptions: { minZoom: 0, maxZoom: 8, extent: 8192, radius: 800, nodeSize: 64 },
    });
    const hierarchy = (native as unknown as { tileIndex: Supercluster }).tileIndex;
    const cluster = hierarchy.getClusters([-180, -90, 180, 90], 4)[0]!;
    expect(cluster.properties.point_count).toBe(3);
    const leaves = hierarchy.getLeaves(cluster.properties.cluster_id, 3, 0);
    expect(leaves.some(feature => feature.properties!.kind === 'source-coordinate')).toBe(true);
    expect(leaves.filter(feature => feature.properties!.municipality_code === '9999999')).toHaveLength(2);
    expect(hierarchy.getClusters([-180, -90, 180, 90], 9)).toHaveLength(3);
  });
  it('retains singleton coarse records and never duplicates an already mapped member', () => {
    const groups = parseMunicipalityReferences(fixture()).municipalities;
    const first = mergeMunicipalityReferences({ type: 'FeatureCollection', features: [] }, groups);
    const repeated = mergeMunicipalityReferences(first, groups);
    expect(repeated.features).toHaveLength(2);
    groups[0]!.members.pop();
    const singleton = mergeMunicipalityReferences({ type: 'FeatureCollection', features: [] }, groups);
    expect(singleton.features).toHaveLength(1);
    expect(createPublicOverlapIndex(singleton).sharedGroups()).toHaveLength(0);
  });
  it('rejects duplicate members, open boundaries and invalid reference points', () => {
    const duplicate = fixture(); duplicate.municipalities.push({ ...duplicate.municipalities[0]!, code: '8888888' });
    expect(() => parseMunicipalityReferences(duplicate)).toThrow();
    const open = fixture(); open.municipalities[0]!.boundary.coordinates[0]![3] = [-46, -23];
    expect(() => parseMunicipalityReferences(open)).toThrow();
    const outside = fixture(); outside.municipalities[0]!.point = [0, 0];
    expect(() => parseMunicipalityReferences(outside)).toThrow();
  });
  it('binds the response to release, manifest and current restrictions', () => {
    const value = parseMunicipalityReferences(fixture());
    expect(municipalityReleaseMatches(value, identity)).toBe(true);
    expect(municipalityReleaseMatches(value, { ...identity, suppressionGeneration: 8 })).toBe(false);
    expect(municipalityReleaseMatches(value, { ...identity, releaseId: 'other' })).toBe(false);
    expect(municipalityReleaseMatches(value, { ...identity, manifestSha256: 'c'.repeat(64) })).toBe(false);
  });
  it('rejects private lineage and raw facility fields in the public response', () => {
    const value = fixture(); Object.assign(value.municipalities[0]!.members[0]!, { sourceRecordId: 'private-lineage', address: 'synthetic address' });
    expect(() => parseMunicipalityReferences(value)).toThrow();
  });
  it('requires a hashed attributed artifact for nonempty membership', () => {
    expect(() => parseMunicipalityReferences({ ...fixture(), artifactSha256: null })).toThrow();
    expect(parseMunicipalityReferences({ ...fixture(), artifactSha256: null, municipalities: [] }).municipalities).toEqual([]);
  });
  it('uses a no-store API request and rejects a changed identity', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ api_version: 'v2', data: fixture() }) } as Response));
    const repository = new MunicipalityReferenceRepository(fetcher);
    await repository.get(identity, { q: 'Fixture %', country_code: 'BR', category_keys: ['unclassified'] }, new AbortController().signal);
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/v2/map/municipality-references?'); expect(url).toContain('q=Fixture+%25');
    expect(options.cache).toBe('no-store'); expect(options.credentials).toBe('omit');
    await expect(repository.get({ ...identity, suppressionGeneration: 8 }, {}, new AbortController().signal)).rejects.toThrow('identity');
  });
  it('allows an older API without references and fails closed on a service error', async () => {
    const missing = new MunicipalityReferenceRepository(async () => ({ status: 404 } as Response));
    expect((await missing.get(identity, {}, new AbortController().signal)).municipalities).toEqual([]);
    const unavailable = new MunicipalityReferenceRepository(async () => ({ status: 503, ok: false } as Response));
    await expect(unavailable.get(identity, {}, new AbortController().signal)).rejects.toThrow('unavailable');
  });
  it('uses a bounded record lookup for previews and validates the public UUID before fetching', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ api_version: 'v2', data: fixture() }) } as Response));
    const repository = new MunicipalityReferenceRepository(fetcher), id = fixture().municipalities[0]!.members[0]!.id;
    await repository.get(identity, {}, new AbortController().signal, id);
    const [url] = fetcher.mock.calls[0] as unknown as [string];
    expect(url).toContain(`facility_id=${id}`);
    await expect(repository.get(identity, {}, new AbortController().signal, 'invalid-id')).rejects.toThrow('identity');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
