import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from .municipality_references import build, canonical, validate_descriptor


class ReferenceTests(unittest.TestCase):
    def fixture(self):
        row = {'facility_id': '00000000-0000-4000-8000-000000000001', 'source_record_id': '00000000-0000-4000-8000-000000000002',
               'normalized': {'establishment_id': '001', 'municipality': 'Fixture', 'state': 'SP'}, 'city': 'FIXTURE'}
        geometry = {'type': 'Polygon', 'coordinates': [[[-47, -24], [-45, -24], [-45, -22], [-47, -22], [-47, -24]]]}
        identity = {'release_id': 'fixture', 'manifest_sha256': 'a'*64, 'suppression_generation': 2}
        refs = {('FIXTURE', 'SP'): ('9999999', 'Fixture', 'SP', (-46, -23))}
        return row, geometry, identity, refs

    def test_missing_public_locality_or_unverified_boundary_is_excluded(self):
        row, shape, identity, refs = self.fixture()
        artifact, report = build([row], [row], refs, {'9999999': shape}, identity, [])
        self.assertEqual(report['represented_records'], 1)
        self.assertEqual(set(artifact['municipalities'][0]['members'][0]), {'id', 'sourceRecordId', 'publicCity'})
        _, no_boundary = build([row], [row], refs, {}, identity, [])
        self.assertEqual(no_boundary['excluded_records'], {'reference_outside_or_missing_boundary': 1})
        _, no_city = build([{**row, 'city': None}], [row], refs, {'9999999': shape}, identity, [])
        self.assertEqual(no_city['excluded_records'], {'public_locality_unavailable': 1})

    def test_publication_requires_review_and_unchanged_bytes_and_generation(self):
        row, shape, identity, refs = self.fixture()
        artifact, report = build([row], [row], refs, {'9999999': shape}, identity, [])
        raw = canonical(artifact)
        descriptor = {'schema_version': 'uec-municipality-reference-manifest-v1','release_id':'fixture','profile':'official',
                      'artifact_file':'fixture.json','artifact_sha256':hashlib.sha256(raw).hexdigest(),'artifact_bytes':len(raw),
                      'source_id':'br.sif.registered','municipality_count':1,'member_count':1,'attribution':artifact['attribution'],
                      'provenance':[],'prepared_against_manifest_sha256':identity['manifest_sha256'],
                      'prepared_against_suppression_generation':2,'prepared_source_release_id':'fixture','review':{'privacy':'pending','rights':'pending','geometry':'pending',
                      'publication_eligible':False,'actor':'','method_references':[],'evidence_references':[]}}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); target = root/'fixture.json'; target.write_bytes(raw)
            path = root/'descriptor.json'; path.write_bytes(canonical(descriptor))
            with self.assertRaisesRegex(ValueError, 'review_pending'):
                validate_descriptor(path, 'fixture', 'official', 2)
            descriptor['review'] = {'privacy':'passed','rights':'cleared','geometry':'approved','publication_eligible':True,
                                    'actor':'synthetic-reviewer','method_references':['fixture/method'],'evidence_references':['fixture/evidence']}
            path.write_bytes(canonical(descriptor))
            self.assertEqual(validate_descriptor(path, 'fixture', 'official', 2)['member_count'], 1)
            for actor in [' ', 'synthetic\nreviewer']:
                descriptor['review']['actor'] = actor
                path.write_bytes(canonical(descriptor))
                with self.assertRaisesRegex(ValueError, 'review_pending'):
                    validate_descriptor(path, 'fixture', 'official', 2)
            descriptor['review']['actor'] = 'synthetic-reviewer'
            path.write_bytes(canonical(descriptor))
            with self.assertRaisesRegex(ValueError, 'generation_mismatch'):
                validate_descriptor(path, 'fixture', 'official', 3)
            target.write_bytes(raw+b' ')
            with self.assertRaisesRegex(ValueError, 'digest_mismatch'):
                validate_descriptor(path, 'fixture', 'official', 2)


if __name__ == '__main__':
    unittest.main()
