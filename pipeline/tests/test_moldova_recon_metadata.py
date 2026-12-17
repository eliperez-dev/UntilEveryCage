import json
import unittest
from pathlib import Path

from pipeline.tests.source_discovery import country_evidence
ROOT=Path(__file__).resolve().parents[2]
class MoldovaReconMetadataTests(unittest.TestCase):
    def test_row_free_moldova_recon_is_present(self):
        text=country_evidence("md")
        self.assertIn("row-free",text); self.assertIn("Recommended next country: Ukraine",text)
    def test_moldova_sources_have_conservative_status(self):
        registry=json.loads((ROOT/"pipeline"/"source_registry.json").read_text(encoding="utf-8")); status=json.loads((ROOT/"docs"/"source-status.json").read_text(encoding="utf-8"))
        ids={s["source_id"] for s in registry["sources"] if s["source_id"].startswith("md.")}
        self.assertEqual(ids,{s["source_id"] for s in status["sources"] if s["source_id"].startswith("md.")}); self.assertEqual(len(ids),6)
        for s in status["sources"]:
            if s["source_id"].startswith("md."): self.assertEqual(s["publication_eligibility"],"blocked"); self.assertNotEqual(s["runtime_health"],"healthy")
if __name__ == "__main__": unittest.main()
