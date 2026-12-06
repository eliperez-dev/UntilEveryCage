"""Prepare/apply a reviewed municipality supplement without rewriting a release.

Dry-run is the default. Credentials come from UEC_DATABASE_URL; raw member rows
and payloads never appear in receipts. Existing base manifests stay untouched.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from .municipality_references import canonical, read_bindings, validate_descriptor, verify_release_bindings


def _decision_text(value: str | None, limit: int) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit and not any(ord(c) < 32 for c in value)


def _identity(connection, release_id: str, expected_database: str):
    if connection.execute('SELECT current_database()').fetchone()[0] != expected_database:
        raise ValueError('unexpected_target_database')
    row = connection.execute("""SELECT m.manifest::text,m.manifest_sha256,g.generation,
        r.profile,r.status,r.test_only,model.manifest_sha256
        FROM uec.releases r JOIN uec.release_manifests m USING(release_id)
        JOIN uec.public_discovery_read_models model USING(release_id)
        CROSS JOIN uec.public_suppression_generation g WHERE r.release_id=%s""", (release_id,)).fetchone()
    if not row or row[3] != 'official' or row[4] != 'promoted' or row[5] or row[1] != row[6]:
        raise ValueError('target_must_be_current_public_official_release')
    if hashlib.sha256(canonical(json.loads(row[0]))).hexdigest() != row[1]:
        raise ValueError('base_manifest_digest_mismatch')
    return row


def run(database_url: str, descriptor_path: Path, expected_database: str, *, apply: bool = False,
        actor: str | None = None, reference: str | None = None) -> dict:
    supplied = json.loads(descriptor_path.read_bytes())
    release_id = supplied.get('release_id')
    if not isinstance(release_id, str):
        raise ValueError('invalid_reference_release')
    with psycopg.connect(database_url) as connection:
        connection.execute('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE' + ('' if apply else ' READ ONLY'))
        connection.execute("SET LOCAL statement_timeout='30s'")
        connection.execute("SET LOCAL lock_timeout='5s'")
        if apply:
            connection.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", ('municipality-reference:' + release_id,))
        row = _identity(connection, release_id, expected_database)
        if supplied.get('prepared_source_release_id') != release_id or supplied.get('prepared_against_manifest_sha256') != row[1]:
            raise ValueError('reference_not_prepared_from_target_release')
        installed = connection.execute("SELECT to_regclass('uec.release_municipality_events') IS NOT NULL").fetchone()[0]
        prior = connection.execute("""SELECT event.decision,event.artifact_sha256,artifact.descriptor
            FROM uec.release_municipality_events event JOIN uec.release_municipality_artifacts artifact USING(release_id,artifact_sha256)
            WHERE event.release_id=%s ORDER BY event.created_at DESC,event.event_id DESC LIMIT 1""", (release_id,)).fetchone() if installed else None
        replay = bool(prior and prior[0] == 'activate' and prior[1] == supplied.get('artifact_sha256') and prior[2] == supplied)
        generation = supplied.get('prepared_against_suppression_generation') if replay else row[2]
        descriptor = validate_descriptor(descriptor_path, release_id, 'official', generation, require_publication_review=apply)
        verify_release_bindings(connection, release_id, read_bindings(descriptor_path, descriptor))
        review_ready = True
        try:
            validate_descriptor(descriptor_path, release_id, 'official', generation)
        except ValueError as error:
            if str(error) != 'reference_publication_review_pending':
                raise
            review_ready = False
        receipt = {'release_id': release_id, 'base_manifest_sha256': row[1],
                   'suppression_generation_before': row[2], 'artifact_sha256': descriptor['artifact_sha256'],
                   'municipalities': descriptor['municipality_count'], 'members': descriptor['member_count'],
                   'review_ready': review_ready, 'migration_installed': installed,
                   'database_changed': False, 'base_manifest_changed': False, 'facility_geometry_changed': False,
                   'status': 'already_active' if replay else 'ready_to_apply' if review_ready and installed else 'review_or_migration_pending'}
        if not apply or replay:
            return receipt
        if not installed:
            raise ValueError('municipality_component_migration_required')
        if not _decision_text(actor, 160) or not _decision_text(reference, 500):
            raise ValueError('attributable_activation_decision_required')
        # Serialize against restriction changes as well as other supplement operators.
        current = connection.execute('SELECT generation FROM uec.public_suppression_generation FOR UPDATE').fetchone()[0]
        if current != row[2]:
            raise ValueError('restriction_generation_changed')
        raw = (descriptor_path.parent / descriptor['artifact_file']).read_bytes()
        if hashlib.sha256(raw).hexdigest() != descriptor['artifact_sha256']:
            raise ValueError('reference_artifact_digest_mismatch')
        existing = connection.execute('SELECT descriptor,payload FROM uec.release_municipality_artifacts WHERE release_id=%s AND artifact_sha256=%s', (release_id, descriptor['artifact_sha256'])).fetchone()
        if existing and (existing[0] != descriptor or bytes(existing[1]) != raw):
            raise ValueError('existing_component_bytes_or_review_conflict')
        if not existing:
            connection.execute('INSERT INTO uec.release_municipality_artifacts(release_id,artifact_sha256,descriptor,payload) VALUES(%s,%s,%s,%s)', (release_id, descriptor['artifact_sha256'], Jsonb(descriptor), raw))
        connection.execute("INSERT INTO uec.release_municipality_events(release_id,artifact_sha256,base_manifest_sha256,decision,decision_actor,decision_reference) VALUES(%s,%s,%s,'activate',%s,%s)", (release_id, descriptor['artifact_sha256'], row[1], actor, reference))
        after = connection.execute('SELECT generation FROM uec.public_suppression_generation').fetchone()[0]
        return {**receipt, 'database_changed': True, 'status': 'activated', 'suppression_generation_after': after}


def withdraw(database_url: str, release_id: str, expected_database: str, artifact_sha256: str, actor: str, reference: str, *, apply: bool = False) -> dict:
    if not _decision_text(actor, 160) or not _decision_text(reference, 500):
        raise ValueError('attributable_withdrawal_required')
    with psycopg.connect(database_url) as connection:
        connection.execute('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE' + ('' if apply else ' READ ONLY'))
        connection.execute("SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'")
        if apply:
            connection.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", ('municipality-reference:' + release_id,))
        identity = _identity(connection, release_id, expected_database)
        current = connection.execute('SELECT decision,artifact_sha256 FROM uec.public_municipality_reference_components WHERE release_id=%s', (release_id,)).fetchone()
        if not current or current[1] != artifact_sha256:
            raise ValueError('unexpected_current_component')
        changed = apply and current[0] != 'withdraw'
        if changed:
            connection.execute("INSERT INTO uec.release_municipality_events(release_id,artifact_sha256,base_manifest_sha256,decision,decision_actor,decision_reference) VALUES(%s,%s,%s,'withdraw',%s,%s)", (release_id,artifact_sha256,identity[1],actor,reference))
        return {'release_id': release_id, 'artifact_sha256': artifact_sha256, 'database_changed': changed,
                'base_manifest_changed': False, 'status': 'withdrawn' if changed or current[0] == 'withdraw' else 'ready_to_withdraw'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--descriptor', type=Path)
    parser.add_argument('--expected-database', required=True)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--actor'); parser.add_argument('--decision-reference')
    parser.add_argument('--withdraw-release'); parser.add_argument('--expected-artifact-sha256')
    args = parser.parse_args()
    if not os.environ.get('UEC_DATABASE_URL'):
        parser.error('UEC_DATABASE_URL is required')
    if args.withdraw_release:
        if args.descriptor or not all([args.expected_artifact_sha256,args.actor,args.decision_reference]):
            parser.error('withdrawal requires release, artifact digest, actor and decision reference')
        result = withdraw(os.environ['UEC_DATABASE_URL'],args.withdraw_release,args.expected_database,args.expected_artifact_sha256,args.actor,args.decision_reference,apply=args.apply)
    else:
        if not args.descriptor: parser.error('--descriptor is required')
        result = run(os.environ['UEC_DATABASE_URL'],args.descriptor,args.expected_database,apply=args.apply,actor=args.actor,reference=args.decision_reference)
    print(json.dumps(result,sort_keys=True))


if __name__ == '__main__':
    main()
