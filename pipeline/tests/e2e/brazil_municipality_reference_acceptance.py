"""Explicit opt-in acceptance on the verified disposable v0 reference preview.

Follows public_v0_integration_acceptance; invoked separately from synthetic CI.
"""
import json
import os
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class BrazilMunicipalityReferenceAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.preview = os.environ.get('UEC_MUNICIPALITY_PREVIEW_ORIGIN', '').rstrip('/')
        cls.public = os.environ.get('UEC_API_ORIGIN', '').rstrip('/')
        if not cls.preview or not cls.public:
            raise unittest.SkipTest('set loopback preview and verified v0 API origins')
        for origin in [cls.preview, cls.public]:
            parsed = urllib.parse.urlsplit(origin)
            if parsed.scheme != 'http' or parsed.hostname not in {'127.0.0.1','localhost','::1'}:
                raise RuntimeError('acceptance requires loopback origins')
        cls.contract = json.loads((Path(__file__).parents[2]/'contracts/development-baseline.json').read_bytes())

    def get(self, origin, filters=None, headers=None):
        query = urllib.parse.urlencode({'profile':'official','release_id':self.contract['release_id'], **(filters or {})})
        request = urllib.request.Request(origin+'/api/v2/map/municipality-references?'+query, headers=headers or {})
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return response.status, response.headers, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, error.headers, None

    def test_full_cohort_uses_current_identity_and_allowlisted_members(self):
        status, headers, body = self.get(self.preview)
        self.assertEqual(status, 200)
        self.assertEqual(headers.get('Cache-Control'), 'no-store')
        data = body['data']
        self.assertEqual(data['releaseId'], self.contract['release_id'])
        self.assertEqual(data['manifestSha256'], self.contract['manifest_sha256'])
        groups = data['municipalities']; ids = set()
        self.assertEqual(len(groups), 1482)
        self.assertEqual(sum(len(group['members']) for group in groups), 3133)
        for group in groups:
            self.assertIn(group['boundary']['type'], ['Polygon','MultiPolygon'])
            for member in group['members']:
                self.assertEqual(set(member), {'id','categoryKeys'})
                self.assertTrue(member['id'] not in ids, 'duplicate member identity')
                ids.add(member['id'])
        self.assertEqual(len(ids), 3133)

    def test_private_candidate_is_not_a_public_release(self):
        status, _, body = self.get(self.public)
        self.assertEqual(status, 200)
        self.assertEqual(len(body['data']['municipalities']), 0)
        status, _, _ = self.get(self.public, headers={'x-uec-dev-preview-token':'invalid-local-test-token-0000000000000000'})
        self.assertEqual(status, 401)

    def test_record_lookup_requires_the_requested_eligible_member(self):
        status, _, body = self.get(self.preview)
        self.assertEqual(status, 200)
        group = body['data']['municipalities'][0]
        member_id = group['members'][0]['id']
        status, _, selected = self.get(self.preview, {'facility_id':member_id})
        self.assertEqual(status, 200)
        self.assertEqual(len(selected['data']['municipalities']), 1)
        self.assertTrue(selected['data']['municipalities'][0]['code'] == group['code'])
        self.assertTrue(any(member['id'] == member_id for member in selected['data']['municipalities'][0]['members']))
        status, _, missing = self.get(self.preview, {'facility_id':'00000000-0000-4000-8000-000000000000'})
        self.assertEqual(status, 200)
        self.assertEqual(len(missing['data']['municipalities']), 0)
        status, _, _ = self.get(self.preview, {'facility_id':'invalid-record'})
        self.assertEqual(status, 400)

    def test_filters_and_literal_text_search(self):
        for filters in [{'country_code':'CL'}, {'source_id':'synthetic.other'}, {'category_keys':'slaughter'}]:
            status, _, body = self.get(self.preview, filters)
            self.assertEqual(status, 200)
            self.assertEqual(len(body['data']['municipalities']), 0)
        status, _, body = self.get(self.preview, {'q':'Bastos'})
        self.assertEqual(status, 200)
        self.assertEqual(len(body['data']['municipalities']), 1)
        self.assertEqual(sum(len(group['members']) for group in body['data']['municipalities']), 40)

    def test_spatial_membership_cannot_be_inferred_from_a_reference_point(self):
        for filters in [{'radius_km':'10'}, {'category_keys':''}, {'category_keys':'slaughter,'}]:
            status, _, _ = self.get(self.preview, filters)
            self.assertEqual(status, 400)


if __name__ == '__main__':
    unittest.main()
