import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).parents[1] / "scripts" / "maintenance" / "apply-migrations.py"
SPEC = importlib.util.spec_from_file_location("apply_migrations", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class Cursor:
    def __init__(self, row=None):
        self.row = row

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.row or []


class Transaction:
    def __init__(self, connection):
        self.connection = connection

    def __enter__(self):
        self.connection.transaction_depth += 1
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        self.connection.transaction_events.append((self.connection.transaction_depth, exc_type is not None))
        self.connection.transaction_depth -= 1
        return False


class Connection:
    def __init__(self):
        self.ledger = {}
        self.transaction_depth = 0
        self.transaction_events = []
        self.executed = []

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        return False

    def transaction(self):
        return Transaction(self)

    def execute(self, query, params=None):
        self.executed.append((query, params, self.transaction_depth))
        compact = " ".join(query.split())
        if compact == "SELECT version, sha256 FROM uec.schema_migrations":
            return Cursor([(name, value[0]) for name, value in self.ledger.items()])
        if compact.startswith("SELECT sha256 FROM uec.schema_migrations"):
            return Cursor(self.ledger.get(params[0]))
        if compact.startswith("INSERT INTO uec.schema_migrations"):
            self.ledger[params[0]] = (params[1],)
            return Cursor()
        if "FAIL_MIGRATION" in query:
            raise RuntimeError("synthetic migration failure")
        return Cursor()


class MigrationRunnerTests(unittest.TestCase):
    def test_existing_020_migrations_use_distinct_full_stem_identities(self):
        migration_dir = Path(__file__).parents[1] / "migrations"

        files = MODULE.migration_files(migration_dir)
        names = [path.name for path in files]
        stems = [path.stem for path in files]

        first = "020_release_manifests.sql"
        second = "020_suppression_aware_v2_history.sql"
        self.assertIn(first, names)
        self.assertIn(second, names)
        self.assertNotEqual(Path(first).stem, Path(second).stem)
        self.assertLess(stems.index(Path(first).stem), stems.index(Path(second).stem))

    def test_failed_migration_is_not_recorded_and_retry_resumes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "001_first.sql").write_text("SELECT 1;\n", encoding="utf-8")
            failing = root / "002_second.sql"
            failing.write_text("-- FAIL_MIGRATION\nSELECT 2;\n", encoding="utf-8")
            connection = Connection()
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                with self.assertRaisesRegex(RuntimeError, "synthetic migration failure"):
                    MODULE.apply("postgresql://test", root)
            self.assertIn("001_first", connection.ledger)
            self.assertNotIn("002_second", connection.ledger)
            self.assertIn((1, True), connection.transaction_events)

            failing.write_text("SELECT 2;\n", encoding="utf-8")
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                self.assertEqual(MODULE.apply("postgresql://test", root), ["002_second"])
            self.assertIn("002_second", connection.ledger)

    def test_changed_applied_migration_checksum_fails_before_sql_execution(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            migration = root / "001_first.sql"
            migration.write_text("SELECT 1;\n", encoding="utf-8")
            connection = Connection()
            connection.ledger["001_first"] = ("0" * 64,)
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                with self.assertRaisesRegex(ValueError, "checksum changed"):
                    MODULE.apply("postgresql://test", root)
            self.assertFalse(any("SELECT 1;" in query for query, _, _ in connection.executed))

    def test_applied_lf_migration_accepts_crlf_checkout_without_reexecution(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            migration = root / "001_first.sql"
            migration.write_bytes(b"SELECT 1;\n")
            connection = Connection()
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                self.assertEqual(MODULE.apply("postgresql://test", root), ["001_first"])
            migration.write_bytes(b"SELECT 1;\r\n")
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                self.assertEqual(MODULE.apply("postgresql://test", root), [])
            self.assertEqual(sum(query.strip() == "SELECT 1;" for query, _, _ in connection.executed), 1)
            self.assertEqual(connection.ledger["001_first"][0], MODULE.hashlib.sha256(b"SELECT 1;\n").hexdigest())

    def test_applied_crlf_migration_accepts_lf_checkout_without_reexecution(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            migration = root / "001_first.sql"
            migration.write_bytes(b"SELECT 1;\r\n")
            connection = Connection()
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                self.assertEqual(MODULE.apply("postgresql://test", root), ["001_first"])
            migration.write_bytes(b"SELECT 1;\n")
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                self.assertEqual(MODULE.apply("postgresql://test", root), [])
            self.assertEqual(sum(query.strip() == "SELECT 1;" for query, _, _ in connection.executed), 1)
            self.assertEqual(connection.ledger["001_first"][0], MODULE.hashlib.sha256(b"SELECT 1;\r\n").hexdigest())

    def test_applied_migration_rejects_sql_edit_even_with_newline_conversion(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            migration = root / "001_first.sql"
            migration.write_bytes(b"SELECT 1;\n")
            connection = Connection()
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                MODULE.apply("postgresql://test", root)
            migration.write_bytes(b"SELECT 2;\r\n")
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                with self.assertRaisesRegex(ValueError, "checksum changed"):
                    MODULE.apply("postgresql://test", root)
            self.assertEqual(sum(query.strip() == "SELECT 1;" for query, _, _ in connection.executed), 1)

    def test_mixed_header_newlines_preserve_ledger_and_skip_reexecution(self):
        for original in [b"-- Header\nSELECT 1;\r\nSELECT 2;\r\n", b"-- Header\r\nSELECT 1;\nSELECT 2;\n"]:
            with self.subTest(original=original), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                migration = root / "001_first.sql"
                migration.write_bytes(original)
                connection = Connection()
                with patch.object(MODULE.psycopg, "connect", return_value=connection):
                    MODULE.apply("postgresql://test", root)
                recorded = connection.ledger["001_first"]
                for checkout in [original.replace(b"\r\n", b"\n"), original.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")]:
                    migration.write_bytes(checkout)
                    with patch.object(MODULE.psycopg, "connect", return_value=connection):
                        self.assertEqual(MODULE.apply("postgresql://test", root), [])
                self.assertEqual(connection.ledger["001_first"], recorded)
                self.assertEqual(sum("SELECT 1;" in query for query, _, _ in connection.executed), 1)
                migration.write_bytes(b"-- Header\nSELECT 99;\nSELECT 2;\n")
                with patch.object(MODULE.psycopg, "connect", return_value=connection):
                    with self.assertRaisesRegex(ValueError, "checksum changed"):
                        MODULE.apply("postgresql://test", root)
                self.assertEqual(connection.ledger["001_first"], recorded)

    def test_deployed_066_mixed_newline_digest_binds_exact_canonical_sql(self):
        migration = Path(__file__).parents[1] / "migrations/066_community_contributions.sql"
        canonical = migration.read_bytes().replace(b"\r\n", b"\n")
        header, _, body = canonical.partition(b"\n")
        original = header + b"\n" + body.replace(b"\n", b"\r\n")
        recorded = "1a515ec784e07364bfa251f6243b23db0337c1c62889eb925bb4c40130d42e96"
        self.assertEqual(MODULE.hashlib.sha256(original).hexdigest(), recorded)
        self.assertTrue(MODULE.checksum_matches(recorded, canonical))
        self.assertTrue(MODULE.checksum_matches(recorded, canonical.replace(b"\n", b"\r\n")))
        edited = canonical.replace(b"CREATE TABLE uec.community_submissions", b"CREATE UNLOGGED TABLE uec.community_submissions")
        self.assertFalse(MODULE.checksum_matches(recorded, edited))

    def test_explicit_scope_skips_unrelated_pending_sql_and_validates_all_history(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "001_existing.sql").write_bytes(b"SELECT 1;\n")
            (root / "002_unrelated.sql").write_bytes(b"-- FAIL_MIGRATION\n")
            (root / "003_selected.sql").write_bytes(b"SELECT 3;\n")
            connection = Connection()
            connection.ledger["001_existing"] = (MODULE.hashlib.sha256(b"SELECT 1;\n").hexdigest(),)
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                self.assertEqual(MODULE.apply("postgresql://test", root, ["003_selected"]), ["003_selected"])
            self.assertNotIn("002_unrelated", connection.ledger)
            self.assertFalse(any("FAIL_MIGRATION" in query for query, _, _ in connection.executed))
            connection.ledger["001_existing"] = ("0" * 64,)
            connection.executed.clear()
            with patch.object(MODULE.psycopg, "connect", return_value=connection):
                with self.assertRaisesRegex(ValueError, "checksum changed"):
                    MODULE.apply("postgresql://test", root, ["003_selected"])
            self.assertFalse(any("SELECT 3;" in query for query, _, _ in connection.executed))

    def test_invalid_selected_stem_fails_before_connect(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            (root/"001_first.sql").write_bytes(b"SELECT 1;\n")
            with patch.object(MODULE.psycopg,"connect") as connect:
                with self.assertRaises(ValueError):MODULE.apply("postgresql://test",root,["001"])
                connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
