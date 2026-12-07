"""Opt-in before/after search parity on two APIs serving the same v0 copy.

Set UEC_BACKEND_BASELINE_ORIGIN and UEC_API_ORIGIN. Real rows stay in memory;
assertion failures contain only bounded case labels, never response payloads.
"""
import json
import os
from pathlib import Path
import unittest
import urllib.parse
import urllib.request


class BackendSearchAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.origins = [os.environ.get(name, "").rstrip("/") for name in
                       ("UEC_BACKEND_BASELINE_ORIGIN", "UEC_API_ORIGIN")]
        if not all(cls.origins):
            raise unittest.SkipTest("set both API origins for the disposable v0 comparison")
        if any(urllib.parse.urlsplit(origin).hostname not in {"127.0.0.1", "localhost"}
               for origin in cls.origins):
            raise RuntimeError("v0 before/after acceptance requires loopback APIs")
        baseline = json.loads((Path(__file__).parents[2] / "contracts/development-baseline.json").read_text())
        cls.release = baseline["release_id"]
        cls.base = {"profile": "official", "release_id": cls.release}
        for origin in cls.origins:
            manifest = cls.get(origin, "/api/v2/releases/manifest", cls.base)["data"]
            if manifest["manifest_sha256"] != baseline["manifest_sha256"]:
                raise RuntimeError("API does not serve the approved v0 identity")
        facets = [cls.get(origin, "/api/v2/discovery/facets", cls.base) for origin in cls.origins]
        if facets[0] != facets[1]:
            raise RuntimeError("v0 facet responses differ before search testing")
        cls.countries = [row["value"] for row in facets[0]["dimensions"]["country_code"]]

    @staticmethod
    def get(origin, path, params):
        request = urllib.request.Request(origin + path + "?" + urllib.parse.urlencode(params))
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.load(response)

    def compare(self, label, path="/api/v2/locations", **filters):
        params = {**self.base, **filters}
        responses = [self.get(origin, path, params) for origin in self.origins]
        self.assertTrue(responses[0] == responses[1], label + ": complete response differs")
        return responses[1]

    def test_country_and_category_totals_order_and_pagination(self):
        for countries in [self.countries[0], self.countries[-1],
                          ",".join(self.countries[:2]), ",".join(self.countries[:2] * 2)]:
            for category in [None, "slaughter", "slaughter,processing_and_preparation"]:
                filters = {"country_code": countries, "limit": 7}
                if category:
                    filters["category_keys"] = category
                first = self.compare("country-category first page", **filters)
                if first["meta"].get("next_cursor"):
                    self.compare("country-category cursor page", **filters,
                                 cursor=first["meta"]["next_cursor"])
                self.compare("country-category offset page", **filters, offset=3)

    def test_legacy_text_and_literal_metacharacters(self):
        for query in ["farm", "milk", "farm%", "farm_", "farm\\", "backend-no-match-98e28f40"]:
            self.compare("legacy literal search", q=query, limit=7)
            self.compare("legacy search map membership", "/api/v2/map/matches", q=query)

    def test_deferred_text_pages_match_exact_search(self):
        baseline, candidate = self.origins
        cases = [
            {"q": "processing"}, {"q": "farm"}, {"q": "farm%"},
            {"q": "farm_"}, {"q": "farm\\"}, {"q": "backend-no-match-98e28f40"},
            {"q": "farm", "country_code": self.countries[0]},
            {"q": "processing", "category_keys": "processing_and_preparation"},
        ]
        for index, filters in enumerate(cases):
            def compare_page(**paging):
                params = {**self.base, **filters, "limit": 7, **paging}
                exact = self.get(baseline, "/api/v2/locations", params)
                deferred = self.get(candidate, "/api/v2/locations", {
                    **params, "defer_total": "true", "include_map_matches": "true",
                })
                self.assertTrue(exact["data"] == deferred["data"], f"case {index}: page rows differ")
                self.assertTrue(exact["meta"]["next_cursor"] == deferred["meta"]["next_cursor"],
                                f"case {index}: cursor differs")
                self.assertNotIn("total_count", deferred["meta"])
                self.assertNotIn("map_matches", deferred["meta"])
                return exact

            first = compare_page()
            if first["meta"]["next_cursor"]:
                compare_page(cursor=first["meta"]["next_cursor"])
                compare_page(offset=3)
            matches = self.get(candidate, "/api/v2/map/matches", {**self.base, **filters})
            self.assertEqual(matches["meta"]["total_count"], first["meta"]["total_count"])

    def test_bbox_radius_and_mapped_membership(self):
        point_page = self.compare("mapped sample", display_precision="exact,source_reported,approximate", limit=1)
        self.assertTrue(bool(point_page["data"]), "v0 has no suitable public point")
        point = point_page["data"][0]
        longitude, latitude = point["longitude"], point["latitude"]
        cases = [
            {"min_lon": longitude - .01, "min_lat": latitude - .01,
             "max_lon": longitude + .01, "max_lat": latitude + .01},
            {"min_lon": 170, "min_lat": -70, "max_lon": 175, "max_lat": -65},
            {"min_lon": -179, "min_lat": -85, "max_lon": 179, "max_lat": 85},
            {"longitude": longitude, "latitude": latitude, "radius_km": 10},
        ]
        for filters in cases:
            listing = self.compare("spatial list", **filters, limit=7)
            matches = self.compare("spatial map membership", "/api/v2/map/matches", **filters)
            self.assertEqual(listing["meta"]["total_count"], matches["meta"]["total_count"])
            ids = set(matches["data"]["facility_ids"])
            self.assertTrue(all(row["facility_id"] in ids for row in listing["data"]
                                if row["latitude"] is not None and row["longitude"] is not None),
                            "mapped list and map membership disagree")
            inline = self.get(self.origins[1], "/api/v2/locations",
                              {**self.base, **filters, "limit": 7, "include_map_matches": "true"})
            if matches["meta"]["mapped_count"] <= 4096:
                self.assertTrue(inline["meta"].get("map_matches") == matches,
                                "inline and standalone map membership disagree")
            else:
                self.assertNotIn("map_matches", inline["meta"])


if __name__ == "__main__":
    unittest.main()
