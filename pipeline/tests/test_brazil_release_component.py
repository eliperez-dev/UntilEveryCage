"""Synthetic PostGIS proof of the existing-release display supplement.

Uses only the canonical gate's disposable cohort database. The real October
artifact is never approved or activated by these tests.
"""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from urllib.parse import urlsplit
import uuid

import psycopg
from psycopg.types.json import Jsonb

from pipeline.sources.brazil import release_component as component
from pipeline.sources.brazil.municipality_references import canonical

DATABASE = 'uec_v0_cohort_review_test20261005'


@unittest.skipUnless(os.environ.get('UEC_COHORT_REVIEW_TEST_DATABASE_URL'),
                     'set UEC_COHORT_REVIEW_TEST_DATABASE_URL for disposable PostGIS cohort review proof')
class BrazilReleaseComponentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url = os.environ['UEC_COHORT_REVIEW_TEST_DATABASE_URL']
        target = urlsplit(cls.url)
        if (os.environ.get('UEC_COHORT_REVIEW_TEST_DATABASE') != DATABASE
            or target.hostname not in {'127.0.0.1', 'localhost', '::1'} or target.path != '/' + DATABASE):
            raise RuntimeError('municipality proof requires the exact disposable cohort database')

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.release = 'synthetic-municipality-' + uuid.uuid4().hex
        self.member, self.record, observation = [str(uuid.uuid4()) for _ in range(3)]
        manifest = {'release_id': self.release, 'profile': 'official', 'fixture': 'synthetic'}
        self.manifest_sha = hashlib.sha256(canonical(manifest)).hexdigest()
        with psycopg.connect(self.url) as c:
            c.execute("INSERT INTO uec.sources(source_id,country_code,name,official_url,access_method) VALUES ('br.sif.registered','BR','Synthetic test source','https://example.invalid/','fixture') ON CONFLICT DO NOTHING")
            artifact = c.execute("INSERT INTO uec.raw_artifacts(storage_key,sha256,byte_size,retrieved_at) VALUES (%s,%s,0,now()) RETURNING artifact_id", (self.release, hashlib.sha256(self.release.encode()).hexdigest())).fetchone()[0]
            c.execute("INSERT INTO uec.source_records(source_record_id,source_id,source_record_key,artifact_id,raw_fields,parsed_at) VALUES (%s,'br.sif.registered',%s,%s,'{}',now())", (self.record,self.release,artifact))
            c.execute("INSERT INTO uec.facilities(facility_id,country_code,city) VALUES (%s,'BR','FIXTURE')", (self.member,))
            c.execute("INSERT INTO uec.observations(observation_id,facility_id,source_record_id,observed_at,first_observed_at,observation,classification,ruleset_id,rule_id,classification_category,classification_review_status) VALUES (%s,%s,%s,now(),now(),'{}','{}','synthetic','fixture','processing_and_preparation','approved')", (observation,self.member,self.record))
            c.execute("INSERT INTO uec.releases(release_id,status,ruleset_version,summary,profile,test_only) VALUES (%s,'promoted','synthetic','{}','official',false)", (self.release,))
            c.execute("INSERT INTO uec.release_manifests(release_id,manifest,manifest_sha256) VALUES (%s,%s,%s)", (self.release,Jsonb(manifest),self.manifest_sha))
            c.execute("INSERT INTO uec.public_discovery_read_models(release_id,manifest_sha256,content_sha256,row_count) VALUES (%s,%s,%s,1)", (self.release,self.manifest_sha,'b'*64))
            c.execute("""INSERT INTO uec.public_discovery_read_model_rows(release_id,facility_id,observation_id,source_record_id,country_code,city,display_precision,display_label,classification_category,observed_at,first_observed_at,provenance_origin_type,provenance_source_id,provenance_source_name,provenance_source_url,provenance_retrieved_at,source_rights_status)
                VALUES (%s,%s,%s,%s,'BR','FIXTURE','unmapped','Unmapped','processing_and_preparation',now(),now(),'official','br.sif.registered','Synthetic source','https://example.invalid/',now(),'cleared')""", (self.release,self.member,observation,self.record))
            c.execute("INSERT INTO uec.publication_review_events(source_record_id,release_id,factual_review_status,privacy_screening_status,maintainer_approval,publication_eligible,reviewer_role) VALUES (%s,%s,'unreviewed','passed','approved',true,'maintainer')", (self.record,self.release))
            self.generation = c.execute('SELECT generation FROM uec.public_suppression_generation').fetchone()[0]
        self.addCleanup(self.retire_fixture)
        artifact = {'schemaVersion':'uec-municipality-reference-artifact-v1','releaseId':self.release,
            'sourceId':'br.sif.registered','attribution':'Synthetic fixture','provenance':[],
            'municipalities':[{'code':'9999999','name':'Fixture','uf':'SP','point':[-46,-23],
                'boundary':{'type':'Polygon','coordinates':[[[-47,-24],[-45,-24],[-45,-22],[-47,-22],[-47,-24]]]},
                'members':[{'id':self.member,'sourceRecordId':self.record,'publicCity':'FIXTURE'}]}]}
        self.raw = canonical(artifact)
        self.artifact_path = self.root/(self.release+'.json'); self.artifact_path.write_bytes(self.raw)
        self.descriptor = {'schema_version':'uec-municipality-reference-manifest-v1','release_id':self.release,
            'profile':'official','source_id':'br.sif.registered','artifact_file':self.artifact_path.name,
            'artifact_sha256':hashlib.sha256(self.raw).hexdigest(),'artifact_bytes':len(self.raw),
            'attribution':'Synthetic fixture','provenance':[],'municipality_count':1,'member_count':1,
            'prepared_source_release_id':self.release,'prepared_against_manifest_sha256':self.manifest_sha,
            'prepared_against_suppression_generation':self.generation,
            'review':{'privacy':'passed','rights':'cleared','geometry':'approved','publication_eligible':True,
                      'actor':'synthetic-reviewer','method_references':['test:synthetic-method'],
                      'evidence_references':['test:synthetic-evidence']}}
        self.path = self.root/'descriptor.json'; self.save()

    def save(self):
        self.path.write_bytes(canonical(self.descriptor))

    def retire_fixture(self):
        # The genuine schema permits only one promoted release per profile.
        # Retire this test's own synthetic release, retaining its evidence.
        with psycopg.connect(self.url) as c:
            c.execute("UPDATE uec.releases SET status='validated' WHERE release_id=%s AND status='promoted'", (self.release,))

    def run_component(self, **kwargs):
        return component.run(self.url,self.path,DATABASE,**kwargs)

    def test_activation_replay_withdrawal_preserves_base_and_generation(self):
        self.assertEqual(self.run_component()['status'], 'ready_to_apply')
        result = self.run_component(apply=True,actor='synthetic-operator',reference='test:activation')
        self.assertEqual(result['status'],'activated')
        self.assertEqual(result['suppression_generation_after'],self.generation)
        self.assertEqual(self.run_component(apply=True)['status'],'already_active')
        with psycopg.connect(self.url) as c:
            self.assertEqual(c.execute('SELECT manifest_sha256 FROM uec.release_manifests WHERE release_id=%s',(self.release,)).fetchone()[0],self.manifest_sha)
            self.assertEqual(c.execute('SELECT count(*) FROM uec.release_municipality_events WHERE release_id=%s',(self.release,)).fetchone()[0],1)
            self.assertEqual(c.execute('SELECT count(*) FROM uec.public_discovery_api_read_model WHERE release_id=%s AND display_location IS NULL',(self.release,)).fetchone()[0],1)
            with self.assertRaises(psycopg.Error):
                with c.transaction(): c.execute('DELETE FROM uec.release_municipality_events WHERE release_id=%s',(self.release,))
            # Real view works with SELECT only; support payload/event tables stay private.
            with c.transaction(force_rollback=True):
                role = 'municipality_test_' + uuid.uuid4().hex
                c.execute(psycopg.sql.SQL('CREATE ROLE {}').format(psycopg.sql.Identifier(role)))
                c.execute(psycopg.sql.SQL('GRANT USAGE ON SCHEMA uec TO {}').format(psycopg.sql.Identifier(role)))
                c.execute(psycopg.sql.SQL('GRANT SELECT ON uec.public_municipality_reference_components TO {}').format(psycopg.sql.Identifier(role)))
                c.execute(psycopg.sql.SQL('SET LOCAL ROLE {}').format(psycopg.sql.Identifier(role)))
                self.assertEqual(c.execute('SELECT decision FROM uec.public_municipality_reference_components WHERE release_id=%s',(self.release,)).fetchone()[0],'activate')
                self.assertFalse(c.execute("SELECT has_table_privilege(current_user,'uec.release_municipality_artifacts','SELECT')").fetchone()[0])
        kwargs = dict(database_url=self.url,release_id=self.release,expected_database=DATABASE,
                      artifact_sha256=self.descriptor['artifact_sha256'],actor='synthetic-operator',reference='test:withdrawal')
        self.assertFalse(component.withdraw(**kwargs)['database_changed'])
        self.assertEqual(component.withdraw(**kwargs,apply=True)['status'],'withdrawn')
        self.assertFalse(component.withdraw(**kwargs,apply=True)['database_changed'])

    def test_pending_review_tampering_wrong_target_and_stale_identity_fail(self):
        self.descriptor['review']['rights']='pending'; self.save()
        self.assertFalse(self.run_component()['review_ready'])
        with self.assertRaisesRegex(ValueError,'review_pending'): self.run_component(apply=True)
        self.descriptor['review']['rights']='cleared'; self.save()
        with self.assertRaisesRegex(ValueError,'unexpected_target_database'):
            component.run(self.url,self.path,'wrong-database')
        self.descriptor['prepared_against_manifest_sha256']='f'*64; self.save()
        with self.assertRaisesRegex(ValueError,'not_prepared'): self.run_component()
        self.descriptor['prepared_against_manifest_sha256']=self.manifest_sha
        self.descriptor['prepared_against_suppression_generation']-=1; self.save()
        with self.assertRaisesRegex(ValueError,'generation_mismatch'): self.run_component()
        self.descriptor['prepared_against_suppression_generation']=self.generation; self.save()
        self.artifact_path.write_bytes(self.raw+b' ')
        with self.assertRaisesRegex(ValueError,'digest_mismatch'): self.run_component()

    def test_changed_public_binding_and_current_restrictions_reject_activation(self):
        artifact = json.loads(self.raw)
        artifact['municipalities'][0]['members'][0]['publicCity']='WRONG FIXTURE'
        raw = canonical(artifact); self.artifact_path.write_bytes(raw)
        self.descriptor.update(artifact_sha256=hashlib.sha256(raw).hexdigest(),artifact_bytes=len(raw)); self.save()
        with self.assertRaisesRegex(ValueError,'binding_mismatch'): self.run_component(apply=True)
        self.artifact_path.write_bytes(self.raw)
        self.descriptor.update(artifact_sha256=hashlib.sha256(self.raw).hexdigest(),artifact_bytes=len(self.raw))
        with psycopg.connect(self.url) as c:
            c.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES (%s,'public_access_revoked','privacy','test','synthetic')",(self.record,))
            self.descriptor['prepared_against_suppression_generation']=c.execute('SELECT generation FROM uec.public_suppression_generation').fetchone()[0]
        self.save()
        with self.assertRaisesRegex(ValueError,'binding_mismatch'): self.run_component(apply=True)


if __name__ == '__main__':
    unittest.main()
