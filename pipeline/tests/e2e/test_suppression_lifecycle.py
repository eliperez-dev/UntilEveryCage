"""Synthetic suppression lifecycle coverage for every controlled V2 route."""

import csv
import hashlib
import importlib.util
import io
import json
import os
import unittest
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import psycopg
from psycopg.types.json import Jsonb
from pipeline.geocoding.base import GeocodeOutcome
from pipeline.taxonomy.persistence import persist_uec_assignment_set
from pipeline.taxonomy_crosswalk import crosswalk_document

try:
    from .fixture import E2EEnvironment
except ImportError:
    from fixture import E2EEnvironment


ROOT = Path(__file__).parents[2]


def load_script(path):
    spec = importlib.util.spec_from_file_location(path.stem.replace("-", "_"), path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


VALIDATE = load_script(ROOT / "scripts/stages/validate-release.py")
PROMOTE = load_script(ROOT / "scripts/stages/promote-release.py")
WORKER = load_script(ROOT / "scripts/stages/geocode-worker.py")


class SuppressionLifecycleE2ETests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.environ.get("UEC_RUN_E2E") != "1":
            raise unittest.SkipTest("set UEC_RUN_E2E=1 to run Docker-backed E2E tests")
        cls.env = E2EEnvironment().start()
        try:
            cls.seed_synthetic_fixture()
        except Exception:
            cls.env.stop()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.env.stop()

    @classmethod
    def seed_synthetic_fixture(cls):
        now = datetime.now(timezone.utc)
        cls.private_marker = f"synthetic-private-{uuid.uuid4().hex}"
        cls.source_record_id = uuid.uuid4()
        cls.facility_id = uuid.uuid4()
        cls.observation_id = uuid.uuid4()
        artifact_id = uuid.uuid4()
        cls.case_id = uuid.uuid4()
        with psycopg.connect(cls.env.database_url) as db:
            with db.transaction():
                db.execute(
                    "INSERT INTO uec.sources (source_id,country_code,name,official_url,access_method) "
                    "VALUES ('e2e.suppression','DK','Synthetic suppression source',"
                    "'https://example.invalid/suppression','fixture')"
                )
                db.execute(
                    "INSERT INTO uec.releases (release_id,status,ruleset_version,profile,summary) "
                    "VALUES ('e2e-suppression-old','promoted','synthetic-v1','official','{}')"
                )
                manifest = {
                    "eligible_record_count": 1,
                    "manifest_version": "v1",
                    "profile": "official",
                    "release_id": "e2e-suppression-old",
                    "ruleset_version": "synthetic-v1",
                    "source_ids": ["e2e.suppression"],
                }
                encoded = json.dumps(manifest, sort_keys=True, separators=(",", ":"))
                cls.manifest_sha256 = hashlib.sha256(encoded.encode()).hexdigest()
                db.execute(
                    "INSERT INTO uec.release_manifests (release_id,manifest,manifest_sha256) VALUES (%s,%s::jsonb,%s)",
                    ("e2e-suppression-old", encoded, cls.manifest_sha256),
                )
                db.execute(
                    "INSERT INTO uec.raw_artifacts (artifact_id,storage_key,sha256,byte_size,retrieved_at) "
                    "VALUES (%s,'e2e/suppression/old',%s,1,%s)",
                    (artifact_id, uuid.uuid4().hex * 2, now),
                )
                db.execute(
                    "INSERT INTO uec.source_records "
                    "(source_record_id,source_id,source_record_key,artifact_id,raw_fields,parsed_at) "
                    "VALUES (%s,'e2e.suppression','same-source-key',%s,%s::jsonb,%s)",
                    (cls.source_record_id, artifact_id, json.dumps({"private": cls.private_marker}), now),
                )
                db.execute(
                    "INSERT INTO uec.facilities "
                    "(facility_id,canonical_name,country_code,street_address,postal_code,city) "
                    "VALUES (%s,'Synthetic eligible target','DK',%s,'99999','Suppressionby')",
                    (cls.facility_id, cls.private_marker),
                )
                db.execute(
                    "INSERT INTO uec.observations "
                    "(observation_id,facility_id,source_record_id,observed_at,observation,classification,"
                    "ruleset_id,rule_id,classification_category,classification_review_status,default_visible,"
                    "coordinate_review_status,first_observed_at) VALUES (%s,%s,%s,%s,'{}','{}','synthetic-v1',"
                    "'fixture','slaughter','approved',true,'approved',%s)",
                    (cls.observation_id, cls.facility_id, cls.source_record_id, now, now),
                )
                db.execute(
                    "INSERT INTO uec.release_members (release_id,facility_id,observation_id,default_visible) "
                    "VALUES ('e2e-suppression-old',%s,%s,true)",
                    (cls.facility_id, cls.observation_id),
                )
                db.execute(
                    "INSERT INTO uec.publication_review_events "
                    "(source_record_id,release_id,factual_review_status,privacy_screening_status,"
                    "maintainer_approval,publication_eligible,reviewer_role) VALUES (%s,'e2e-suppression-old',"
                    "'reviewed','passed','approved',true,'maintainer')",
                    (cls.source_record_id,),
                )
                db.execute(
                    "INSERT INTO uec.geocode_results "
                    "(source_record_id,provider_id,query,match_method,status,attempt_number,result,queried_at) "
                    "VALUES (%s,'synthetic',%s,'fixture','accepted',1,ST_SetSRID(ST_MakePoint(12,56),4326)::geography,%s)",
                    (cls.source_record_id, cls.private_marker, now),
                )
        # Separate commits make the older processing assignment unambiguously
        # older than the current slaughter mapping for this same observation.
        for version, primary, leaf in (("older", "processing_and_preparation", "processing"),
                                       ("current", "slaughter", "slaughter")):
            with psycopg.connect(cls.env.database_url) as db:
                persist_uec_assignment_set(db, observation_id=str(cls.observation_id),
                    source_record_id=str(cls.source_record_id), artifact_id=str(artifact_id),
                    document={**crosswalk_document("dk.smiley"), "source_id": "e2e.suppression",
                              "crosswalk_version": "synthetic-" + version},
                    assignment_rows=[{"primary_key": primary, "leaf_key": leaf, "leaf_label": leaf,
                                      "mapping_method": "direct", "mapping_status": "mapped"}])
        cls.env.build_public_read_model("e2e-suppression-old")

    def _queue_geocode(self, provider, query, *, started_at=None):
        job_id = uuid.uuid4()
        with psycopg.connect(self.env.database_url) as db:
            with db.transaction():
                db.execute(
                    "INSERT INTO uec.geocode_jobs (job_id,source_record_id,provider_id,query) VALUES (%s,%s,%s,%s)",
                    (job_id, self.source_record_id, provider, query),
                )
                event_type = "started" if started_at else "queued"
                db.execute(
                    "INSERT INTO uec.geocode_job_events (job_id,event_type,attempt_number,occurred_at) VALUES (%s,%s,1,%s)",
                    (job_id, event_type, started_at or datetime.now(timezone.utc)),
                )
        return job_id

    def test_0_radius_matches_and_facet_cache_before_suppression(self):
        # Before any facet request this process has no cached release total.
        _, uncached_page = self.get_json("/api/v2/locations?limit=1")
        _, facets = self.get_json("/api/v2/discovery/facets")
        self.assertEqual(sum(row["count"] for row in facets["dimensions"]["country_code"]), 1)
        self.assertEqual(facets["dimensions"]["mapped_country_code"], [{"value": "DK", "count": 1}])
        self.assertEqual(facets["meta"]["manifest_sha256"], self.manifest_sha256)
        with psycopg.connect(self.env.database_url) as db:
            generation = db.execute("SELECT generation FROM uec.public_suppression_generation").fetchone()[0]
        self.assertEqual(facets["meta"]["suppression_generation"], generation)
        type(self).initial_facet_generation = generation
        _, cached = self.get_json("/api/v2/discovery/facets")
        self.assertEqual(cached, facets)
        _, cached_page = self.get_json("/api/v2/locations?limit=1")
        self.assertEqual(cached_page, uncached_page)
        for pagination in ("offset=10", "cursor=" + str(self.facility_id)):
            _, beyond = self.get_json("/api/v2/locations?" + pagination)
            self.assertEqual(beyond["data"], [])
            self.assertEqual(beyond["meta"]["total_count"], 1)
            self.assertIsNone(beyond["meta"]["next_cursor"])
        for filters in ("country_code=US", "q=not-a-matching-name"):
            _, empty = self.get_json("/api/v2/locations?" + filters)
            self.assertEqual(empty["data"], [])
            self.assertEqual(empty["meta"]["total_count"], 0)
        _, matches = self.get_json("/api/v2/map/matches?release_id=e2e-suppression-old&latitude=55&longitude=10&radius_km=500")
        self.assertEqual(matches["data"]["facility_ids"], [str(self.facility_id)])
        for scope in ("", "&min_lon=9&min_lat=54&max_lon=13&max_lat=58",
                      "&latitude=55&longitude=10&radius_km=500", "&q=Synthetic",
                      "&source_id=e2e.suppression"):
            query = "release_id=e2e-suppression-old&category_keys=slaughter&country_code=DK" + scope
            _, native_matches = self.get_json("/api/v2/map/matches?" + query)
            self.assertEqual(native_matches["data"]["facility_ids"], [str(self.facility_id)])
            _, page = self.get_json("/api/v2/locations?limit=1&" + query)
            self.assertEqual([row["facility_id"] for row in page["data"]], [str(self.facility_id)])
            self.assertEqual(page["data"][0]["taxonomy_display_category"], "slaughter")
            self.assertEqual(page["meta"]["total_count"], 1)
            _, beyond = self.get_json("/api/v2/locations?offset=10&" + query)
            self.assertEqual(beyond["data"], [])
            self.assertEqual(beyond["meta"]["total_count"], 1)
        _, obsolete = self.get_json("/api/v2/locations?category_keys=processing_and_preparation")
        self.assertEqual(obsolete["data"], [])
        self.assertEqual(obsolete["meta"]["total_count"], 0)

    def test_1_cached_facets_reject_corrupt_manifest(self):
        _, before = self.get_json("/api/v2/discovery/facets")
        # This corruption is confined to the disposable synthetic database.
        with psycopg.connect(self.env.database_url) as db:
            original = db.execute("SELECT manifest FROM uec.release_manifests WHERE release_id='e2e-suppression-old'").fetchone()[0]
            db.execute("ALTER TABLE uec.release_manifests DISABLE TRIGGER release_manifests_append_only")
            db.execute("UPDATE uec.release_manifests SET manifest=manifest || '{\"tampered\":true}'::jsonb WHERE release_id='e2e-suppression-old'")
            db.execute("ALTER TABLE uec.release_manifests ENABLE TRIGGER release_manifests_append_only")
        try:
            for route in ("/api/v2/discovery/facets", "/api/v2/locations?limit=1", "/api/v2/locations?category_keys=slaughter&country_code=DK&limit=1"):
                with self.assertRaises(urllib.error.HTTPError) as invalid:
                    self.get_json(route)
                self.assertEqual(invalid.exception.code, 503)
                self.assertEqual(json.loads(invalid.exception.read())["error"]["code"], "release_manifest_invalid")
        finally:
            with psycopg.connect(self.env.database_url) as db:
                db.execute("ALTER TABLE uec.release_manifests DISABLE TRIGGER release_manifests_append_only")
                db.execute("UPDATE uec.release_manifests SET manifest=%s WHERE release_id='e2e-suppression-old'", (Jsonb(original),))
                db.execute("ALTER TABLE uec.release_manifests ENABLE TRIGGER release_manifests_append_only")
        _, restored = self.get_json("/api/v2/discovery/facets")
        self.assertEqual(restored, before)

    def test_2_country_list_tracks_content_identity(self):
        _, expected = self.get_json("/api/v2/locations?limit=1&country_code=DK")
        with psycopg.connect(self.env.database_url) as db:
            original = db.execute("SELECT content_sha256 FROM uec.public_discovery_read_models WHERE release_id='e2e-suppression-old'").fetchone()[0]

        def set_content(digest):
            # Only this disposable synthetic database may change component identity.
            with psycopg.connect(self.env.database_url) as db:
                db.execute("ALTER TABLE uec.public_discovery_read_models DISABLE TRIGGER public_discovery_read_models_append_only")
                db.execute("UPDATE uec.public_discovery_read_models SET content_sha256=%s WHERE release_id='e2e-suppression-old'", (digest,))
                db.execute("ALTER TABLE uec.public_discovery_read_models ENABLE TRIGGER public_discovery_read_models_append_only")

        try:
            # LRU eviction is covered by the cache unit test. One changed
            # identity exercises HTTP miss/rebuild/hit without exceeding the
            # real 60-request/minute limiter on fast CI hosts.
            set_content(hashlib.sha256(b"synthetic-component").hexdigest())
            _, miss = self.get_json("/api/v2/locations?limit=1&country_code=DK")
            self.assertEqual(miss, expected)
            self.get_json("/api/v2/discovery/facets")
            _, hit = self.get_json("/api/v2/locations?limit=1&country_code=DK")
            self.assertEqual(hit, expected)
        finally:
            set_content(original)
        _, restored = self.get_json("/api/v2/locations?limit=1&country_code=DK")
        self.assertEqual(restored, expected)

    def test_3_category_totals_follow_latest_assignments_and_union_without_duplicates(self):
        with psycopg.connect(self.env.database_url) as db:
            artifact_id = db.execute("SELECT artifact_id FROM uec.source_records WHERE source_record_id=%s", (self.source_record_id,)).fetchone()[0]
            persist_uec_assignment_set(db, observation_id=str(self.observation_id),
                source_record_id=str(self.source_record_id), artifact_id=str(artifact_id),
                document={**crosswalk_document("dk.smiley"), "source_id":"e2e.suppression",
                          "crosswalk_version":"synthetic-overlapping-primaries"},
                assignment_rows=[{"primary_key":primary,"leaf_key":leaf,"leaf_label":leaf,
                                  "mapping_method":"direct","mapping_status":"mapped"}
                                 for primary,leaf in (("slaughter","slaughter"),("processing_and_preparation","processing"))])
        # New assignments invalidate the previous category totals immediately.
        _, before_warm = self.get_json("/api/v2/locations?category_keys=processing_and_preparation&limit=1")
        self.assertEqual(before_warm["meta"]["total_count"], 1)
        _, facets = self.get_json("/api/v2/discovery/facets")
        self.assertGreater(facets["meta"]["suppression_generation"], self.initial_facet_generation)
        _, cached = self.get_json("/api/v2/locations?category_keys=processing_and_preparation&limit=1")
        self.assertEqual(cached, before_warm)
        _, union = self.get_json("/api/v2/locations?category_keys=slaughter,processing_and_preparation&limit=1")
        self.assertEqual(union["meta"]["total_count"], 1)
        self.assertEqual([row["facility_id"] for row in union["data"]], [str(self.facility_id)])

    def test_a_worker_claims_job_and_records_append_only_result(self):
        job_id = self._queue_geocode("synthetic-lease", "private lease query")

        class Adapter:
            def geocode(self, _query):
                return GeocodeOutcome("review_required", "review_provider_candidate", 55.6, 12.5, "fixture", "building", "fixture", False, {"fixture": True})

        with patch.object(WORKER, "get_adapter", return_value=Adapter()):
            count = WORKER.run(self.env.database_url, "synthetic-lease", 1, 0, 1, worker_id="e2e-worker")
        self.assertEqual(count, 1)
        with psycopg.connect(self.env.database_url) as db:
            events = db.execute(
                "SELECT event_type,worker_id FROM uec.geocode_job_events WHERE job_id=%s ORDER BY occurred_at,event_id",
                (job_id,),
            ).fetchall()
            self.assertEqual([row[0] for row in events], ["queued", "started", "review_required"])
            self.assertEqual(events[-1][1], "e2e-worker")
            self.assertEqual(db.execute("SELECT count(*) FROM uec.geocode_results WHERE source_record_id=%s AND provider_id='synthetic-lease'", (self.source_record_id,)).fetchone()[0], 1)

    def test_b_worker_recovers_an_expired_lease(self):
        job_id = self._queue_geocode(
            "synthetic-stale", "private stale query",
            started_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )

        class Adapter:
            def geocode(self, _query):
                return GeocodeOutcome("unresolved", "unresolved", None, None, None, None, "fixture", False, [])

        with patch.object(WORKER, "get_adapter", return_value=Adapter()):
            count = WORKER.run(self.env.database_url, "synthetic-stale", 1, 0, 1, lease_timeout=60, worker_id="recovery-worker")
        self.assertEqual(count, 1)
        with psycopg.connect(self.env.database_url) as db:
            attempts = db.execute("SELECT attempt_number,event_type FROM uec.geocode_job_events WHERE job_id=%s ORDER BY occurred_at,event_id", (job_id,)).fetchall()
        self.assertEqual(attempts[-2:], [(2, "started"), (2, "unresolved")])

    def test_c_daily_budget_stops_before_provider_call(self):
        self._queue_geocode("synthetic-budget", "already counted", started_at=datetime.now(timezone.utc))
        self._queue_geocode("synthetic-budget", "must remain queued")
        with psycopg.connect(self.env.database_url) as db:
            with db.transaction():
                db.execute(
                    """
                    INSERT INTO uec.geocode_provider_budgets
                        (provider_id,budget_date,daily_limit,reserved_requests,last_reserved_at)
                    VALUES ('synthetic-budget',(now() AT TIME ZONE 'UTC')::date,1,1,clock_timestamp())
                    """
                )

        class Adapter:
            calls = 0

            def geocode(self, _query):
                self.calls += 1
                raise AssertionError("daily budget must stop before provider call")

        adapter = Adapter()
        with patch.object(WORKER, "get_adapter", return_value=adapter):
            count = WORKER.run(self.env.database_url, "synthetic-budget", 1, 0, 1, daily_budget=1)
        self.assertEqual(count, 0)
        self.assertEqual(adapter.calls, 0)

    def get_json(self, path):
        with urllib.request.urlopen(f"http://localhost:{self.env.api_port}{path}", timeout=10) as response:
            return response.status, json.loads(response.read())

    def get_csv(self):
        with urllib.request.urlopen(
            f"http://localhost:{self.env.api_port}/api/v2/locations.csv?profile=official", timeout=10
        ) as response:
            return response.status, response.read().decode("utf-8")

    def test_indexed_restriction_routes_preserve_live_suppression_semantics(self):
        source_id = f"e2e.suppression.routes.{uuid.uuid4().hex}"
        now = datetime.now(timezone.utc)
        facility_link_id, facility_observation_id = uuid.uuid4(), uuid.uuid4()
        record_ids = {
            key: uuid.uuid4()
            for key in ("link", "observation", "source_key", "expired", "lifted", "revoked", "restored")
        }
        case_ids = {key: uuid.uuid4() for key in ("link", "duplicate_key", "observation", "source_key", "expired", "lifted")}

        class RollbackFixture(Exception):
            pass

        try:
            with psycopg.connect(self.env.database_url) as db:
                with db.transaction():
                    db.execute(
                        "INSERT INTO uec.sources (source_id,country_code,name,official_url,access_method) "
                        "VALUES (%s,'US','Synthetic restriction routes','https://example.invalid/routes','fixture')",
                        (source_id,),
                    )
                    for ordinal, (key, record_id) in enumerate(record_ids.items(), start=1):
                        artifact_id = uuid.uuid4()
                        db.execute(
                            "INSERT INTO uec.raw_artifacts (artifact_id,storage_key,sha256,byte_size,retrieved_at) "
                            "VALUES (%s,%s,%s,1,%s)",
                            (artifact_id, f"e2e/suppression/routes/{ordinal}", uuid.uuid4().hex * 2, now),
                        )
                        db.execute(
                            "INSERT INTO uec.source_records "
                            "(source_record_id,source_id,source_record_key,artifact_id,raw_fields,parsed_at) "
                            "VALUES (%s,%s,%s,%s,'{}'::jsonb,%s)",
                            (record_id, source_id, key, artifact_id, now),
                        )
                    db.execute(
                        "INSERT INTO uec.facilities (facility_id,country_code) VALUES (%s,'US'),(%s,'US')",
                        (facility_link_id, facility_observation_id),
                    )
                    db.execute(
                        "INSERT INTO uec.facility_source_links "
                        "(facility_id,source_record_id,match_method,review_status) VALUES (%s,%s,'fixture','reviewed')",
                        (facility_link_id, record_ids["link"]),
                    )
                    db.execute(
                        "INSERT INTO uec.observations "
                        "(facility_id,source_record_id,observed_at,observation,classification,ruleset_id,rule_id,"
                        "classification_category,classification_review_status,first_observed_at) "
                        "VALUES (%s,%s,%s,'{}','{}','fixture','fixture','other','approved',%s)",
                        (facility_observation_id, record_ids["observation"], now, now),
                    )

                    cases = (
                        ("link", "active"),
                        ("duplicate_key", "active"),
                        ("observation", "closed"),
                        ("source_key", "review"),
                        ("expired", "expired"),
                        ("lifted", "active"),
                    )
                    for key, status in cases:
                        db.execute(
                            "INSERT INTO uec.suppression_cases "
                            "(case_id,status,reason_category,policy_version,actor,decision,created_at) "
                            "VALUES (%s,%s,'privacy','synthetic-routes-v1','fixture','suppress',%s)",
                            (case_ids[key], status, now),
                        )
                    db.execute(
                        "INSERT INTO uec.suppression_references (case_id,facility_id,scope) "
                        "VALUES (%s,%s,'whole_record'),(%s,%s,'whole_record')",
                        (case_ids["link"], facility_link_id, case_ids["observation"], facility_observation_id),
                    )
                    db.execute(
                        "INSERT INTO uec.suppression_references (case_id,source_id,source_record_key,scope) "
                        "VALUES (%s,%s,%s,'whole_record'),(%s,%s,%s,'whole_record'),"
                        "(%s,%s,%s,'whole_record'),(%s,%s,%s,'whole_record')",
                        (
                            case_ids["duplicate_key"], source_id, "link",
                            case_ids["source_key"], source_id, "source_key",
                            case_ids["expired"], source_id, "expired",
                            case_ids["lifted"], source_id, "lifted",
                        ),
                    )
                    db.execute(
                        "INSERT INTO uec.suppression_case_events "
                        "(case_id,event_type,reason_category,policy_version,actor,decision,occurred_at) "
                        "VALUES (%s,'lifted','privacy','synthetic-routes-v1','fixture','lift',%s)",
                        (case_ids["lifted"], now + timedelta(seconds=1)),
                    )
                    db.execute(
                        "INSERT INTO uec.record_access_events "
                        "(source_record_id,action,reason_category,policy_version,maintainer,occurred_at) "
                        "VALUES (%s,'public_access_revoked','privacy','synthetic-routes-v1','fixture',%s),"
                        "(%s,'public_access_revoked','privacy','synthetic-routes-v1','fixture',%s),"
                        "(%s,'public_access_restored','other','synthetic-routes-v1','fixture',%s)",
                        (
                            record_ids["revoked"], now,
                            record_ids["restored"], now,
                            record_ids["restored"], now + timedelta(seconds=1),
                        ),
                    )

                    for key in ("link", "observation", "source_key", "expired", "revoked"):
                        count = db.execute(
                            "SELECT count(*) FROM uec.public_access_restricted WHERE source_record_id=%s",
                            (record_ids[key],),
                        ).fetchone()[0]
                        self.assertEqual(count, 1, key)
                    for key in ("lifted", "restored"):
                        count = db.execute(
                            "SELECT count(*) FROM uec.public_access_restricted WHERE source_record_id=%s",
                            (record_ids[key],),
                        ).fetchone()[0]
                        self.assertEqual(count, 0, key)
                    raise RollbackFixture()
        except RollbackFixture:
            pass

    def test_fixture_is_available_before_suppression(self):
        status, body = self.get_json("/api/v2/locations?limit=100")
        self.assertEqual(status, 200)
        self.assertEqual([row["facility_id"] for row in body["data"]], [str(self.facility_id)])
        status, detail = self.get_json(f"/api/v2/locations/{self.facility_id}")
        self.assertEqual(status, 200)
        self.assertEqual(detail["data"]["facility_id"], str(self.facility_id))
        _, csv_body = self.get_csv()
        self.assertIn("Synthetic eligible target", csv_body)
        with psycopg.connect(self.env.database_url) as db:
            self.assertEqual(
                db.execute("SELECT count(*) FROM uec.map_facilities_public WHERE source_record_id=%s", (self.source_record_id,)).fetchone()[0],
                1,
            )

    def suppress(self):
        now = datetime.now(timezone.utc)
        with psycopg.connect(self.env.database_url) as db:
            with db.transaction():
                if db.execute("SELECT 1 FROM uec.suppression_cases WHERE case_id=%s", (self.case_id,)).fetchone():
                    return
                db.execute(
                    "INSERT INTO uec.suppression_cases "
                    "(case_id,status,reason_category,policy_version,actor,decision,created_at) "
                    "VALUES (%s,'active','privacy','ethics-v1','synthetic-operator','suppress',%s)",
                    (self.case_id, now),
                )
                db.execute(
                    "INSERT INTO uec.suppression_references "
                    "(case_id,source_id,source_record_key,scope) VALUES (%s,'e2e.suppression','same-source-key','whole_record')",
                    (self.case_id,),
                )

    def test_suppression_covers_api_map_facets_export_and_historical_view(self):
        self.suppress()
        status, body = self.get_json("/api/v2/locations?limit=100")
        self.assertEqual(status, 200)
        self.assertEqual(body["data"], [])
        self.assertEqual(body["meta"]["total_count"], 0)
        # Once the new suppression identity is warm, the zero-count shortcut
        # must still return the same empty page and exact metadata.
        self.get_json("/api/v2/discovery/facets")
        _, cached_empty = self.get_json("/api/v2/locations?limit=100")
        self.assertEqual(cached_empty, body)
        _, country_empty = self.get_json("/api/v2/locations?country_code=DK&category_keys=slaughter")
        self.assertEqual(country_empty["data"], [])
        self.assertEqual(country_empty["meta"]["total_count"], 0)
        with self.assertRaises(urllib.error.HTTPError) as detail_error:
            self.get_json(f"/api/v2/locations/{self.facility_id}")
        self.assertEqual(detail_error.exception.code, 404)
        status, facets = self.get_json("/api/v2/discovery/facets?category=slaughter")
        self.assertEqual(status, 200)
        self.assertEqual(facets["dimensions"]["category"], [])
        self.assertNotIn("mapped_country_code", facets["dimensions"])
        self.assertNotIn("manifest_sha256", facets["meta"])
        self.assertNotIn("suppression_generation", facets["meta"])
        _, cached_facets = self.get_json("/api/v2/discovery/facets")
        self.assertEqual(cached_facets["dimensions"]["country_code"], [])
        self.assertEqual(cached_facets["dimensions"]["mapped_country_code"], [])
        self.assertEqual(cached_facets["meta"]["manifest_sha256"], self.manifest_sha256)
        self.assertGreater(cached_facets["meta"]["suppression_generation"], self.initial_facet_generation)
        _, radius_matches = self.get_json("/api/v2/map/matches?release_id=e2e-suppression-old&latitude=55&longitude=10&radius_km=500")
        self.assertEqual(radius_matches["data"]["facility_ids"], [])
        for scope in ("", "&min_lon=9&min_lat=54&max_lon=13&max_lat=58",
                      "&latitude=55&longitude=10&radius_km=500", "&source_id=e2e.suppression"):
            _, native_matches = self.get_json("/api/v2/map/matches?release_id=e2e-suppression-old&category_keys=slaughter" + scope)
            self.assertEqual(native_matches["data"]["facility_ids"], [])
            self.assertEqual(native_matches["meta"]["total_count"], 0)
            _, native_page = self.get_json("/api/v2/locations?category_keys=slaughter" + scope)
            self.assertEqual(native_page["data"], [])
            self.assertEqual(native_page["meta"]["total_count"], 0)
        _, csv_body = self.get_csv()
        self.assertNotIn("Synthetic eligible target", csv_body)
        self.assertNotIn(self.private_marker, csv_body)
        with psycopg.connect(self.env.database_url) as db:
            for view in ("map_facilities_public", "map_facilities_display", "map_facilities_display_history"):
                self.assertEqual(
                    db.execute(f"SELECT count(*) FROM uec.{view} WHERE source_record_id=%s", (self.source_record_id,)).fetchone()[0],
                    0,
                )
            self.assertEqual(
                db.execute("SELECT count(*) FROM uec.public_access_restricted WHERE source_record_id=%s", (self.source_record_id,)).fetchone()[0],
                1,
            )

    def test_reimport_new_geocode_and_release_reconstruction_stay_suppressed(self):
        self.suppress()
        artifact_id, record_id, observation_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        now = datetime.now(timezone.utc) + timedelta(seconds=1)
        with psycopg.connect(self.env.database_url) as db:
            with db.transaction():
                db.execute(
                    "INSERT INTO uec.raw_artifacts (artifact_id,storage_key,sha256,byte_size,retrieved_at) VALUES (%s,'e2e/suppression/new',%s,1,%s)",
                    (artifact_id, uuid.uuid4().hex * 2, now),
                )
                db.execute(
                    "INSERT INTO uec.source_records (source_record_id,source_id,source_record_key,artifact_id,raw_fields,parsed_at) VALUES (%s,'e2e.suppression','same-source-key',%s,%s::jsonb,%s)",
                    (record_id, artifact_id, json.dumps({"private": self.private_marker}), now),
                )
                db.execute(
                    "INSERT INTO uec.observations (observation_id,facility_id,source_record_id,observed_at,observation,classification,ruleset_id,rule_id,classification_category,classification_review_status,default_visible,coordinate_review_status,first_observed_at) VALUES (%s,%s,%s,%s,'{}','{}','synthetic-v2','fixture','slaughter','approved',true,'approved',%s)",
                    (observation_id, self.facility_id, record_id, now, now),
                )
                db.execute(
                    "INSERT INTO uec.geocode_results (source_record_id,provider_id,query,match_method,status,attempt_number,result,queried_at) VALUES (%s,'synthetic',%s,'fixture','accepted',2,ST_SetSRID(ST_MakePoint(13,57),4326)::geography,%s)",
                    (record_id, self.private_marker, now),
                )
                db.execute(
                    "INSERT INTO uec.releases (release_id,status,ruleset_version,profile,summary) VALUES ('e2e-suppression-rebuilt','candidate','synthetic-v2','official','{}')"
                )
                db.execute(
                    "INSERT INTO uec.release_members (release_id,facility_id,observation_id,default_visible) VALUES ('e2e-suppression-rebuilt',%s,%s,true)",
                    (self.facility_id, observation_id),
                )
                db.execute(
                    "INSERT INTO uec.publication_review_events (source_record_id,release_id,factual_review_status,privacy_screening_status,maintainer_approval,publication_eligible,reviewer_role) VALUES (%s,'e2e-suppression-rebuilt','reviewed','passed','approved',true,'maintainer')",
                    (record_id,),
                )
                self.assertEqual(
                    db.execute("SELECT count(*) FROM uec.public_access_restricted WHERE source_record_id=%s", (record_id,)).fetchone()[0],
                    1,
                )
                self.assertEqual(
                    db.execute("SELECT count(*) FROM uec.map_facilities_display_history WHERE source_record_id=%s", (record_id,)).fetchone()[0],
                    0,
                )
                self.assertEqual(
                    db.execute("SELECT count(*) FROM uec.geocode_results WHERE source_record_id=%s", (record_id,)).fetchone()[0],
                    1,
                )
        report = VALIDATE.validate(self.env.database_url, "e2e-suppression-rebuilt", 1, False)
        self.assertEqual(report["status"], "blocked")
        self.assertEqual(report["metrics"]["active_suppression"], 1)
        with psycopg.connect(self.env.database_url) as db:
            db.execute("UPDATE uec.releases SET status='validated' WHERE release_id='e2e-suppression-rebuilt'")
        with self.assertRaisesRegex(ValueError, "active_suppression=1"):
            PROMOTE.promote(self.env.database_url, "e2e-suppression-rebuilt", [])
        status, body = self.get_json("/api/v2/locations?limit=100")
        self.assertEqual(status, 200)
        self.assertEqual(body["data"], [])

    def test_queued_geocoding_is_not_renewed_after_suppression(self):
        self.suppress()
        job_id = uuid.uuid4()
        with psycopg.connect(self.env.database_url) as db:
            with db.transaction():
                db.execute(
                    "INSERT INTO uec.geocode_jobs (job_id,source_record_id,provider_id,query) VALUES (%s,%s,'synthetic',%s)",
                    (job_id, self.source_record_id, self.private_marker),
                )
                db.execute(
                    "INSERT INTO uec.geocode_job_events (job_id,event_type,attempt_number) VALUES (%s,'queued',1)",
                    (job_id,),
                )
        class Adapter:
            calls = 0

            def geocode(self, query):
                self.calls += 1
                raise AssertionError("suppressed geocode must not be queried")

        adapter = Adapter()
        with patch.object(WORKER, "get_adapter", return_value=adapter):
            self.assertEqual(WORKER.run(self.env.database_url, "synthetic", 1, 0, 1), 0)
        self.assertEqual(adapter.calls, 0)


if __name__ == "__main__":
    unittest.main()
