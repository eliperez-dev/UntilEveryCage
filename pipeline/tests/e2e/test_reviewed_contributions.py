"""Reviewed publication acceptance on an explicitly disposable, verified v0 copy.

Only synthetic contribution text is written; facility/source membership is unchanged.
No source payload, contact, token, or record identity is printed or committed.
"""
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import time
import unittest
import urllib.error
import urllib.request
import uuid
from urllib.parse import quote

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parents[3]


class ReviewedContributionAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dsn = os.environ.get('UEC_REVIEWED_CONTRIBUTIONS_TEST_DATABASE_URL')
        binary = os.environ.get('UEC_COMMUNITY_TEST_BINARY')
        if not cls.dsn or not binary:
            raise unittest.SkipTest('requires an explicitly assigned disposable v0 copy and built API')
        config = psycopg.conninfo.conninfo_to_dict(cls.dsn)
        if config.get('host') not in ('127.0.0.1', 'localhost') or not config.get('dbname', '').endswith('_community_dev'):
            raise RuntimeError('requires a task-owned disposable community development copy')
        baseline = json.loads((ROOT / 'pipeline/contracts/development-baseline.json').read_text(encoding='utf-8'))
        cls.release = baseline['release_id']
        with psycopg.connect(cls.dsn) as db:
            if db.execute('SELECT current_database()').fetchone()[0] != config['dbname']:
                raise RuntimeError('connected database does not match the assigned disposable copy')
            actual = db.execute('SELECT manifest_sha256 FROM uec.release_manifests WHERE release_id=%s', (cls.release,)).fetchone()
            if not actual or actual[0] != baseline['manifest_sha256']:
                raise RuntimeError('v0 baseline identity does not match')
            count = db.execute('SELECT count(*) FROM uec.map_facilities_public_discovery_read_model WHERE release_id=%s', (cls.release,)).fetchone()[0]
            if count != baseline['expected']['public_rows']:
                raise RuntimeError('v0 public membership does not match')
            cls.target, cls.source, cls.country = db.execute('SELECT facility_id,source_record_id,country_code FROM uec.map_facilities_public_discovery_read_model WHERE release_id=%s ORDER BY facility_id LIMIT 1', (cls.release,)).fetchone()
            cls.membership = db.execute('SELECT (SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)').fetchone()
        cls.token = secrets.token_urlsafe(48)
        # Exercise the documented restricted runtime grants, not a superuser
        # shortcut for the service's intake/publication queries.
        cls.role = 'community_test_' + secrets.token_hex(6)
        password = secrets.token_urlsafe(32)
        with psycopg.connect(cls.dsn, autocommit=True) as db:
            db.execute(sql.SQL('CREATE ROLE {} LOGIN PASSWORD {}').format(sql.Identifier(cls.role), sql.Literal(password)))
            db.execute(sql.SQL('GRANT USAGE ON SCHEMA uec TO {}').format(sql.Identifier(cls.role)))
            for tables, permissions in [
                ('community_submissions,community_contributions', 'SELECT,INSERT,UPDATE'),
                ('community_submission_contacts,community_contribution_versions', 'SELECT,INSERT,DELETE'),
                ('community_submission_events', 'SELECT,INSERT'),
                ('map_facilities_public_discovery_read_model,releases,public_discovery_read_models,release_manifests', 'SELECT'),
            ]:
                relations = sql.SQL(',').join(sql.Identifier('uec', table) for table in tables.split(','))
                db.execute(sql.SQL('GRANT {} ON {} TO {}').format(sql.SQL(permissions), relations, sql.Identifier(cls.role)))
        cls.addClassCleanup(cls.drop_role)
        service_dsn = f"postgresql://{quote(cls.role)}:{quote(password)}@127.0.0.1:{config.get('port', '5432')}/{quote(config['dbname'])}?sslmode=disable"
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
        cls.origin = f'http://127.0.0.1:{port}'
        env = {k: v for k, v in os.environ.items() if not k.startswith('UEC_')}
        env.update(UEC_DATABASE_URL=cls.dsn, UEC_RUNTIME_MODE='development', UEC_BIND_HOST='127.0.0.1', PORT=str(port),
                   UEC_COMMUNITY_DATABASE_URL=service_dsn,
                   UEC_COMMUNITY_ENABLED='true', UEC_COMMUNITY_PUBLIC_ENABLED='true', UEC_COMMUNITY_OPERATOR_TOKEN=cls.token,
                   UEC_COMMUNITY_RETENTION_DAYS='30', UEC_COMMUNITY_CONTACT_RETENTION_DAYS='7', UEC_COMMUNITY_RECEIPT_DAYS='14',
                   UEC_COMMUNITY_DAILY_INTAKE_CAP='1000', UEC_COMMUNITY_PENDING_CAP='1000')
        cls.process = subprocess.Popen([str(Path(binary).resolve())], cwd=ROOT, env=env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                      creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        cls.addClassCleanup(cls.stop)
        for _ in range(150):
            try:
                urllib.request.urlopen(cls.origin + '/health/live', timeout=1).close(); return
            except OSError:
                if cls.process.poll() is not None: raise RuntimeError('owned test API failed to start')
                time.sleep(.1)
        raise RuntimeError('owned test API did not become live')

    @classmethod
    def stop(cls):
        if cls.process.poll() is None:
            cls.process.terminate(); cls.process.wait(timeout=10)

    @classmethod
    def drop_role(cls):
        with psycopg.connect(cls.dsn, autocommit=True) as db:
            db.execute(sql.SQL('DROP OWNED BY {}').format(sql.Identifier(cls.role)))
            db.execute(sql.SQL('DROP ROLE {}').format(sql.Identifier(cls.role)))

    def setUp(self):
        self.receipts = []

    def tearDown(self):
        for receipt in self.receipts:
            self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition", {'action': 'remove', 'reason_code': 'privacy'}, self.token)

    def request(self, path, body=None, token=None):
        headers = {'Content-Type': 'application/json'}
        if token: headers['Authorization'] = 'Bearer ' + token
        req = urllib.request.Request(self.origin + path, data=None if body is None else json.dumps(body).encode(), headers=headers)
        try: response = urllib.request.urlopen(req, timeout=30)
        except urllib.error.HTTPError as error: response = error
        with response:
            return response.status, json.loads(response.read())

    def submit(self, **extra):
        code, receipt = self.request('/api/community/submissions', dict(kind='evidence', target_record_id=str(self.target),
            title='Synthetic contribution', description='Synthetic public research context.',
            source_url='https://example.test/report', private_note='SYNTHETIC_PRIVATE_NOTE',
            contact_email='synthetic@example.test', publication_consent=True, consent=True, **extra))
        self.assertEqual(code, 201)
        self.receipts.append(receipt)
        return receipt

    def screen(self, receipt):
        code, _ = self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition", {'action': 'screen', 'reason_code': 'eligible'}, self.token)
        self.assertEqual(code, 200)

    def publish(self, receipt, **extra):
        draft = dict(title='Synthetic approved report', body='Synthetic approved explanation.',
                     source_urls=['https://example.test/report'], review_outcome='corroborated',
                     review_summary='Synthetic reviewer checked the source and facility association.', target_release_id=self.release)
        draft.update(extra)
        return self.request(f"/api/private/community/submissions/{receipt['submission_id']}/publish", draft, self.token)

    def test_review_publish_browse_version_withdraw_and_private_boundaries(self):
        receipt = self.submit()
        self.assertEqual(self.publish(receipt)[0], 400)
        self.screen(receipt)
        self.assertEqual(self.request(f"/api/private/community/submissions/{receipt['submission_id']}/publish", {}, receipt['receipt_secret'])[0], 404)
        self.assertEqual(self.publish(receipt, source_urls=['javascript:alert(1)'])[0], 400)
        self.assertEqual(self.publish(receipt, review_summary='')[0], 400)
        code, publication = self.publish(receipt)
        self.assertEqual(code, 200)
        identity = publication['contribution_id']
        path = '/api/community/contributions/' + identity
        code, post = self.request(path)
        self.assertEqual(code, 200)
        self.assertEqual(post['body'], 'Synthetic approved explanation.')
        self.assertEqual(post['reviewer_role'], 'project_reviewer')
        self.assertEqual(post['dataset_approval'], 'separate')
        public = json.dumps(post)
        for secret in ['SYNTHETIC_PRIVATE_NOTE', 'synthetic@example.test', receipt['receipt_secret'], receipt['submission_id']]:
            self.assertNotIn(secret, public)
        code, feed = self.request('/api/community/contributions?facility_id=' + str(self.target) + '&release_id=' + self.release)
        self.assertEqual(code, 200)
        self.assertTrue(any(item['contribution_id'] == identity for item in feed['contributions']))
        code, status = self.request('/api/community/status', dict(submission_id=receipt['submission_id'], receipt_secret=receipt['receipt_secret']))
        self.assertEqual(code, 200); self.assertTrue(status['public_contribution_url'].endswith(identity))
        # Re-review hides the old public version until the new exact version is approved.
        self.screen(receipt)
        self.assertEqual(self.request(path)[0], 404)
        code, revised = self.publish(receipt, body='Synthetic revised public explanation.')
        self.assertEqual(code, 200); self.assertEqual(revised['contribution_id'], identity); self.assertEqual(revised['version'], 2)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_contribution_versions WHERE contribution_id=%s', (identity,)).fetchone()[0], 2)
        self.assertEqual(self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition", {'action':'remove','reason_code':'privacy'}, self.token)[0], 200)
        self.assertEqual(self.request(path)[0], 404)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_contribution_versions WHERE contribution_id=%s', (identity,)).fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT (SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)').fetchone(), self.membership)

    def test_consent_is_not_inferred_and_source_restriction_hides_all_surfaces(self):
        # Older private submissions cannot become public through the new workflow.
        code, old = self.request('/api/community/submissions', {'kind':'evidence', 'target_record_id':str(self.target), 'description':'Synthetic legacy private explanation', 'consent':True})
        self.assertEqual(code, 201); self.receipts.append(old); self.screen(old)
        self.assertEqual(self.publish(old)[0], 400)
        receipt = self.submit(); self.screen(receipt)
        code, post = self.publish(receipt); self.assertEqual(code, 200)
        with psycopg.connect(self.dsn) as db:
            db.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES(%s,'public_access_revoked','privacy','ethics-v1','synthetic-community-acceptance')", (self.source,))
        try:
            self.assertEqual(self.request('/api/community/contributions/' + post['contribution_id'])[0], 404)
            code, feed = self.request('/api/community/contributions?facility_id=' + str(self.target))
            self.assertEqual(code, 200); self.assertEqual(feed['contributions'], [])
            self.assertEqual(self.publish(receipt)[0], 400)
            code, status = self.request('/api/community/status', dict(submission_id=receipt['submission_id'],receipt_secret=receipt['receipt_secret']))
            self.assertEqual(code,200); self.assertNotIn('public_contribution_url',status)
        finally:
            # Only this disposable clone's synthetic event is removed. The frozen
            # reference and source backup are never connected to this test.
            with psycopg.connect(self.dsn) as db:
                db.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES(%s,'public_access_restored','privacy','ethics-v1','synthetic-community-acceptance')", (self.source,))

    def test_pagination_and_private_intake_retention_do_not_erase_approved_versions(self):
        identities = []
        for _ in range(3):
            receipt = self.submit(); self.screen(receipt)
            code, post = self.publish(receipt); self.assertEqual(code, 200); identities.append(post['contribution_id'])
        code, first = self.request('/api/community/contributions?limit=2&facility_id=' + str(self.target))
        self.assertEqual(code, 200); self.assertEqual(len(first['contributions']), 2)
        from urllib.parse import urlencode
        code, second = self.request('/api/community/contributions?' + urlencode(dict(limit=2, facility_id=str(self.target), before=first['next_cursor'])))
        self.assertEqual(code, 200)
        self.assertFalse(set(item['contribution_id'] for item in first['contributions']) & set(item['contribution_id'] for item in second['contributions']))
        receipt = self.receipts[-1]
        with psycopg.connect(self.dsn) as db:
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '31 days' WHERE submission_id=%s", (receipt['submission_id'],))
        self.assertEqual(self.request('/api/private/community/maintenance', {}, self.token)[0], 200)
        self.assertEqual(self.request('/api/community/contributions/' + identities[-1])[0], 200)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT claim::text FROM uec.community_submissions WHERE submission_id=%s', (receipt['submission_id'],)).fetchone()[0], '{}')

    def test_retention_cannot_republish_a_held_contribution(self):
        receipt = self.submit(); self.screen(receipt)
        code, post = self.publish(receipt); self.assertEqual(code, 200)
        self.assertEqual(self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition", {'action':'hold','reason_code':'other'}, self.token)[0], 200)
        with psycopg.connect(self.dsn) as db:
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '31 days' WHERE submission_id=%s", (receipt['submission_id'],))
        self.assertEqual(self.request('/api/private/community/maintenance', {}, self.token)[0], 200)
        self.assertEqual(self.request('/api/community/contributions/' + post['contribution_id'])[0], 404)


if __name__ == '__main__': unittest.main()
