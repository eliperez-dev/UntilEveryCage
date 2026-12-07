import { z } from 'zod';
import { TAXONOMY_PRIMARY_KEYS } from '../../domain/taxonomy';
import type { PublicReleaseIdentity } from '../../api/PublicReleaseRepository';
import type { JsonMapCollection } from '../../design-lab/components/jsonMapFallback';
import { coarseAreaCenter } from './coarseArea';

const position = z.tuple([z.number().finite().min(-74).max(-28), z.number().finite().min(-34).max(6)]);
const ring = z.array(position).min(4).max(100_000).refine(p => p[0]![0] === p[p.length - 1]![0] && p[0]![1] === p[p.length - 1]![1]);
const polygon = z.array(ring).min(1).max(500);
const boundary = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Polygon'), coordinates: polygon }).strict(),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).min(1).max(500) }).strict(),
]);
const member = z.object({ id: z.string().uuid(), categoryKeys: z.array(z.enum(TAXONOMY_PRIMARY_KEYS)).min(1).max(6) }).strict();
const municipality = z.object({ code: z.string().regex(/^\d{7}$/), name: z.string().min(1).max(200),
  uf: z.string().regex(/^[A-Z]{2}$/), point: position, boundary, members: z.array(member).min(1).max(5000) }).strict();
const schema = z.object({ schemaVersion: z.literal('uec-municipality-references-v1'),
  releaseId: z.string().min(1).max(160), manifestSha256: z.string().regex(/^[a-f0-9]{64}$/),
  suppressionGeneration: z.number().int().nonnegative(), artifactSha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  candidate: z.boolean(), attribution: z.string().max(500), municipalities: z.array(municipality).max(6000) }).strict();
export type MunicipalityReference = z.infer<typeof municipality>;
export type MunicipalityReferences = z.infer<typeof schema>;

export function parseMunicipalityReferences(value: unknown): MunicipalityReferences {
  const result = schema.parse(value), codes = new Set<string>(), ids = new Set<string>();
  for (const group of result.municipalities) {
    if (codes.has(group.code)) throw new Error('Duplicate municipality.');
    codes.add(group.code);
    for (const member of group.members) {
      if (ids.has(member.id)) throw new Error('Duplicate reference member.');
      ids.add(member.id);
    }
  }
  if (ids.size > 5000 || (ids.size && (!result.artifactSha256 || !result.attribution))) throw new Error('Invalid reference artifact.');
  return result;
}
export function municipalityReleaseMatches(data: MunicipalityReferences, identity: PublicReleaseIdentity | null | undefined): boolean {
  return !!identity && data.releaseId === identity.releaseId && data.manifestSha256 === identity.manifestSha256
    && data.suppressionGeneration === identity.suppressionGeneration;
}
/** Display-only coarse records join the same native index and shared-point
 * renderer as ordinary pins. This never changes a record's facility geometry. */
export function mergeMunicipalityReferences(collection: JsonMapCollection, groups: readonly MunicipalityReference[]): JsonMapCollection {
  if (!groups.length) return collection;
  const existing = new Set(collection.features.map(feature => feature.properties.facility_id ?? feature.properties.key ?? feature.id));
  const references = groups.flatMap(group => {
    const members = group.members.filter(member => !existing.has(member.id));
    if (!members.length) return [];
    const center = coarseAreaCenter(group.boundary, group.point);
    const cosLatitude = Math.cos(center[1] * Math.PI / 180);
    return members.map(member => ({ type: 'Feature' as const, id: member.id,
      geometry: { type: 'Point' as const, coordinates: center },
      properties: { key: member.id, facility_id: member.id, kind: 'reference', precision: 'locality_reference_coarse',
        weight: 1, country_code: 'BR', source_id: 'br.sif.registered', category_key: member.categoryKeys[0],
        category_keys: member.categoryKeys, municipality_code: group.code, cosLatitude },
    }));
  });
  return references.length ? { ...collection, features: [...collection.features, ...references] } : collection;
}
