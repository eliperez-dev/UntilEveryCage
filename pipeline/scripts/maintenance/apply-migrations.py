#!/usr/bin/env python3
"""Apply ordered V2 migrations with an auditable checksum ledger."""

import argparse
import hashlib
import os
import time
from pathlib import Path

import psycopg


def migration_files(directory: Path) -> list[Path]:
    files = sorted(directory.glob("*.sql"))
    if not files:
        raise ValueError(f"no SQL migrations found in {directory}")
    return files


def checksum_matches(recorded: str, content: bytes) -> bool:
    """Accept only raw or LF/CRLF-equivalent migration bytes for applied SQL."""
    lf_content = content.replace(b"\r\n", b"\n")
    crlf_content = lf_content.replace(b"\n", b"\r\n")
    accepted = {
        hashlib.sha256(content).hexdigest(),
        hashlib.sha256(lf_content).hexdigest(),
        hashlib.sha256(crlf_content).hexdigest(),
    }
    # Some Windows-authored files have a differently terminated first line.
    # Reconstruct those exact byte forms; do not accept any SQL/content edit or
    # replace the originally recorded digest in the ledger.
    header, separator, body = lf_content.partition(b"\n")
    if separator:
        accepted.add(hashlib.sha256(header + b"\n" + body.replace(b"\n", b"\r\n")).hexdigest())
        accepted.add(hashlib.sha256(header + b"\r\n" + body).hexdigest())
    return recorded.strip() in accepted


def apply(database_url: str, directory: Path, only: list[str] | None = None) -> list[str]:
    files = migration_files(directory)
    selected = set(only) if only is not None else None
    if selected is not None and (not selected or not selected.issubset({path.stem for path in files})):
        raise ValueError("selected migrations must use existing full filename stems")
    applied: list[str] = []
    connection = None
    for attempt in range(10):
        try:
            connection = psycopg.connect(database_url)
            break
        except psycopg.OperationalError:
            if attempt == 9:
                raise
            time.sleep(1)
    assert connection is not None
    # Keep setup and each migration in separate transactions.  A later
    # migration failure must leave already-applied versions recorded so a
    # retry can resume, while the failing migration and its ledger row roll
    # back together.
    with connection:
        with connection.transaction():
            connection.execute("CREATE SCHEMA IF NOT EXISTS uec")
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS uec.schema_migrations (
                    version TEXT PRIMARY KEY,
                    sha256 CHAR(64) NOT NULL,
                    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            )
        # A dedicated runtime database may intentionally omit unrelated pipeline
        # migrations. Selection never bypasses checks on its recorded history.
        with connection.transaction():
            ledger = dict(connection.execute("SELECT version, sha256 FROM uec.schema_migrations").fetchall())
            known = {path.stem: path for path in files}
            for version, recorded in ledger.items():
                if version not in known or not checksum_matches(recorded, known[version].read_bytes()):
                    raise ValueError(f"migration checksum changed after application: {version}")
        for path in files:
            version = path.stem
            if selected is not None and version not in selected:
                continue
            content = path.read_bytes()
            # Preserve the exact on-disk digest for new ledger rows. For rows
            # already recorded, also accept only the equivalent LF/CRLF byte
            # representations that Windows checkout conversion can produce.
            digest = hashlib.sha256(content).hexdigest()
            with connection.transaction():
                row = connection.execute(
                    "SELECT sha256 FROM uec.schema_migrations WHERE version = %s",
                    (version,),
                ).fetchone()
                if row:
                    if not checksum_matches(row[0], content):
                        raise ValueError(f"migration checksum changed after application: {version}")
                    continue
                sql = path.read_text(encoding="utf-8")
                connection.execute(sql)
                connection.execute(
                    "INSERT INTO uec.schema_migrations (version, sha256) VALUES (%s, %s)",
                    (version, digest),
                )
                applied.append(version)
    return applied


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.environ.get("UEC_DATABASE_URL", "postgresql://uec:uec-local-development-only@localhost:5433/uec?sslmode=disable"))
    parser.add_argument("--directory", type=Path, default=Path(__file__).parents[2] / "migrations")
    parser.add_argument("--only", nargs="+", help="Apply only these full migration stems after validating every recorded checksum")
    args = parser.parse_args()
    for version in apply(args.database_url, args.directory, args.only):
        print(f"applied {version}")
