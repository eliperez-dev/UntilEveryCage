import hashlib
import unittest
from .municipality_pilot import build, contains, reconciliation, validate_public_proof


def record(sif="001", municipality="Fixture", facility="00000000-0000-4000-8000-000000000001"):
    return {"facility_id": facility, "source_identifier": "internal-grouped-id-not-a-sif",
            "normalized": {"establishment_id": sif, "municipality": municipality, "state": "SP"},
            "canonical_name": None, "classification_category": "unclassified"}


class MunicipalityPilotTests(unittest.TestCase):
    def test_public_proof_rejects_changed_snapshot_or_nonpublic_projection(self):
        raw = b'[]'
        identity = {'release_id': 'fixture', 'manifest_sha256': 'a' * 64, 'suppression_generation': 3}
        proof = {**identity, 'proof': 'verified-public-projection', 'eligible_records': 0,
                 'transaction_isolation': 'repeatable_read', 'projection': 'uec.public_discovery_api_read_model',
                 'projection_sha256': hashlib.sha256(raw).hexdigest()}
        validate_public_proof(proof, identity, raw, 0)
        for change in ({'suppression_generation': 4}, {'projection': 'uec.public_discovery_read_model_rows'}, {'projection_sha256': 'b' * 64}):
            with self.assertRaisesRegex(ValueError, 'proof_mismatch'):
                validate_public_proof({**proof, **change}, identity, raw, 0)

    def test_reconciliation_uses_native_key_and_does_not_infer_closure(self):
        rows = [{"NR_SIF": "001", "MUNICIPIO": "Fixture", "UF": "SP"},
                {"NR_SIF": "001", "MUNICIPIO": "Fixture", "UF": "SP"},
                {"NR_SIF": "003", "MUNICIPIO": "Other", "UF": "SP"}]
        result = reconciliation([record(), record("002", facility="00000000-0000-4000-8000-000000000002")], rows)
        self.assertEqual((result["shared_keys"], result["published_only"], result["fresh_only"]), (1, 1, 1))
        self.assertFalse(result["closure_inferred"])

    def test_singleton_keeps_baseline_record_identity_and_only_reference_geometry(self):
        geometry = {"type": "Polygon", "coordinates": [[[-47, -24], [-45, -24], [-45, -22], [-47, -22], [-47, -24]]]}
        identity = {"release_id": "test", "manifest_sha256": "a" * 64, "suppression_generation": 1}
        references = {("FIXTURE", "SP"): ("9999999", "Fixture", "SP", (-46, -23))}
        published = record()
        baseline = record(facility="00000000-0000-4000-8000-000000000099")
        result = build([published], [baseline], references, {"9999999": geometry}, identity, ["9999999"])
        member = result["municipalities"][0]["members"][0]
        self.assertEqual(member["id"], baseline["facility_id"])
        self.assertEqual(set(member), {"id", "sif", "name", "categoryKeys"})
        with self.assertRaisesRegex(ValueError, "membership_differ"):
            build([published], [record("002")], references, {"9999999": geometry}, identity, ["9999999"])

    def test_holes_and_outside_points_do_not_become_reference_locations(self):
        shape = {"type": "Polygon", "coordinates": [
            [[-48, -25], [-44, -25], [-44, -21], [-48, -21], [-48, -25]],
            [[-47, -24], [-45, -24], [-45, -22], [-47, -22], [-47, -24]]]}
        self.assertFalse(contains((-46, -23), shape))
        self.assertFalse(contains((-40, -20), shape))
        self.assertTrue(contains((-47.5, -24.5), shape))


if __name__ == "__main__":
    unittest.main()
