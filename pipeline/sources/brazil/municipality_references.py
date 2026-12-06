"""Build a private, release-bound municipality reference artifact and review candidate.

No facility coordinates, release membership, approval or publication are changed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import io
import math
import re
import zipfile
from collections import Counter
from pathlib import Path
from uuid import UUID
from pyproj import CRS, Transformer

from .municipality_pilot import (ATTRIBUTION, ROOT, boundary, city_reference, contains,
                                 index_published, normalized, validate_public_proof)


def canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


def validate_geometry(shape: dict) -> None:
    if set(shape) != {'type', 'coordinates'} or shape['type'] not in {'Polygon', 'MultiPolygon'}:
        raise ValueError('invalid_reference_geometry')
    polygons = [shape['coordinates']] if shape['type'] == 'Polygon' else shape['coordinates']
    if not polygons or len(polygons) > 500:
        raise ValueError('invalid_reference_geometry')
    for polygon in polygons:
        if not polygon or len(polygon) > 500:
            raise ValueError('invalid_reference_polygon')
        for ring in polygon:
            if not 4 <= len(ring) <= 100000 or ring[0] != ring[-1]:
                raise ValueError('invalid_reference_ring')
            for point in ring:
                if len(point) != 2 or not all(isinstance(n, (int, float)) and math.isfinite(n) for n in point) or not (-74 <= point[0] <= -28 and -34 <= point[1] <= 6):
                    raise ValueError('invalid_reference_position')


def shapefile_boundary(path: Path, code: str) -> dict:
    import shapefile
    with zipfile.ZipFile(path) as archive:
        def read(suffix: str) -> bytes:
            names = [n for n in archive.namelist() if n.lower().endswith(suffix)]
            if len(names) != 1 or archive.getinfo(names[0]).file_size > 200 * 1024 * 1024:
                raise ValueError('unexpected_shapefile_archive')
            return archive.read(names[0])
        crs = CRS.from_wkt(read('.prj').decode('utf-8-sig'))
        if not crs.equals(CRS.from_epsg(4674), ignore_axis_order=True):
            raise ValueError('unexpected_shapefile_crs')
        transform = Transformer.from_crs(crs, 4326, always_xy=True, allow_ballpark=False)
        reader = shapefile.Reader(shp=io.BytesIO(read('.shp')), dbf=io.BytesIO(read('.dbf')), shx=io.BytesIO(read('.shx')), encoding='utf-8')
        matches = [row.shape.__geo_interface__ for row in reader.iterShapeRecords() if str(row.record.as_dict().get('CD_MUN')) == code]
    if len(matches) != 1:
        raise ValueError('shapefile_municipality_not_unique')
    def convert(value):
        if isinstance(value[0], (int, float)):
            return list(transform.transform(*value))
        return [convert(child) for child in value]
    shape = {'type': matches[0]['type'], 'coordinates': convert(matches[0]['coordinates'])}
    validate_geometry(shape)
    return shape


def build(records: list[dict], published: list[dict], references: dict, shapes: dict,
          identity: dict, provenance: list[dict]) -> tuple[dict, dict]:
    before, current = index_published(published), index_published(records)
    if before.keys() != current.keys():
        raise ValueError('baseline_and_published_sif_membership_differ')
    groups = {}
    excluded = Counter()
    seen_ids = set()
    for sif, record in current.items():
        n = record['normalized']
        key = (normalized(n.get('municipality')), normalized(n.get('state')))
        old = before[sif]['normalized']
        if key != (normalized(old.get('municipality')), normalized(old.get('state'))):
            raise ValueError('baseline_and_published_locality_differ')
        ref = references.get(key)
        if not ref:
            excluded['unresolved_locality'] += 1
            continue
        if not isinstance(record.get('city'), str) or not record['city'].strip():
            excluded['public_locality_unavailable'] += 1
            continue
        code, name, uf, point = ref
        shape = shapes.get(code)
        if not shape or not contains(point, shape):
            excluded['reference_outside_or_missing_boundary'] += 1
            continue
        validate_geometry(shape)
        UUID(record['source_record_id'])
        if record['facility_id'] in seen_ids:
            raise ValueError('duplicate_reference_member')
        seen_ids.add(record['facility_id'])
        if code not in groups:
            groups[code] = {'code': code, 'name': name, 'uf': uf, 'point': list(point),
                            'boundary': shape, 'members': []}
        groups[code]['members'].append({'id': record['facility_id'], 'sourceRecordId': record['source_record_id'], 'publicCity': record['city']})
    for group in groups.values():
        group['members'].sort(key=lambda member: member['id'])
    artifact = {'schemaVersion': 'uec-municipality-reference-artifact-v1',
                'releaseId': identity['release_id'], 'sourceId': 'br.sif.registered',
                'attribution': ATTRIBUTION, 'provenance': provenance,
                'municipalities': [groups[code] for code in sorted(groups)]}
    report = {'eligible_source_records': len(records), 'represented_records': len(seen_ids),
              'municipality_pins': len(groups), 'excluded_records': dict(excluded),
              'singleton_pins': sum(len(group['members']) == 1 for group in groups.values()),
              'maximum_records_per_pin': max((len(group['members']) for group in groups.values()), default=0),
              'facility_coordinates_assigned': 0, 'database_writes': False, 'publication_changed': False}
    return artifact, report


def validate_descriptor(path: Path, release_id: str, profile: str, generation: int, *, require_publication_review: bool = True) -> dict:
    """Publication gate for an explicitly reviewed, byte-bound private artifact."""
    descriptor = json.loads(path.read_bytes())
    if (set(descriptor) != {'schema_version','release_id','profile','artifact_file','artifact_sha256','artifact_bytes','source_id','municipality_count','member_count','attribution','provenance','prepared_source_release_id','prepared_against_manifest_sha256','prepared_against_suppression_generation','review'}
        or descriptor.get('schema_version') != 'uec-municipality-reference-manifest-v1'
        or descriptor.get('release_id') != release_id or descriptor.get('profile') != profile
        or profile != 'official' or descriptor.get('source_id') != 'br.sif.registered'
        or descriptor.get('prepared_against_suppression_generation') != generation):
        raise ValueError('reference_descriptor_identity_or_generation_mismatch')
    name = descriptor.get('artifact_file')
    if not isinstance(name, str) or Path(name).name != name or name != release_id + '.json':
        raise ValueError('invalid_reference_artifact_path')
    target = (path.parent / name).resolve()
    if not target.is_relative_to(path.parent.resolve()) or target.stat().st_size > 32 * 1024 * 1024:
        raise ValueError('invalid_reference_artifact_path_or_size')
    raw = target.read_bytes()
    if len(raw) != descriptor.get('artifact_bytes') or hashlib.sha256(raw).hexdigest() != descriptor.get('artifact_sha256'):
        raise ValueError('reference_artifact_digest_mismatch')
    artifact = json.loads(raw)
    if (set(artifact) != {'schemaVersion', 'releaseId', 'sourceId', 'attribution', 'provenance', 'municipalities'}
        or artifact['schemaVersion'] != 'uec-municipality-reference-artifact-v1'
        or artifact['releaseId'] != release_id or artifact['sourceId'] != descriptor['source_id']
        or artifact['attribution'] != descriptor.get('attribution') or artifact['provenance'] != descriptor.get('provenance')):
        raise ValueError('reference_artifact_contract_mismatch')
    ids, codes = set(), set()
    for group in artifact['municipalities']:
        if set(group) != {'code', 'name', 'uf', 'point', 'boundary', 'members'} or group['code'] in codes:
            raise ValueError('invalid_reference_group')
        codes.add(group['code']); validate_geometry(group['boundary'])
        if not contains(group['point'], group['boundary']) or not group['members']:
            raise ValueError('invalid_reference_containment_or_membership')
        for member in group['members']:
            if set(member) != {'id', 'sourceRecordId', 'publicCity'} or member['id'] in ids or not isinstance(member['publicCity'], str) or not member['publicCity'].strip():
                raise ValueError('duplicate_or_invalid_reference_member')
            UUID(member['id']); UUID(member['sourceRecordId']); ids.add(member['id'])
    if (len(ids) > 5000 or len(codes) > 6000 or len(ids) != descriptor.get('member_count')
        or len(codes) != descriptor.get('municipality_count')):
        raise ValueError('reference_count_mismatch')
    review = descriptor.get('review', {})
    if require_publication_review and (set(review) != {'publication_eligible','privacy','rights','geometry','actor','method_references','evidence_references'}
        or review.get('publication_eligible') is not True or review.get('privacy') != 'passed'
        or review.get('rights') != 'cleared' or review.get('geometry') != 'approved'
        or not isinstance(review.get('actor'), str) or not 1 <= len(review['actor']) <= 160
        or not review['actor'].strip() or any(ord(c)<32 for c in review['actor'])
        or any(not isinstance(review.get(key), list) or not 1 <= len(review[key]) <= 20
               or any(not isinstance(ref, str) or not 1 <= len(ref) <= 500 or any(ord(c)<32 for c in ref) for ref in review[key])
               for key in ['method_references','evidence_references'])):
        raise ValueError('reference_publication_review_pending')
    return descriptor


def read_bindings(path: Path, descriptor: dict) -> list[dict]:
    raw = (path.parent / descriptor['artifact_file']).read_bytes()
    if hashlib.sha256(raw).hexdigest() != descriptor['artifact_sha256']:
        raise ValueError('reference_artifact_digest_mismatch')
    return [{'id': member['id'], 'source_record_id': member['sourceRecordId'], 'city': member['publicCity']}
            for group in json.loads(raw)['municipalities'] for member in group['members']]


def verify_release_bindings(connection, release_id: str, bindings: list[dict]) -> None:
    invalid = connection.execute("""WITH expected AS (
      SELECT * FROM jsonb_to_recordset(%s::jsonb) AS member(id uuid,source_record_id uuid,city text)
    ), live AS MATERIALIZED (
      SELECT facility_id,source_record_id,city,provenance_source_id,
        (display_location IS NOT NULL AND display_precision<>'unmapped') AS mapped
      FROM uec.public_discovery_api_read_model WHERE release_id=%s
        AND facility_id IN (SELECT id FROM expected)
    ) SELECT count(*) FROM expected member
      WHERE NOT EXISTS(SELECT 1 FROM live current WHERE current.facility_id=member.id
        AND current.source_record_id=member.source_record_id AND current.city=member.city
        AND current.provenance_source_id='br.sif.registered' AND NOT current.mapped)
      OR EXISTS(SELECT 1 FROM live mapped WHERE mapped.facility_id=member.id AND mapped.mapped)
    """, (json.dumps(bindings), release_id)).fetchone()[0]
    if invalid:
        raise ValueError('reference_release_member_binding_mismatch')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['baseline', 'published', 'localities', 'boundaries', 'output_dir']:
        parser.add_argument('--' + name.replace('_', '-'), type=Path, required=True)
    parser.add_argument('--refinements', type=Path)
    parser.add_argument('--shapefile-boundary', action='append', default=[], metavar='CODE=ZIP')
    parser.add_argument('--expected-release-id')
    parser.add_argument('--expected-manifest-sha256')
    parser.add_argument('--target-release-id', help='Intended new release; defaults to the approved source release for private preview')
    args = parser.parse_args()
    if not args.output_dir.resolve().is_relative_to((ROOT / 'data').resolve()):
        raise ValueError('artifact_must_remain_in_ignored_data')
    raw = args.baseline.read_bytes(); records = json.loads(raw)
    proof = json.loads(args.baseline.with_suffix('.eligibility.json').read_bytes())
    contract = json.loads((ROOT / 'pipeline/contracts/development-baseline.json').read_bytes())
    if bool(args.expected_release_id) != bool(args.expected_manifest_sha256):
        raise ValueError('expected_release_and_manifest_must_be_supplied_together')
    expected = {'release_id': args.expected_release_id or contract['release_id'],
                'manifest_sha256': args.expected_manifest_sha256 or contract['manifest_sha256'],
                'suppression_generation': proof.get('suppression_generation')}
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,159}', expected['release_id']):
        raise ValueError('invalid_reference_release_id')
    if type(expected['suppression_generation']) is not int or expected['suppression_generation'] < 0:
        raise ValueError('invalid_public_projection_generation')
    validate_public_proof(proof, expected, raw, len(records))
    target_release_id = args.target_release_id or proof['release_id']
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,159}', target_release_id):
        raise ValueError('invalid_reference_target_release_id')
    national = json.loads(args.boundaries.read_bytes())
    if national.get('type') != 'FeatureCollection' or national.get('crs'):
        raise ValueError('unexpected_national_boundary_contract')
    shapes = {}
    for feature in national['features']:
        code = str(feature['properties']['codarea'])
        if code in shapes or len(code) != 7 or not code.isdigit():
            raise ValueError('duplicate_or_invalid_boundary_code')
        shapes[code] = feature['geometry']
    paths = [args.boundaries]
    if args.refinements:
        for path in sorted(args.refinements.glob('ibge-boundary-*-maximum.raw')):
            code = path.name.split('-')[2]
            shapes[code] = boundary(path, code)
            paths.append(path)
    for specification in args.shapefile_boundary:
        code, file = specification.split('=', 1)
        if len(code) != 7 or not code.isdigit():
            raise ValueError('invalid_shapefile_municipality_code')
        path = Path(file)
        shapes[code] = shapefile_boundary(path, code)
        paths.append(path)
    provenance = []
    for path in paths:
        metadata = json.loads(path.with_suffix('.metadata.json').read_bytes())
        if metadata['sha256'] != hashlib.sha256(path.read_bytes()).hexdigest():
            raise ValueError('boundary_capture_digest_mismatch')
        provenance.append({key: metadata[key] for key in ['url', 'retrieved_at_utc', 'sha256', 'bytes']})
        provenance[-1]['vintage'] = '2025' if path.suffix == '.raw' and '2025' in path.name else '2022'
        if '2025' in path.name:
            provenance[-1]['method'] = 'Exact CD_MUN selection from IBGE shapefile; EPSG:4674 to EPSG:4326, always_xy, no ballpark; no geometry simplification'
    provenance.append({'source': 'IBGE Cidade 2022, EPSG:4674 to EPSG:4326; always_xy; no ballpark',
                       'sha256': hashlib.sha256(args.localities.read_bytes()).hexdigest()})
    artifact, report = build(records, json.loads(args.published.read_bytes()), city_reference(args.localities), shapes,
                             {**proof, 'release_id': target_release_id}, provenance)
    encoded = canonical(artifact)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    target = args.output_dir / (artifact['releaseId'] + '.json')
    if any(path.exists() for path in [target, args.output_dir / 'municipality-reference-artifact.json', args.output_dir / 'candidate-report.json']):
        raise ValueError('refusing_to_overwrite_reference_candidate')
    with target.open('xb') as stream:
        stream.write(encoded)
    descriptor = {'schema_version': 'uec-municipality-reference-manifest-v1',
                  'release_id': artifact['releaseId'], 'profile': 'official',
                  'artifact_file': target.name, 'artifact_sha256': hashlib.sha256(encoded).hexdigest(),
                  'artifact_bytes': len(encoded), 'source_id': artifact['sourceId'],
                  'municipality_count': report['municipality_pins'], 'member_count': report['represented_records'],
                  'attribution': ATTRIBUTION, 'provenance': provenance,
                  'prepared_source_release_id': proof['release_id'],
                  'prepared_against_manifest_sha256': proof['manifest_sha256'],
                  'prepared_against_suppression_generation': proof['suppression_generation'],
                  'review': {'privacy': 'pending', 'rights': 'pending', 'geometry': 'pending',
                             'publication_eligible': False, 'actor': '', 'method_references': [], 'evidence_references': []}}
    with (args.output_dir / 'municipality-reference-artifact.json').open('xb') as stream:
        stream.write(canonical(descriptor))
    with (args.output_dir / 'candidate-report.json').open('xb') as stream:
        stream.write(canonical(report))
    print(json.dumps({**report, 'artifact_sha256': descriptor['artifact_sha256'], 'artifact_bytes': len(encoded), 'review': 'pending'}))


if __name__ == '__main__':
    main()
