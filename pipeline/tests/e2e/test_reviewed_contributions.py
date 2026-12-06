"""Reviewed publication acceptance on an explicitly disposable, verified v0 copy.

Only synthetic contribution text is written; facility/source membership is unchanged.
No source payload, contact, token, or record identity is printed or committed.
"""
import concurrent.futures
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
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
        cls.second_operator = secrets.token_urlsafe(48)
        cls.legacy_operator = secrets.token_urlsafe(48)
        cls.maintenance_operator = secrets.token_urlsafe(48)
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
                ('community_maintenance_state', 'SELECT,INSERT,UPDATE'),
                ('community_email_outbox', 'SELECT'),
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
                   UEC_COMMUNITY_ENABLED='true', UEC_COMMUNITY_PUBLIC_ENABLED='true', UEC_COMMUNITY_OPERATOR_TOKEN=cls.legacy_operator,
                   UEC_COMMUNITY_OPERATORS=json.dumps([{'id':'moderator-a','label':'Moderator A','token':cls.token,'public_name':'Project team'}, {'id':'moderator-b','label':'Moderator B','token':cls.second_operator,'public_name':'Project team'}, {'id':'maintenance','label':'Maintenance','token':cls.maintenance_operator}]),
                   UEC_COMMUNITY_RETENTION_DAYS='30', UEC_COMMUNITY_CONTACT_RETENTION_DAYS='7', UEC_COMMUNITY_RECEIPT_DAYS='14',
                   UEC_COMMUNITY_DAILY_INTAKE_CAP='1000', UEC_COMMUNITY_PENDING_CAP='1000')
        cls.runtime_env=env.copy()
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
        self.review_tokens = {}
        self.publication_submissions = {}

    def tearDown(self):
        for receipt in self.receipts:
            self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition", {'action': 'remove', 'reason_code': 'privacy'}, self.token)

    def request(self, path, body=None, token=None):
        if body is not None and token in (self.token,self.second_operator,self.legacy_operator):
            body=dict(body)
            submission=None
            if path.endswith('/disposition') and body.get('action') not in ('remove','restrict'):
                submission=path.split('/')[-2]
            elif path.endswith('/thread'):
                submission=self.publication_submissions.get(path.split('/')[-2])
            if submission and 'expected_review_token' not in body:
                if submission not in self.review_tokens:
                    code,context=self.request(f'/api/private/community/submissions/{submission}/publication',token=token)
                    if code==200:self.review_tokens[submission]=context['review_token']
                if submission in self.review_tokens:body['expected_review_token']=self.review_tokens[submission]
        headers = {'Content-Type': 'application/json'}
        if token: headers['Authorization'] = 'Bearer ' + token
        req = urllib.request.Request(self.origin + path, data=None if body is None else json.dumps(body).encode(), headers=headers)
        for attempt in range(2):
            try: response = urllib.request.urlopen(req, timeout=30)
            except urllib.error.HTTPError as error: response = error
            with response:
                status, result = response.status, json.loads(response.read())
                retry_after = response.headers.get('Retry-After', '60')
            # Exercise the real outer limiter instead of weakening it for a
            # larger acceptance suite. Admission-cap failures remain assertions.
            if status == 429 and result.get('error', {}).get('code') == 'rate_limited' and attempt == 0:
                time.sleep(min(60, max(1, float(retry_after))))
                continue
            if status==200 and 'review_token' in result:
                submission=result.get('submission_id')
                if not submission and path.endswith('/publish'):submission=path.split('/')[-2]
                if not submission and path.endswith('/thread'):submission=self.publication_submissions.get(result.get('contribution_id'))
                if submission:
                    self.review_tokens[submission]=result['review_token']
                    if 'contribution_id' in result:self.publication_submissions[result['contribution_id']]=submission
            return status, result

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

    def approval_body(self, receipt, **extra):
        code,context=self.request(f"/api/private/community/submissions/{receipt['submission_id']}/publication",token=self.token)
        draft = dict(title='Synthetic approved report', body='Synthetic approved explanation.',
                     source_urls=['https://example.test/report'], review_outcome='corroborated',
                     review_summary='Synthetic reviewer checked the source and facility association.', target_release_id=self.release,
                     request_id=str(uuid.uuid4()),privacy_checked=True,public_posting_approved=True,
                     expected_review_token=context.get('review_token') if code==200 else 'a'*64)
        draft.update(extra)
        return draft

    def publish(self, receipt, **extra):
        draft=self.approval_body(receipt,**extra)
        return self.request(f"/api/private/community/submissions/{receipt['submission_id']}/publish", draft, self.token)

    def report(self, contribution, reason='other'):
        code, receipt=self.request('/api/community/submissions',dict(kind='report',target_contribution_id=contribution,
            report_reason=reason,description='SYNTHETIC_PRIVATE_REPORT',consent=True,publication_consent=False))
        self.assertEqual(code,201);self.receipts.append(receipt);return receipt

    def test_moderator_authorship_is_authenticated_immutable_and_retry_safe(self):
        route='/api/private/community/posts'
        submission=dict(kind='general',title='Synthetic team announcement',description='Synthetic project welcome.',
                        public_username='Project team',contact_email='private-staff@example.test',publication_consent=True,consent=True)
        request=dict(request_id=str(uuid.uuid4()),submission=submission)
        for token in (None,self.legacy_operator,self.maintenance_operator):
            self.assertEqual(self.request(route,request,token)[0],404)
        for token in (self.legacy_operator,self.maintenance_operator):
            code,queue=self.request('/api/private/community/submissions?limit=1',token=token)
            self.assertEqual(code,200);self.assertFalse(queue['operator']['posting_enabled'])
            self.assertIsNone(queue['operator']['public_name'])
        self.assertEqual(self.request('/api/community/submissions',{**submission,'author_role':'moderator'})[0],400)
        code,visitor=self.request('/api/community/submissions',submission)
        self.assertEqual(code,201);self.receipts.append(visitor)
        approve=dict(title=submission['title'],body=submission['description'],source_urls=[],review_outcome='not_applicable',
                     review_summary='Synthetic privacy and content check.',target_release_id=None,public_username='Project team')
        code,visitor_post=self.publish(visitor,**approve);self.assertEqual(code,200)
        code,public=self.request('/api/community/contributions/'+visitor_post['contribution_id'])
        self.assertEqual(code,200);self.assertEqual(public['author_role'],'community')
        code,staff=self.request(route,request,self.token)
        self.assertEqual(code,201);self.assertNotIn('receipt_secret',staff);self.receipts.append(staff)
        self.assertEqual(staff['submission_id'],request['request_id'])
        code,replay=self.request(route,request,self.token);self.assertEqual(code,200)
        self.assertEqual(replay['submission_id'],staff['submission_id'])
        self.assertEqual(self.request(route,{**request,'submission':{**submission,'description':'Changed body'}},self.token)[0],409)
        self.assertEqual(self.request(route,{**request,'submission':{**submission,'contact_email':'different@example.test'}},self.token)[0],409)
        self.assertEqual(self.request(route,request,self.second_operator)[0],409)
        self.assertEqual(self.request(route,{**request,'submission':{**submission,'public_username':'Someone else'}},self.token)[0],400)
        self.assertEqual(self.request(route,{**request,'submission':{**submission,'author_role':'moderator'}},self.token)[0],400)
        code,queue=self.request('/api/private/community/submissions?limit=50',token=self.token)
        self.assertEqual(code,200)
        self.assertEqual(next(row for row in queue['submissions'] if row['submission_id']==staff['submission_id'])['author_role'],'moderator')
        with psycopg.connect(self.dsn) as db:
            count,events,receipt=db.execute("SELECT (SELECT count(*) FROM uec.community_submissions WHERE submission_id=%s),(SELECT count(*) FROM uec.community_submission_events WHERE submission_id=%s AND action='received'),receipt_secret_sha256 FROM uec.community_submissions WHERE submission_id=%s",(staff['submission_id'],)*3).fetchone()
            self.assertEqual((count,events,receipt),(1,1,None))
            with self.assertRaises(psycopg.errors.RaiseException):
                db.execute("UPDATE uec.community_submissions SET moderator_operator_id='moderator-a' WHERE submission_id=%s",(visitor['submission_id'],))
            db.rollback()
        approval=self.approval_body(staff,**approve)
        self.assertEqual(self.request('/api/private/community/submissions/'+staff['submission_id']+'/publish',approval,self.maintenance_operator)[0],404)
        self.assertEqual(self.request('/api/private/community/submissions/'+staff['submission_id']+'/publish',approval,self.legacy_operator)[0],404)
        code,topic=self.publish(staff,**approve);self.assertEqual(code,200)
        topic_id=topic['contribution_id']
        code,public=self.request('/api/community/contributions/'+topic_id)
        self.assertEqual(code,200);self.assertEqual(public['author_role'],'moderator')
        for private in ('moderator_operator_id','moderator_request_sha256','receipt_secret','contact_email'):
            self.assertNotIn(private,public)
        reply=dict(request_id=str(uuid.uuid4()),submission=dict(kind='reply',parent_contribution_id=topic_id,
                   description='Synthetic team reply.',public_username='Project team',publication_consent=True,consent=True))
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=2) as workers:
            results=list(workers.map(lambda _:self.request(route,reply,self.token),range(2)))
        self.assertEqual(sorted(code for code,_ in results),[200,201])
        reply_receipt=results[0][1];self.receipts.append(reply_receipt)
        code,_=self.publish(reply_receipt,body='Synthetic team reply.',source_urls=[],review_outcome='inconclusive',target_release_id=None,public_username='Project team')
        self.assertEqual(code,200)
        code,replies=self.request('/api/community/contributions/'+topic_id+'/replies')
        self.assertEqual(code,200);self.assertEqual(len(replies['contributions']),1)
        self.assertEqual(replies['contributions'][0]['author_role'],'moderator')
        self.assertEqual(self.request('/api/private/community/contributions/'+topic_id+'/thread',dict(replies_closed=True),self.token)[0],200)
        self.assertEqual(self.request(route,{**reply,'request_id':str(uuid.uuid4())},self.token)[0],409)
        # Approved staff attribution survives ordinary private-payload expiry.
        with psycopg.connect(self.dsn) as db:
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '31 days' WHERE submission_id=%s",(staff['submission_id'],))
        self.assertEqual(self.request('/api/private/community/maintenance',{},self.token)[0],200)
        code,public=self.request('/api/community/contributions/'+topic_id)
        self.assertEqual(code,200);self.assertEqual(public['author_role'],'moderator')
        self.assertEqual(self.request(route,request,self.token)[0],409)
        with psycopg.connect(self.dsn) as db:
            claim,proof=db.execute('SELECT claim,moderator_request_sha256 FROM uec.community_submissions WHERE submission_id=%s',(staff['submission_id'],)).fetchone()
            self.assertEqual(claim,{});self.assertIsNone(proof)
            self.assertEqual(db.execute('SELECT (SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)').fetchone(),self.membership)
        self.assertEqual(self.request('/api/private/community/submissions/'+staff['submission_id']+'/disposition',dict(action='remove',reason_code='privacy'),self.token)[0],200)
        self.assertEqual(self.request('/api/community/contributions/'+topic_id)[0],404)
        self.assertEqual(self.request(route,request,self.token)[0],409)

    def test_180_day_retention_tracking_extension_warning_and_2000_pending_cap(self):
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        env={**self.runtime_env,'PORT':str(port),'UEC_COMMUNITY_RETENTION_DAYS':'180','UEC_COMMUNITY_CONTACT_RETENTION_DAYS':'180','UEC_COMMUNITY_RECEIPT_DAYS':'180','UEC_COMMUNITY_DAILY_INTAKE_CAP':'200','UEC_COMMUNITY_PENDING_CAP':'2000'}
        process=subprocess.Popen([os.environ['UEC_COMMUNITY_TEST_BINARY']],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        previous=self.origin;fixture_ids=[]
        try:
            self.origin=f'http://127.0.0.1:{port}'
            for _ in range(150):
                try:urllib.request.urlopen(self.origin+'/health/live',timeout=1).close();break
                except OSError:
                    if process.poll() is not None:raise RuntimeError('Owned 180-day runtime exited.')
                    time.sleep(.1)
            else:raise RuntimeError('Owned 180-day runtime did not start.')
            receipt=self.submit()
            with psycopg.connect(self.dsn) as db:
                row=db.execute("SELECT round(extract(epoch FROM (receipt_expires_at-created_at))/86400) FROM uec.community_submissions WHERE submission_id=%s",(receipt['submission_id'],)).fetchone()
                self.assertEqual(row[0],180)
                db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '151 days',receipt_expires_at=now()-interval '121 days' WHERE submission_id=%s",(receipt['submission_id'],))
                db.execute("UPDATE uec.community_submission_contacts SET expires_at=now()-interval '144 days' WHERE submission_id=%s",(receipt['submission_id'],))
                db.execute((ROOT/'pipeline/migrations/132_community_180_day_retention.sql').read_text(encoding='utf-8'))
                self.assertTrue(db.execute('SELECT expires_at>now() FROM uec.community_submission_contacts WHERE submission_id=%s',(receipt['submission_id'],)).fetchone()[0])
            code,status=self.request('/api/community/status',dict(submission_id=receipt['submission_id'],receipt_secret=receipt['receipt_secret']));self.assertEqual(code,200)
            queue=self.request('/api/private/community/submissions?limit=50',token=self.token)[1]
            self.assertTrue(next(row for row in queue['submissions'] if row['submission_id']==receipt['submission_id'])['expiry_warning'])
            health=self.request('/api/private/community/health',token=self.token)[1];self.assertGreaterEqual(health['queue']['expiring_soon'],1)
            self.assertEqual(self.request('/api/private/community/maintenance',{},self.token)[0],200)
            self.assertEqual(self.request('/api/community/status',dict(submission_id=receipt['submission_id'],receipt_secret=receipt['receipt_secret']))[0],200)
            # Fill only the pending pool, with older synthetic rows so the daily
            # limit cannot accidentally make this assertion pass.
            with psycopg.connect(self.dsn) as db:
                pending=db.execute("SELECT count(*) FROM uec.community_submissions WHERE status IN ('received','held')").fetchone()[0]
                self.assertLessEqual(pending,2000)
                fixture_ids=[r[0] for r in db.execute("INSERT INTO uec.community_submissions(submission_id,kind,status,claim,created_at,receipt_expires_at) SELECT gen_random_uuid(),'general','received','{}',now()-interval '2 days',now()+interval '180 days' FROM generate_series(1,%s) RETURNING submission_id",(2000-pending,))]
            code,limited=self.request('/api/community/submissions',dict(kind='general',title='Synthetic cap',description='Synthetic pending-cap check',consent=True));self.assertEqual(code,429);self.assertEqual(limited['error']['code'],'community_intake_limited')
            with psycopg.connect(self.dsn) as db:db.execute('DELETE FROM uec.community_submissions WHERE submission_id=ANY(%s)',(fixture_ids,))
            fixture_ids=[]
            public=self.submit();code,post=self.publish(public);self.assertEqual(code,200)
            with psycopg.connect(self.dsn) as db:
                for item in [receipt,public]:db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '181 days',receipt_expires_at=now()-interval '1 day' WHERE submission_id=%s",(item['submission_id'],))
            self.assertEqual(self.request('/api/private/community/maintenance',{},self.token)[0],200)
            self.assertEqual(self.request('/api/community/status',dict(submission_id=receipt['submission_id'],receipt_secret=receipt['receipt_secret']))[0],404)
            self.assertEqual(self.request('/api/community/contributions/'+post['contribution_id'])[0],200)
            with psycopg.connect(self.dsn) as db:
                self.assertEqual(db.execute('SELECT claim::text FROM uec.community_submissions WHERE submission_id=%s',(receipt['submission_id'],)).fetchone()[0],'{}')
                self.assertEqual(db.execute('SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=%s',(receipt['submission_id'],)).fetchone()[0],0)
        finally:
            if fixture_ids:
                with psycopg.connect(self.dsn) as db:db.execute('DELETE FROM uec.community_submissions WHERE submission_id=ANY(%s)',(fixture_ids,))
            if process.poll() is None:process.terminate();process.wait(timeout=10)
            self.origin=previous

    def test_general_discussions_use_content_review_and_share_moderated_reply_controls(self):
        code,receipt=self.request('/api/community/submissions',dict(kind='general',title='Synthetic general question',description='Synthetic idea for discussion',country_code='FR',publication_consent=True,consent=True,public_username='Synthetic Reader'))
        self.assertEqual(code,201);self.receipts.append(receipt)
        self.assertEqual(self.request('/api/community/contributions?types=general')[0],200)
        draft=self.approval_body(receipt,review_outcome='not_applicable',target_release_id=None,country_code='FR')
        path=f"/api/private/community/submissions/{receipt['submission_id']}/publish"
        code,post=self.request(path,draft,self.token);self.assertEqual(code,200)
        self.assertEqual(self.request(path,draft,self.token)[1],post,'Exact approval retries must be once-only.')
        identity=post['contribution_id'];code,detail=self.request('/api/community/contributions/'+identity)
        self.assertEqual(code,200);self.assertEqual(detail['kind'],'general');self.assertIsNone(detail['facility_id']);self.assertIsNone(detail['release_id']);self.assertEqual(detail['factual_review_status'],'not-applicable')
        code,feed=self.request('/api/community/contributions?types=general&country=FR');self.assertEqual(code,200);self.assertTrue(any(row['contribution_id']==identity for row in feed['contributions']))
        self.assertFalse(any(row['contribution_id']==identity for row in self.request('/api/community/contributions?facility_id='+str(self.target))[1]['contributions']))
        reply=self.reply(identity);child=self.approve_reply(reply,'Synthetic general replier')
        self.assertEqual(self.request('/api/community/contributions/'+identity+'/replies')[1]['contributions'][0]['contribution_id'],child)
        self.assertEqual(self.request('/api/private/community/contributions/'+identity+'/thread',dict(replies_closed=True),self.token)[0],200)
        self.assertEqual(self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=identity,description='Synthetic closed check',publication_consent=True,consent=True))[0],409)
        self.assertEqual(self.request('/api/private/community/contributions/'+identity+'/thread',dict(replies_closed=False),self.token)[0],200)
        report=self.report(child);self.assertEqual(self.request(f"/api/private/community/submissions/{report['submission_id']}/disposition",dict(action='resolve',reason_code='other'),self.token)[0],200)
        self.assertEqual(self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition",dict(action='remove',reason_code='privacy'),self.token)[0],200)
        self.assertEqual(self.request('/api/community/contributions/'+identity)[0],404);self.assertEqual(self.request('/api/community/contributions/'+child)[0],404)

    def test_separate_intake_database_uses_current_serving_anchors_and_rechecks_privacy(self):
        """Production-shaped split: intake has no current public reference rows."""
        serving_dsn=self.dsn
        config=psycopg.conninfo.conninfo_to_dict(serving_dsn)
        database='uec_split_'+secrets.token_hex(6)+'_community_dev'
        intake_dsn=psycopg.conninfo.make_conninfo(serving_dsn,dbname=database)
        source_role='community_source_'+secrets.token_hex(6)
        source_password=secrets.token_urlsafe(32)
        process=None;revoked=False;database_created=False;source_created=False;private_created=False
        original=(self.origin,self.dsn,self.receipts)
        try:
            with psycopg.connect(serving_dsn,autocommit=True) as db:
                db.execute(sql.SQL('CREATE DATABASE {} TEMPLATE template0').format(sql.Identifier(database)))
                database_created=True
                db.execute(sql.SQL('CREATE ROLE {} LOGIN PASSWORD {}').format(sql.Identifier(source_role),sql.Literal(source_password)))
                source_created=True
                db.execute(sql.SQL('GRANT USAGE ON SCHEMA uec TO {}').format(sql.Identifier(source_role)))
                db.execute(sql.SQL('GRANT SELECT ON uec.map_facilities_public_discovery_read_model,uec.releases,uec.public_access_restricted,uec.release_manifests,uec.public_discovery_read_models TO {}').format(sql.Identifier(source_role)))
                self.assertFalse(db.execute("SELECT has_table_privilege(%s,'uec.community_submissions','SELECT')",(source_role,)).fetchone()[0])
            files=sorted((ROOT/'pipeline/migrations').glob('*.sql'))
            baseline=[p.stem for p in files if int(p.name[:3])<=75]
            current=[p.stem for p in files if 123<=int(p.name[:3])<=129 or p.stem in ('130_general_community_posts','131_community_email_limits','132_community_180_day_retention','133_community_email_retry_window','134_community_moderator_authorship')]
            env={**os.environ,'UEC_DATABASE_URL':intake_dsn,'GIT_CONFIG_COUNT':'0'}
            def migrate(versions):
                result=subprocess.run([sys.executable,str(ROOT/'pipeline/scripts/maintenance/apply-migrations.py'),'--only',*versions],cwd=ROOT,env=env,capture_output=True,text=True)
                self.assertEqual(result.returncode,0,'Owned split-intake migrations must pass without outputting rows.')
            migrate(baseline)
            with psycopg.connect(intake_dsn) as db:
                # Reproduce the already-configured email schema, whose original
                # deployment did not add a migration-ledger marker.
                db.execute((ROOT/'pipeline/migrations/122_community_email_outbox.sql').read_text(encoding='utf-8'))
            migrate(current)
            with psycopg.connect(intake_dsn) as db:
                self.assertEqual(db.execute('SELECT count(*) FROM uec.map_facilities_public_discovery_read_model').fetchone()[0],0)
                self.assertEqual(db.execute("SELECT count(*) FROM uec.schema_migrations WHERE version LIKE '076%' OR version LIKE '122%'").fetchone()[0],0)
                db.execute(sql.SQL('GRANT USAGE ON SCHEMA uec TO {}').format(sql.Identifier(self.role)))
                for names,permissions in [('community_submissions,community_contributions,community_maintenance_state','SELECT,INSERT,UPDATE'),
                    ('community_submission_contacts,community_contribution_versions','SELECT,INSERT,DELETE'),
                    ('community_submission_events','SELECT,INSERT'),('community_email_outbox','SELECT'),
                    ('map_facilities_public_discovery_read_model,releases,public_discovery_read_models,release_manifests','SELECT')]:
                    relations=sql.SQL(',').join(sql.Identifier('uec',name) for name in names.split(','))
                    db.execute(sql.SQL('GRANT {} ON {} TO {}').format(sql.SQL(permissions),relations,sql.Identifier(self.role)))
            # Obtain the existing test role's password only from its configured
            # API process settings by using a separate owned role for this runtime.
            private_role='community_split_'+secrets.token_hex(6)
            private_password=secrets.token_urlsafe(32)
            with psycopg.connect(intake_dsn,autocommit=True) as db:
                db.execute(sql.SQL('CREATE ROLE {} LOGIN PASSWORD {} IN ROLE {}').format(sql.Identifier(private_role),sql.Literal(private_password),sql.Identifier(self.role)))
                private_created=True
            with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
            host=config['host'];dbport=config.get('port','5432')
            source_url=f"postgresql://{quote(source_role)}:{quote(source_password)}@{host}:{dbport}/{quote(config['dbname'])}?sslmode=disable"
            private_url=f"postgresql://{quote(private_role)}:{quote(private_password)}@{host}:{dbport}/{database}?sslmode=disable"
            runtime={k:v for k,v in os.environ.items() if not k.startswith('UEC_')}
            runtime.update(UEC_DATABASE_URL=source_url,UEC_COMMUNITY_DATABASE_URL=private_url,UEC_RUNTIME_MODE='development',UEC_BIND_HOST='127.0.0.1',PORT=str(port),
                UEC_COMMUNITY_ENABLED='true',UEC_COMMUNITY_PUBLIC_ENABLED='true',UEC_COMMUNITY_OPERATOR_TOKEN=self.legacy_operator,
                UEC_COMMUNITY_OPERATORS=json.dumps([{'id':'moderator-a','label':'Moderator A','token':self.token},{'id':'moderator-b','label':'Moderator B','token':self.second_operator}]),
                UEC_COMMUNITY_RETENTION_DAYS='30',UEC_COMMUNITY_CONTACT_RETENTION_DAYS='7',UEC_COMMUNITY_RECEIPT_DAYS='14',UEC_COMMUNITY_DAILY_INTAKE_CAP='1000',UEC_COMMUNITY_PENDING_CAP='1000')
            process=subprocess.Popen([os.environ['UEC_COMMUNITY_TEST_BINARY']],cwd=ROOT,env=runtime,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            self.origin=f'http://127.0.0.1:{port}';self.dsn=intake_dsn;self.receipts=[]
            for _ in range(150):
                try:urllib.request.urlopen(self.origin+'/health/live',timeout=1).close();break
                except OSError:
                    if process.poll() is not None:raise RuntimeError('Owned split runtime exited.')
                    time.sleep(.1)
            else:raise RuntimeError('Owned split runtime failed to become live.')
            receipt=self.submit();code,post=self.publish(receipt);self.assertEqual(code,200)
            identity=post['contribution_id']
            code,detail=self.request('/api/community/contributions/'+identity);self.assertEqual(code,200)
            self.assertTrue(detail['facility_id']==str(self.target),'Source association must come from the serving database.')
            self.assertTrue(detail['release_id']==self.release,'Current release must come from the serving database.')
            code,feed=self.request('/api/community/contributions?facility_id='+str(self.target)+'&release_id='+self.release+'&country='+self.country)
            self.assertEqual(code,200);self.assertEqual(len(feed['contributions']),1)
            reply=self.reply(identity);reply_id=self.approve_reply(reply,'Synthetic split reader')
            self.assertEqual(self.request('/api/community/contributions/'+reply_id)[0],200)
            report=self.report(identity)
            with psycopg.connect(intake_dsn) as db:
                # More than one private scan page must still be filtered against
                # the live serving source; fixture text contains no source rows.
                for _ in range(205):
                    submission,contribution=uuid.uuid4(),uuid.uuid4()
                    db.execute("INSERT INTO uec.community_submissions(submission_id,kind,status,claim,receipt_expires_at) VALUES(%s,'evidence','published','{}',now()+interval '14 days')",(submission,))
                    db.execute("INSERT INTO uec.community_contributions(contribution_id,submission_id,target_facility_id,target_source_record_id,target_release_id,state,current_version,post_kind) VALUES(%s,%s,%s,%s,%s,'published',1,'evidence')",(contribution,submission,self.target,self.source,self.release))
                    db.execute("INSERT INTO uec.community_contribution_versions(contribution_id,version,title,body,source_urls,review_outcome,review_summary) VALUES(%s,1,'Synthetic scan fixture','Synthetic approved text','[]','inconclusive','Synthetic test fixture')",(contribution,))
            code,page=self.request('/api/community/contributions?facility_id='+str(self.target)+'&country='+self.country+'&limit=50')
            self.assertEqual(code,200);self.assertEqual(len(page['contributions']),50);self.assertTrue(page['next_cursor'])
            with psycopg.connect(serving_dsn) as db:
                db.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES(%s,'public_access_revoked','privacy','ethics-v1','synthetic-split-acceptance')",(self.source,))
            revoked=True
            self.assertEqual(self.request('/api/community/contributions/'+identity)[0],404)
            self.assertEqual(self.request('/api/community/contributions/'+reply_id)[0],404)
            self.assertEqual(self.request('/api/community/contributions/'+identity+'/replies')[0],404)
            code,feed=self.request('/api/community/contributions?facility_id='+str(self.target));self.assertEqual(code,200);self.assertEqual(feed['contributions'],[]);self.assertIsNone(feed['next_cursor'])
            code,status=self.request('/api/community/status',dict(submission_id=receipt['submission_id'],receipt_secret=receipt['receipt_secret']));self.assertEqual(code,200);self.assertNotIn('public_contribution_url',status)
            self.assertEqual(self.publish(receipt)[0],400)
            for kind,target in [('reply',{'parent_contribution_id':identity,'publication_consent':True}),('report',{'target_contribution_id':identity,'report_reason':'other'})]:
                code,_=self.request('/api/community/submissions',dict(kind=kind,description='Synthetic hidden-target check',consent=True,**target));self.assertEqual(code,400)
        finally:
            if revoked:
                with psycopg.connect(serving_dsn) as db:
                    db.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES(%s,'public_access_restored','privacy','ethics-v1','synthetic-split-acceptance')",(self.source,))
            if process and process.poll() is None:process.terminate();process.wait(timeout=10)
            self.origin,self.dsn,self.receipts=original
            with psycopg.connect(serving_dsn,autocommit=True) as db:
                if database_created:db.execute(sql.SQL('DROP DATABASE {} WITH (FORCE)').format(sql.Identifier(database)))
                if source_created:
                    db.execute(sql.SQL('DROP OWNED BY {}').format(sql.Identifier(source_role)))
                    db.execute(sql.SQL('DROP ROLE {}').format(sql.Identifier(source_role)))
                if private_created:db.execute(sql.SQL('DROP ROLE {}').format(sql.Identifier(private_role)))

    def test_private_approved_context_preserves_redactions_after_hold_screen_and_decline(self):
        receipt=self.submit(public_username='Synthetic raw author')
        route=f"/api/private/community/submissions/{receipt['submission_id']}"
        code,initial=self.request(route+'/publication',token=self.token)
        self.assertEqual(code,200);self.assertIsNone(initial['publication'])
        for credential in [None,receipt['receipt_secret']]:self.assertEqual(self.request(route+'/publication',token=credential)[0],404)
        approved=dict(title='Approved synthetic title',body='Approved synthetic redacted text.',public_username='Reviewed alias',source_urls=['https://example.test/approved'],observed_on='2026-12-01')
        code,post=self.publish(receipt,**approved);self.assertEqual(code,200)
        for action,status in [('hold','held'),('screen','screened'),('reject','rejected')]:
            self.assertEqual(self.request(route+'/disposition',dict(action=action,reason_code='other'),self.second_operator)[0],200)
            self.assertEqual(self.request('/api/community/contributions/'+post['contribution_id'])[0],404)
            code,context=self.request(route+'/publication',token=self.token);self.assertEqual(code,200);self.assertEqual(context['status'],status)
            for key,value in approved.items():self.assertEqual(context['publication'][key],value)
            self.assertEqual(context['publication']['version'],1)
            encoded=json.dumps(context)
            for private in ['SYNTHETIC_PRIVATE_NOTE','synthetic@example.test',receipt['receipt_secret'],'approval_request_id','approval_operator_key','Synthetic raw author']:self.assertNotIn(private,encoded)
        code,revised=self.publish(receipt,**approved);self.assertEqual(code,200);self.assertEqual(revised['version'],2)
        _,visible=self.request('/api/community/contributions/'+post['contribution_id']);self.assertEqual(visible['body'],approved['body'])
        self.assertEqual(self.request(route+'/disposition',dict(action='remove',reason_code='other'),self.token)[0],200)
        self.assertEqual(self.request(route+'/publication',token=self.token)[0],404)

    def test_stale_review_tokens_block_approval_and_ordinary_decisions(self):
        receipt=self.submit();route=f"/api/private/community/submissions/{receipt['submission_id']}"
        body=self.approval_body(receipt);old=body['expected_review_token']
        self.assertEqual(self.request(route+'/disposition',dict(action='hold',reason_code='other',expected_review_token=old),self.second_operator)[0],200)
        code,error=self.request(route+'/publish',body,self.token);self.assertEqual(code,409);self.assertEqual(error['error']['code'],'community_review_conflict')
        self.assertEqual(self.request(route+'/disposition',dict(action='reject',reason_code='other',expected_review_token=old),self.token)[0],409)
        missing=dict(body);missing.pop('expected_review_token')
        self.assertEqual(self.request(route+'/publish',missing,self.token)[0],428)
        self.assertEqual(self.request(route+'/disposition',dict(action='screen',reason_code='other',expected_review_token=None),self.token)[0],428)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT status FROM uec.community_submissions WHERE submission_id=%s',(receipt['submission_id'],)).fetchone()[0],'held')
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_contributions WHERE submission_id=%s',(receipt['submission_id'],)).fetchone()[0],0)
            self.assertEqual(db.execute("SELECT count(*) FROM uec.community_submission_events WHERE submission_id=%s AND action='screen'",(receipt['submission_id'],)).fetchone()[0],0)
        self.assertEqual(self.publish(receipt)[0],200)

    def test_exact_approval_retries_are_once_only_and_bind_operator_and_payload(self):
        receipt=self.submit();route=f"/api/private/community/submissions/{receipt['submission_id']}"
        body=self.approval_body(receipt)
        code,first=self.request(route+'/publish',body,self.token);self.assertEqual(code,200)
        code,retry=self.request(route+'/publish',body,self.token);self.assertEqual(code,200);self.assertEqual(retry,first)
        _,audit=self.request(route+'/history',token=self.token)
        self.assertEqual([event['action'] for event in audit['events'][:2]],['publish_contribution','screen'])
        changed={**body,'body':'Different synthetic public wording.'}
        for payload,actor in [(changed,self.token),(body,self.second_operator)]:
            code,error=self.request(route+'/publish',payload,actor);self.assertEqual(code,409);self.assertEqual(error['error']['code'],'community_request_conflict')
        new_request={**body,'request_id':str(uuid.uuid4())}
        self.assertEqual(self.request(route+'/publish',new_request,self.token)[0],409)
        self.assertEqual(self.request(route+'/disposition',dict(action='hold',reason_code='other'),self.second_operator)[0],200)
        self.assertEqual(self.request(route+'/publish',body,self.token)[0],409)
        code,latest=self.publish(receipt);self.assertEqual(code,200);self.assertEqual(latest['version'],2)
        self.assertEqual(self.request(route+'/publish',body,self.token)[0],409)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_contribution_versions WHERE contribution_id=%s',(first['contribution_id'],)).fetchone()[0],2)
            for action in ['publish_contribution','screen']:
                self.assertEqual(db.execute('SELECT count(*) FROM uec.community_submission_events WHERE submission_id=%s AND action=%s',(receipt['submission_id'],action)).fetchone()[0],2)
        _,visible=self.request('/api/community/contributions/'+first['contribution_id'])
        for key in ['approval_request_id','approval_request_sha256','approval_operator_key','review_token']:self.assertNotIn(key,visible)

    def test_simultaneous_moderator_approvals_have_one_winner(self):
        receipt=self.submit();path=f"/api/private/community/submissions/{receipt['submission_id']}/publish"
        first=self.approval_body(receipt,body='Synthetic first moderator draft.')
        second={**first,'request_id':str(uuid.uuid4()),'body':'Synthetic second moderator draft.'}
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as workers:
            results=list(workers.map(lambda args:self.request(path,*args),[(first,self.token),(second,self.second_operator)]))
        self.assertEqual(sorted(code for code,_ in results),[200,409])
        winner=next(value for code,value in results if code==200)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_contribution_versions WHERE contribution_id=%s',(winner['contribution_id'],)).fetchone()[0],1)
            for action in ['screen','publish_contribution']:
                self.assertEqual(db.execute('SELECT count(*) FROM uec.community_submission_events WHERE submission_id=%s AND action=%s',(receipt['submission_id'],action)).fetchone()[0],1)

    def test_failed_atomic_revision_keeps_previous_public_version_and_retry_can_commit(self):
        receipt=self.submit();code,first=self.publish(receipt);self.assertEqual(code,200)
        path=f"/api/private/community/submissions/{receipt['submission_id']}/publish"
        body=self.approval_body(receipt,body='Synthetic changed public wording after transient failure.')
        with psycopg.connect(self.dsn) as db:
            db.execute(sql.SQL("CREATE FUNCTION uec.synthetic_approval_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.contribution_id={}::uuid AND NEW.version>1 THEN RAISE EXCEPTION 'synthetic transaction failure'; END IF; RETURN NEW; END;$$").format(sql.Literal(first['contribution_id'])))
            db.execute('CREATE TRIGGER synthetic_approval_failure BEFORE INSERT ON uec.community_contribution_versions FOR EACH ROW EXECUTE FUNCTION uec.synthetic_approval_failure()')
        try:
            self.assertEqual(self.request(path,body,self.token)[0],503)
            code,visible=self.request('/api/community/contributions/'+first['contribution_id']);self.assertEqual(code,200);self.assertEqual(visible['version'],1)
            self.assertEqual(visible['body'],'Synthetic approved explanation.')
            _,context=self.request(path.removesuffix('/publish')+'/publication',token=self.token)
            self.assertEqual(context['review_token'],body['expected_review_token'])
        finally:
            with psycopg.connect(self.dsn) as db:
                db.execute('DROP TRIGGER synthetic_approval_failure ON uec.community_contribution_versions')
                db.execute('DROP FUNCTION uec.synthetic_approval_failure()')
        code,revised=self.request(path,body,self.token);self.assertEqual(code,200);self.assertEqual(revised['version'],2)
        self.assertEqual(self.request(path,body,self.token),(200,revised))

    def test_reports_are_private_resolvable_and_privacy_prioritized(self):
        root=self.submit();self.screen(root);code,post=self.publish(root);self.assertEqual(code,200)
        code,reply=self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=post['contribution_id'],description='Synthetic reply to report.',publication_consent=True,consent=True))
        self.assertEqual(code,201);self.receipts.append(reply);self.screen(reply)
        code,child=self.publish(reply,title='Reply',body='Synthetic approved reply.',source_urls=[],target_release_id=None)
        self.assertEqual(code,200)
        normal=self.report(post['contribution_id']);urgent=self.report(child['contribution_id'],'privacy')
        route=f"/api/private/community/submissions/{urgent['submission_id']}"
        for credential in [None,urgent['receipt_secret']]:
            self.assertEqual(self.request(route+'/disposition',{'action':'resolve','reason_code':'other'},credential)[0],404)
        self.assertEqual(self.request(route+'/disposition',{'action':'screen','reason_code':'eligible'},self.token)[0],400)
        self.assertEqual(self.publish(urgent)[0],400)
        cursor=None;found=[]
        for _ in range(3):
            code,page=self.request('/api/private/community/submissions?kind=report&sort=privacy_first&limit=1'+('&after='+quote(cursor) if cursor else ''),token=self.token)
            self.assertEqual(code,200);found.extend(page['submissions']);cursor=page['next_cursor']
            if not cursor:break
        self.assertEqual([row['submission_id'] for row in found],[urgent['submission_id'],normal['submission_id']])
        self.assertEqual(found[0]['reported_submission_id'],reply['submission_id'])
        self.assertEqual(self.request(route+'/disposition',{'action':'resolve','reason_code':'other'},self.second_operator)[0],200)
        code,status=self.request('/api/community/status',dict(submission_id=urgent['submission_id'],receipt_secret=urgent['receipt_secret']))
        self.assertEqual(code,200);self.assertEqual(status['status'],'resolved');self.assertNotIn('public_contribution_url',status)
        self.assertEqual(self.request('/api/community/contributions/'+child['contribution_id'])[0],200)
        self.assertEqual(self.request(route+'/disposition',{'action':'reopen','reason_code':'other'},self.token)[0],200)
        _,history=self.request(route+'/history',token=self.token)
        self.assertEqual([event['action'] for event in history['events'][:2]],['reopen','resolve'])
        self.assertNotIn('SYNTHETIC_PRIVATE_REPORT',json.dumps(history))
        for path in ['/api/community/contributions','/api/community/contributions/'+post['contribution_id'],'/api/community/contributions/'+post['contribution_id']+'/replies']:
            code,result=self.request(path);self.assertEqual(code,200);self.assertNotIn('SYNTHETIC_PRIVATE_REPORT',json.dumps(result))
        self.assertEqual(self.request('/api/community/submissions',dict(kind='report',target_contribution_id=str(uuid.uuid4()),report_reason='privacy',description='Synthetic report.',consent=True))[0],400)

    def test_thread_closure_preserves_replies_and_pending_approval(self):
        root=self.submit();self.screen(root);_,post=self.publish(root)
        code,pending=self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=post['contribution_id'],description='Synthetic pending reply.',publication_consent=True,consent=True))
        self.assertEqual(code,201);self.receipts.append(pending)
        path='/api/private/community/contributions/'+post['contribution_id']+'/thread'
        self.assertEqual(self.request(path,{'replies_closed':True})[0],404)
        for _ in range(2):self.assertEqual(self.request(path,{'replies_closed':True},self.second_operator)[0],200)
        code,closed=self.request('/api/community/contributions/'+post['contribution_id']);self.assertEqual(code,200);self.assertTrue(closed['replies_closed'])
        code,error=self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=post['contribution_id'],description='Synthetic stale reply.',publication_consent=True,consent=True))
        self.assertEqual(code,409);self.assertEqual(error['error']['code'],'community_thread_closed')
        self.screen(pending);code,reply=self.publish(pending,title='Reply',body='Synthetic approved pending reply.',source_urls=[],target_release_id=None);self.assertEqual(code,200)
        _,children=self.request('/api/community/contributions/'+post['contribution_id']+'/replies')
        self.assertEqual(len(children['contributions']),1);self.assertTrue(children['contributions'][0]['replies_closed'])
        _,closed=self.request('/api/community/contributions/'+post['contribution_id']);self.assertEqual(closed['reply_count'],1)
        self.assertEqual(self.request('/api/private/community/contributions/'+reply['contribution_id']+'/thread',{'replies_closed':True},self.token)[0],404)
        _,history=self.request(f"/api/private/community/submissions/{root['submission_id']}/history",token=self.token)
        self.assertEqual(sum(event['action']=='close_thread' for event in history['events']),1)
        self.assertEqual(self.request(path,{'replies_closed':False},self.token)[0],200)
        code,new=self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=post['contribution_id'],description='Synthetic reply after reopening.',publication_consent=True,consent=True))
        self.assertEqual(code,201);self.receipts.append(new)
        self.assertEqual(self.request(f"/api/private/community/submissions/{root['submission_id']}/disposition",{'action':'hold','reason_code':'other'},self.token)[0],200)
        self.assertEqual(self.request(path,{'replies_closed':False},self.token)[0],404)
        self.assertEqual(self.request('/api/community/contributions/'+reply['contribution_id'])[0],404)

    def test_operations_health_is_private_aggregate_and_records_cleanup(self):
        receipt=self.submit();health='/api/private/community/health'
        for credential in [None,receipt['receipt_secret'],'not-an-operator']:
            self.assertEqual(self.request(health,token=credential)[0],404)
        with psycopg.connect(self.dsn) as db:
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '2 days' WHERE submission_id=%s",(receipt['submission_id'],))
            for outcome in ['failed','accepted',None]:
                db.execute("INSERT INTO uec.community_email_outbox(id,submission_id,kind,finished_at,delivery_outcome,content) VALUES(%s,%s,'reviewer_alert',now(),%s,'SYNTHETIC_OUTBOX_SECRET')",(uuid.uuid4(),receipt['submission_id'],outcome))
            db.execute("INSERT INTO uec.community_email_outbox(id,submission_id,kind,attempts) VALUES(%s,%s,'reviewer_alert',1)",(uuid.uuid4(),receipt['submission_id']))
        code,first=self.request(health,token=self.token);self.assertEqual(code,200)
        self.assertFalse(first['email']['enabled']);self.assertGreaterEqual(first['email']['failed'],1)
        self.assertGreaterEqual(first['email']['retrying'],1);self.assertGreaterEqual(first['email']['unknown_finished'],1)
        self.assertIsNotNone(first['maintenance']['last_intake_cleanup_at']);self.assertIsNotNone(first['queue']['oldest_pending_at'])
        encoded=json.dumps(first)
        for private in ['synthetic@example.test','SYNTHETIC_PRIVATE_NOTE','SYNTHETIC_OUTBOX_SECRET',receipt['submission_id'],receipt['receipt_secret'],self.token]:self.assertNotIn(private,encoded)
        self.assertEqual(self.request('/api/private/community/maintenance',{},self.token)[0],200)
        code,after=self.request(health,token=self.second_operator);self.assertEqual(code,200);self.assertIsNotNone(after['maintenance']['last_completed_at'])
        self.assertEqual(set(after['maintenance']),{'last_completed_at','last_intake_cleanup_at','contacts_expired','receipts_expired','submissions_expired'})
        with psycopg.connect(self.dsn) as db:db.execute('DELETE FROM uec.community_email_outbox WHERE submission_id=%s',(receipt['submission_id'],))

    def test_operator_identity_and_private_decision_history(self):
        receipt = self.submit()
        route = f"/api/private/community/submissions/{receipt['submission_id']}"
        for token, identity in [(self.token, 'moderator-a'), (self.second_operator, 'moderator-b')]:
            code, queue = self.request('/api/private/community/submissions?limit=1', token=token)
            self.assertEqual(code, 200)
            self.assertEqual(queue['operator']['id'], identity)
            self.assertTrue(token not in json.dumps(queue))
        for credential in [None, receipt['receipt_secret'], 'not-an-operator-token']:
            self.assertEqual(self.request(route + '/history', token=credential)[0], 404)
        self.assertEqual(self.request(route + '/disposition', {'action':'screen','reason_code':'eligible','operator_id':'spoofed'}, self.token)[0], 400)
        self.screen(receipt)
        self.assertEqual(self.request(route + '/disposition', {'action':'hold','reason_code':'other'}, self.second_operator)[0], 200)
        cursor, events = None, []
        for _ in range(10):
            code, page = self.request(route + '/history?limit=1' + ('&before=' + quote(cursor) if cursor else ''), token=self.token)
            self.assertEqual(code, 200)
            events.extend(page['events']); cursor = page['next_cursor']
            if cursor is None: break
        self.assertEqual([row['action'] for row in events], ['hold','screen','received'])
        self.assertEqual([row['operator_id'] for row in events], ['moderator-b','moderator-a',None])
        self.assertEqual(events[0]['operator_label'], 'Moderator B')
        self.assertEqual(len({row['event_id'] for row in events}), 3)
        encoded = json.dumps(events)
        for private in [self.token,self.second_operator,self.legacy_operator,receipt['receipt_secret'],'SYNTHETIC_PRIVATE_NOTE','synthetic@example.test','Synthetic public research context.']:
            self.assertTrue(private not in encoded)
        self.assertEqual(self.request(route+'/history?before=bad',token=self.token)[0],400)
        self.assertEqual(self.request(route+'/history?limit=51',token=self.token)[0],400)
        self.assertEqual(self.request(route+'/disposition',{'action':'remove','reason_code':'privacy'},self.second_operator)[0],200)
        code, page = self.request(route+'/history',token=self.token)
        self.assertEqual(code,200); self.assertEqual(page['events'][0]['action'],'remove')
        self.assertEqual(page['events'][0]['operator_id'],'moderator-b')
        self.assertTrue('SYNTHETIC_PRIVATE_NOTE' not in json.dumps(page))
        legacy = self.submit()
        self.assertEqual(self.request(f"/api/private/community/submissions/{legacy['submission_id']}/disposition",{'action':'hold','reason_code':'other'},self.legacy_operator)[0],200)
        _, history = self.request(f"/api/private/community/submissions/{legacy['submission_id']}/history",token=self.token)
        self.assertIsNone(history['events'][0]['operator_id']); self.assertIsNone(history['events'][0]['operator_label'])

    def test_private_queue_pages_search_type_and_order(self):
        prefix = 'SyntheticAuditQueue-' + secrets.token_hex(5)
        identities = [uuid.uuid4() for _ in range(63)]
        try:
            with psycopg.connect(self.dsn) as db:
                for index, identity in enumerate(identities):
                    claim = {'title':prefix+f' {index:02}', 'public_username':'Queue author %_' if index == 3 else 'Queue author', 'private_note':'PRIVATE_ONLY_SEARCH_NEEDLE'}
                    db.execute("INSERT INTO uec.community_submissions(submission_id,kind,status,claim,receipt_expires_at,created_at) VALUES(%s,%s,'received',%s::jsonb,now()+interval '1 day','2026-12-01T12:00:00Z')", (identity,'facility' if index%2==0 else 'evidence',json.dumps(claim)))
            first_cursor = None
            for sort in ['oldest','newest']:
                found, cursor = [], None
                for _ in range(10):
                    route = '/api/private/community/submissions?limit=17&q='+quote(prefix)+'&sort='+sort+('&after='+quote(cursor) if cursor else '')
                    code, page = self.request(route,token=self.token)
                    self.assertEqual(code,200); self.assertEqual(page['matching_count'],63)
                    found.extend(row['submission_id'] for row in page['submissions'])
                    cursor = page['next_cursor']
                    if first_cursor is None: first_cursor = cursor
                    if cursor is None: break
                self.assertEqual(found,sorted(map(str,identities),reverse=sort=='newest'))
                self.assertEqual(len(set(found)),63)
            code, page = self.request('/api/private/community/submissions?q='+quote(prefix)+'&kind=evidence',token=self.token)
            self.assertEqual(code,200); self.assertEqual(page['matching_count'],31)
            self.assertTrue(all(row['kind']=='evidence' for row in page['submissions']))
            code, page = self.request('/api/private/community/submissions?q='+quote('%_'),token=self.token)
            self.assertEqual(code,200); self.assertEqual(page['matching_count'],1)
            self.assertEqual(page['submissions'][0]['submission_id'],str(identities[3]))
            _, page = self.request('/api/private/community/submissions?q=PRIVATE_ONLY_SEARCH_NEEDLE',token=self.token)
            self.assertEqual(page['matching_count'],0)
            for suffix in ['kind=invalid','sort=random','after=bad','q='+quote('x'*161),'q='+quote(prefix)+'&kind=evidence&after='+quote(first_cursor)]:
                self.assertEqual(self.request('/api/private/community/submissions?'+suffix,token=self.token)[0],400)
            self.assertEqual(self.request('/api/private/community/submissions?q='+quote(prefix))[0],404)
        finally:
            with psycopg.connect(self.dsn) as db:
                db.execute("UPDATE uec.community_submissions SET status='removed',claim='{}'::jsonb WHERE submission_id=ANY(%s)",(identities,))

    def test_new_facility_posts_review_private_opt_out_filters_sort_and_pagination(self):
        identities = []
        for country in ['DK', 'US', 'DK']:
            code, receipt = self.request('/api/community/submissions', dict(kind='facility',
                label='Synthetic proposed facility', claimed_activity='unclassified', description='Synthetic location tip.',
                country_code=country, locality='SYNTHETIC_PRIVATE_LOCALITY', location_text='SYNTHETIC_PRIVATE_LOCATION',
                claimed_latitude=0, claimed_longitude=0, claimed_precision='exact', consent=True, publication_consent=True))
            self.assertEqual(code, 201)
            self.receipts.append(receipt)
            self.assertEqual(self.publish(receipt, target_release_id=None, facility_name='Synthetic public facility',privacy_checked=False)[0], 400)
            self.screen(receipt)
            code, publication = self.publish(receipt, target_release_id=None, facility_name='Synthetic public facility',
                country_code=country, locality='Synthetic reviewed locality')
            self.assertEqual(code, 200)
            identities.append(publication['contribution_id'])
            code, post = self.request('/api/community/contributions/' + identities[-1])
            self.assertEqual(code, 200)
            self.assertEqual(post['kind'], 'facility')
            self.assertIsNone(post['facility_id'])
            self.assertIsNone(post['release_id'])
            self.assertEqual(post['locality'], 'Synthetic reviewed locality')
            for private in ['SYNTHETIC_PRIVATE_LOCALITY', 'SYNTHETIC_PRIVATE_LOCATION', 'claimed_latitude', 'claimed_longitude']:
                self.assertNotIn(private, json.dumps(post))
            code, status = self.request('/api/community/status', dict(submission_id=receipt['submission_id'], receipt_secret=receipt['receipt_secret']))
            self.assertEqual(code, 200)
            self.assertEqual(status['public_contribution_url'], '#/community/contributions/' + identities[-1])

        for order, expected in [('oldest', identities), ('newest', identities[::-1])]:
            path = '/api/community/contributions?types=facility&countries=DK,US&sort=' + order + '&limit=1'
            actual = []
            cursor = None
            for _ in range(10):
                code, page = self.request(path + ('&before=' + quote(cursor) if cursor else ''))
                self.assertEqual(code, 200)
                actual.extend(post['contribution_id'] for post in page['contributions'])
                cursor = page['next_cursor']
                if cursor is None:
                    break
            self.assertEqual(actual, expected)
        code, page = self.request('/api/community/contributions?types=facility&countries=US')
        self.assertEqual(code, 200)
        self.assertEqual([p['contribution_id'] for p in page['contributions']], [identities[1]])
        code, page = self.request('/api/community/contributions?facility_id=' + str(self.target) + '&types=facility')
        self.assertEqual(code, 200)
        self.assertEqual(page['contributions'], [])
        for query in ['sort=invalid', 'types=correction', 'countries=ZZ', 'country=DK&countries=US']:
            self.assertEqual(self.request('/api/community/contributions?' + query)[0], 400)
        code, private = self.request('/api/community/submissions', dict(kind='facility',label='Synthetic private facility',claimed_activity='unclassified',consent=True))
        self.assertEqual(code, 201)
        self.receipts.append(private)
        self.screen(private)
        self.assertEqual(self.publish(private, target_release_id=None, facility_name='Synthetic private facility')[0], 400)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT (SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)').fetchone(), self.membership)
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '31 days' WHERE submission_id=%s", (self.receipts[0]['submission_id'],))
        self.assertEqual(self.request('/api/private/community/maintenance', {}, self.token)[0], 200)
        self.assertEqual(self.request('/api/community/contributions/' + identities[0])[0], 200)
        self.assertEqual(self.request(f"/api/private/community/submissions/{self.receipts[0]['submission_id']}/disposition", {'action':'remove','reason_code':'privacy'}, self.token)[0], 200)
        self.assertEqual(self.request('/api/community/contributions/' + identities[0])[0], 404)

    def test_review_publish_browse_version_withdraw_and_private_boundaries(self):
        receipt = self.submit()
        self.assertEqual(self.publish(receipt,privacy_checked=False)[0], 400)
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
        self.assertEqual(post['kind'], 'evidence')
        public = json.dumps(post)
        for secret in ['SYNTHETIC_PRIVATE_NOTE', 'synthetic@example.test', receipt['receipt_secret'], receipt['submission_id']]:
            self.assertNotIn(secret, public)
        code, feed = self.request('/api/community/contributions?facility_id=' + str(self.target) + '&release_id=' + self.release)
        self.assertEqual(code, 200)
        self.assertTrue(any(item['contribution_id'] == identity for item in feed['contributions']))
        self.assertEqual(feed['total_count'], len(feed['contributions']))
        code, community = self.request('/api/community/contributions')
        self.assertEqual(code, 200)
        self.assertTrue(any(item['contribution_id'] == identity for item in community['contributions']))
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
        reply_receipt = self.reply(post['contribution_id'])
        reply_id = self.approve_reply(reply_receipt,'Synthetic source reader')
        with psycopg.connect(self.dsn) as db:
            db.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES(%s,'public_access_revoked','privacy','ethics-v1','synthetic-community-acceptance')", (self.source,))
        try:
            self.assertEqual(self.request('/api/community/contributions/' + post['contribution_id'])[0], 404)
            self.assertEqual(self.request('/api/community/contributions/' + reply_id)[0],404)
            self.assertEqual(self.request('/api/community/contributions/' + post['contribution_id'] + '/replies')[0],404)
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
        facility_feed = '/api/community/contributions?facility_id=' + str(self.target)
        code, before = self.request(facility_feed)
        self.assertEqual(code, 200)
        identities = []
        for _ in range(3):
            receipt = self.submit(); self.screen(receipt)
            code, post = self.publish(receipt); self.assertEqual(code, 200); identities.append(post['contribution_id'])
        code, first = self.request(facility_feed + '&limit=2')
        self.assertEqual(code, 200); self.assertEqual(len(first['contributions']), 2)
        self.assertEqual(first['total_count'], before['total_count'] + len(identities))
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

    def reply(self, parent, username='Proposed reader'):
        code, receipt = self.request('/api/community/submissions', dict(kind='reply',parent_contribution_id=parent,
            description='SYNTHETIC_PRIVATE_REPLY_DRAFT',public_username=username,contact_email='synthetic-reply@example.test',
            consent=True,publication_consent=True))
        self.assertEqual(code, 201)
        self.receipts.append(receipt)
        return receipt

    def approve_reply(self, receipt, username=None):
        self.screen(receipt)
        options = dict(target_release_id=None,title='Reply',body='Approved synthetic reply.',source_urls=[],
            review_summary='Synthetic reply reviewed within this thread.')
        if username is not None: options['public_username']=username
        code, publication = self.publish(receipt, **options)
        self.assertEqual(code, 200)
        return publication['contribution_id']

    def test_forum_usernames_moderated_replies_pagination_and_cascaded_removal(self):
        root_receipt = self.submit(public_username='Proposed topic author')
        self.screen(root_receipt)
        code, root = self.publish(root_receipt, public_username='Reviewed topic author')
        self.assertEqual(code, 200)
        identity = root['contribution_id']
        root_path = '/api/community/contributions/' + identity
        reply_path = root_path + '/replies'
        code, topic = self.request(root_path)
        self.assertEqual(code, 200)
        self.assertEqual(topic['public_username'], 'Reviewed topic author')
        self.assertEqual(topic['reply_count'], 0)
        first = self.reply(identity)
        self.assertEqual(self.publish(first, target_release_id=None,title='Reply',source_urls=[],privacy_checked=False)[0], 400)
        self.assertEqual(self.request(reply_path)[1]['contributions'], [])
        self.assertEqual(self.request(root_path)[1]['reply_count'], 0)
        first_id = self.approve_reply(first,'Reviewed reader')
        code, public = self.request('/api/community/contributions/' + first_id)
        self.assertEqual(code, 200)
        self.assertEqual(public['parent_contribution_id'], identity)
        self.assertEqual(public['kind'], 'reply')
        self.assertEqual(public['public_username'], 'Reviewed reader')
        self.assertFalse(any(secret in json.dumps(public) for secret in ['SYNTHETIC_PRIVATE_REPLY_DRAFT','synthetic-reply@example.test',first['receipt_secret']]))
        code, status = self.request('/api/community/status',dict(submission_id=first['submission_id'],receipt_secret=first['receipt_secret']))
        self.assertEqual(code, 200)
        self.assertEqual(status['public_contribution_url'], '#/community/contributions/' + identity)
        self.assertFalse(any(post['contribution_id']==first_id for post in self.request('/api/community/contributions')[1]['contributions']))
        reply_ids = [first_id]
        for _ in range(2):
            receipt = self.reply(identity)
            reply_id = self.approve_reply(receipt)
            reply_ids.append(reply_id)
            self.assertIsNone(self.request('/api/community/contributions/'+reply_id)[1]['public_username'])
        self.assertEqual(self.request(root_path)[1]['reply_count'], 3)
        actual = []
        cursor = None
        for _ in range(4):
            code, page = self.request(reply_path+'?limit=1'+('&after='+quote(cursor) if cursor else ''))
            self.assertEqual(code, 200)
            actual.extend(post['contribution_id'] for post in page['contributions'])
            cursor = page['next_cursor']
            if cursor is None: break
        self.assertEqual(actual,reply_ids)
        self.assertEqual(self.request(reply_path+'?after=invalid')[0],400)
        self.assertEqual(self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=first_id,description='Synthetic nested reply',consent=True,publication_consent=True))[0],400)
        self.assertEqual(self.request(f"/api/private/community/submissions/{root_receipt['submission_id']}/disposition",dict(action='hold',reason_code='other'),self.token)[0],200)
        self.assertEqual(self.request(reply_path)[0],404)
        self.assertEqual(self.request('/api/community/contributions/'+first_id)[0],404)
        self.assertEqual(self.request('/api/community/submissions',dict(kind='reply',parent_contribution_id=identity,description='Synthetic unavailable reply',consent=True,publication_consent=True))[0],400)
        self.screen(root_receipt)
        self.assertEqual(self.publish(root_receipt)[0],200)
        self.assertEqual(self.request(reply_path)[0],200)
        self.assertEqual(self.request(f"/api/private/community/submissions/{first['submission_id']}/disposition",dict(action='remove',reason_code='privacy'),self.token)[0],200)
        self.assertEqual(self.request(root_path)[1]['reply_count'],2)
        pending = self.reply(identity)
        self.assertEqual(self.request(f"/api/private/community/submissions/{root_receipt['submission_id']}/disposition",dict(action='remove',reason_code='privacy'),self.token)[0],200)
        self.assertEqual(self.request(reply_path)[0],404)
        for reply_id in reply_ids:
            self.assertEqual(self.request('/api/community/contributions/'+reply_id)[0],404)
        with psycopg.connect(self.dsn) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_contribution_versions WHERE contribution_id=ANY(%s::uuid[])',(reply_ids,)).fetchone()[0],0)
            self.assertEqual(db.execute('SELECT claim::text,status FROM uec.community_submissions WHERE submission_id=%s',(pending['submission_id'],)).fetchone(),('{}','removed'))
            self.assertEqual(db.execute('SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=%s',(pending['submission_id'],)).fetchone()[0],0)

    def test_replies_to_new_facility_topics_keep_approved_metadata_after_private_expiry(self):
        code, receipt = self.request('/api/community/submissions',dict(kind='facility',label='Synthetic proposed forum facility',
            claimed_activity='unclassified',consent=True,publication_consent=True))
        self.assertEqual(code,201)
        self.receipts.append(receipt)
        self.screen(receipt)
        code, topic = self.publish(receipt,target_release_id=None,facility_name='Synthetic public forum facility',country_code='US')
        self.assertEqual(code,200)
        child = self.reply(topic['contribution_id'])
        identity = self.approve_reply(child)
        with psycopg.connect(self.dsn) as db:
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '31 days' WHERE submission_id=%s",(child['submission_id'],))
        self.assertEqual(self.request('/api/private/community/maintenance',{},self.token)[0],200)
        code, public = self.request('/api/community/contributions/'+identity)
        self.assertEqual(code,200)
        self.assertIsNone(public['facility_id'])
        self.assertIsNone(public['release_id'])
        self.assertIsNone(public['public_username'])
        self.assertEqual(public['country_code'],'US')
        self.assertEqual(public['facility_name'],'Synthetic public forum facility')
        self.assertEqual(self.request('/api/community/contributions/'+topic['contribution_id'])[1]['reply_count'],1)

    def test_retention_cannot_republish_a_held_contribution(self):
        receipt = self.submit(); self.screen(receipt)
        code, post = self.publish(receipt); self.assertEqual(code, 200)
        self.assertEqual(self.request(f"/api/private/community/submissions/{receipt['submission_id']}/disposition", {'action':'hold','reason_code':'other'}, self.token)[0], 200)
        with psycopg.connect(self.dsn) as db:
            db.execute("UPDATE uec.community_submissions SET created_at=now()-interval '31 days' WHERE submission_id=%s", (receipt['submission_id'],))
        self.assertEqual(self.request('/api/private/community/maintenance', {}, self.token)[0], 200)
        self.assertEqual(self.request('/api/community/contributions/' + post['contribution_id'])[0], 404)


if __name__ == '__main__': unittest.main()
