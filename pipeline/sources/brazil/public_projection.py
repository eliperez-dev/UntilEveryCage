"""Retain a local, live-eligible v0 SIF projection for the municipality pilot.

Read-only repeatable-read capture; never a release or facility-location writer.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parents[3]


def capture(database_url: str, output: Path, *, release_id: str | None = None, expected_manifest_sha256: str | None = None) -> dict:
    if not output.resolve().is_relative_to((ROOT / 'data').resolve()):
        raise ValueError('projection_must_remain_in_ignored_data')
    proof_path = output.with_suffix('.eligibility.json')
    if output.exists() or proof_path.exists():
        raise ValueError('refusing_to_overwrite_retained_projection')
    contract = json.loads((ROOT / 'pipeline/contracts/development-baseline.json').read_bytes())
    if bool(release_id) != bool(expected_manifest_sha256):
        raise ValueError('release_and_expected_manifest_must_be_supplied_together')
    release_id = release_id or contract['release_id']
    expected_manifest_sha256 = expected_manifest_sha256 or contract['manifest_sha256']
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,159}', release_id) or not re.fullmatch(r'[a-f0-9]{64}', expected_manifest_sha256):
        raise ValueError('invalid_expected_release_identity')
    with psycopg.connect(database_url) as connection:
        connection.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
        connection.execute('SET LOCAL jit=off')
        row = connection.execute("""SELECT m.manifest_sha256, g.generation,
            COALESCE(r.summary->>'candidate_only'='true',false)
            FROM uec.public_discovery_read_models m JOIN uec.releases r USING(release_id)
            JOIN uec.release_manifests manifest ON manifest.release_id=m.release_id AND manifest.manifest_sha256=m.manifest_sha256
            CROSS JOIN uec.public_suppression_generation g
            WHERE m.release_id=%s AND r.profile='official' AND r.test_only IS NOT TRUE
              AND (r.status='promoted' OR EXISTS(SELECT 1 FROM uec.public_release_history h WHERE h.release_id=r.release_id AND h.profile=r.profile))""", (release_id,)).fetchone()
        if not row or row[0] != expected_manifest_sha256:
            raise ValueError('approved_baseline_identity_mismatch')
        view = 'public_discovery_api_candidate_read_model' if row[2] else 'public_discovery_api_read_model'
        records = connection.execute(sql.SQL("""SELECT p.facility_id::text,p.source_record_id::text,
            r.source_record_key,r.raw_fields->>'source_identifier',r.raw_fields->'normalized',
            p.canonical_name,p.city,p.classification_category,
            COALESCE((SELECT array_agg(DISTINCT a.primary_key ORDER BY a.primary_key)
              FROM uec.observation_taxonomy_assignment_sets s
              JOIN uec.observation_taxonomy_assignments a USING(assignment_set_id)
              WHERE s.observation_id=p.observation_id AND s.taxonomy_version='uec-taxonomy-v1'
                AND NOT EXISTS(SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
                  WHERE newer.observation_id=s.observation_id AND newer.taxonomy_version=s.taxonomy_version
                    AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))),
              ARRAY['unclassified']::text[])
            FROM uec.{} p JOIN uec.source_records r USING(source_record_id)
            WHERE p.release_id=%s AND p.provenance_source_id='br.sif.registered'
              AND NOT EXISTS(SELECT 1 FROM uec.public_access_restricted x WHERE x.source_record_id=p.source_record_id)
            ORDER BY p.facility_id LIMIT 5001""").format(sql.Identifier(view)), (release_id,)).fetchall()
        if not records or len(records) > 5000:
            raise ValueError('unexpected_public_projection_size')
        columns = ['facility_id', 'source_record_id', 'source_record_key', 'source_identifier',
                   'normalized', 'canonical_name', 'city', 'classification_category', 'category_keys']
        raw = json.dumps([dict(zip(columns, record)) for record in records], ensure_ascii=False).encode('utf-8')
        proof = {'proof': 'verified-public-projection', 'release_id': release_id,
                 'manifest_sha256': row[0], 'suppression_generation': row[1],
                 'eligible_records': len(records), 'projection': 'uec.' + view,
                 'transaction_isolation': 'repeatable_read',
                 'projection_sha256': hashlib.sha256(raw).hexdigest()}
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('xb') as stream:
        stream.write(raw)
    with proof_path.open('x', encoding='utf-8') as stream:
        json.dump(proof, stream, indent=2)
    return proof


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--release-id')
    parser.add_argument('--expected-manifest-sha256')
    args = parser.parse_args()
    if not os.environ.get('UEC_DATABASE_URL'):
        parser.error('UEC_DATABASE_URL is required')
    print(json.dumps(capture(os.environ['UEC_DATABASE_URL'], args.output, release_id=args.release_id, expected_manifest_sha256=args.expected_manifest_sha256)))


if __name__ == '__main__':
    main()
