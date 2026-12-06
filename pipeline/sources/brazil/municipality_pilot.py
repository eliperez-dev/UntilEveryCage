"""Prepare a bounded, local-only municipality-reference pilot from retained evidence.

No acquisition, database writes, release changes or facility-coordinate assignment.
The published projection and verified v0 copy remain separate inputs.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
import sqlite3
import unicodedata
from collections import defaultdict
from pathlib import Path
from uuid import UUID

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[3]
ATTRIBUTION = "IBGE — municipal boundary and city reference; MAPA/DIPOA — SIF registrations"
TRANSFORM = Transformer.from_crs(4674, 4326, always_xy=True, allow_ballpark=False)


def normalized(value: object) -> str:
    ascii_value = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]+", " ", ascii_value.upper()).strip()


def native_sif(row: dict) -> str:
    # source_identifier is an internal grouped-record identity, not NR_SIF.
    value = str(row["normalized"]["establishment_id"]).strip()
    if not re.fullmatch(r"\d{1,10}", value):
        raise ValueError("invalid_native_sif_key")
    return value


def index_published(rows: list[dict]) -> dict[str, dict]:
    result = {}
    for row in rows:
        key = native_sif(row)
        if key in result:
            raise ValueError("duplicate_published_sif_key")
        UUID(row["facility_id"])
        result[key] = row
    return result


def reconciliation(published: list[dict], fresh: list[dict]) -> dict:
    old = index_published(published)
    current = {str(row["NR_SIF"]).strip(): row for row in fresh}
    shared = old.keys() & current.keys()
    changed = sum(
        (normalized(old[key]["normalized"].get("municipality")), normalized(old[key]["normalized"].get("state")))
        != (normalized(current[key].get("MUNICIPIO")), normalized(current[key].get("UF")))
        for key in shared
    )
    return {"published_keys": len(old), "fresh_keys": len(current), "shared_keys": len(shared),
            "published_only": len(old.keys() - current.keys()), "fresh_only": len(current.keys() - old.keys()),
            "shared_keys_changed_municipality_or_uf": changed, "closure_inferred": False}


def city_reference(path: Path) -> dict:
    locations = defaultdict(set)
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as connection:
        rows = connection.execute("""SELECT CD_MUN,NM_MUN,SIGLA_UF,LONG_LOCALIDADE,LAT_LOCALIDADE
            FROM BR_localidades_2022 WHERE CT_LOCALIDADE='Cidade'""").fetchall()
    for code, name, uf, longitude, latitude in rows:
        point = TRANSFORM.transform(float(longitude), float(latitude))
        if not all(map(math.isfinite, point)) or not (-74 <= point[0] <= -28 and -34 <= point[1] <= 6):
            raise ValueError("invalid_city_reference")
        locations[(normalized(name), normalized(uf))].add((str(code), name, uf, point))
    return {key: next(iter(values)) for key, values in locations.items() if len(values) == 1}


def boundary(path: Path, code: str) -> dict:
    data = json.loads(path.read_bytes())
    features = data.get("features", [])
    if data.get("type") != "FeatureCollection" or len(features) != 1:
        raise ValueError("unexpected_boundary_collection")
    feature = features[0]
    if str(feature.get("properties", {}).get("codarea")) != code:
        raise ValueError("boundary_municipality_mismatch")
    geometry = feature["geometry"]
    if geometry["type"] not in {"Polygon", "MultiPolygon"} or data.get("crs"):
        raise ValueError("unexpected_boundary_geometry_or_crs")
    # GeoJSON response without a CRS follows geographic WGS84 longitude/latitude.
    def validate(value):
        if not isinstance(value, list) or not value:
            raise ValueError("empty_boundary")
        if isinstance(value[0], (int, float)):
            if len(value) != 2 or not all(map(math.isfinite, value)) or not (-74 <= value[0] <= -28 and -34 <= value[1] <= 6):
                raise ValueError("invalid_boundary_coordinate")
        else:
            for child in value:
                validate(child)
    validate(geometry["coordinates"])
    return geometry


def point_in_ring(point, ring) -> bool:
    inside = False
    x, y = point
    for first, second in zip(ring, ring[1:]):
        ax, ay = first
        bx, by = second
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def contains(point, geometry: dict) -> bool:
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return any(point_in_ring(point, rings[0]) and not any(point_in_ring(point, hole) for hole in rings[1:]) for rings in polygons)


def build(published: list[dict], baseline: list[dict], references: dict, boundaries: dict, identity: dict, codes: list[str]) -> dict:
    old, approved = index_published(published), index_published(baseline)
    if old.keys() != approved.keys():
        raise ValueError("baseline_and_published_sif_membership_differ")
    groups = {}
    for sif, row in approved.items():
        n = row["normalized"]
        key = (normalized(n.get("municipality")), normalized(n.get("state")))
        original = old[sif]["normalized"]
        if key != (normalized(original.get("municipality")), normalized(original.get("state"))):
            raise ValueError("baseline_and_published_locality_differ")
        reference = references.get(key)
        if not reference or reference[0] not in codes:
            continue
        code, name, uf, point = reference
        if code not in groups:
            shape = boundaries[code]
            if not contains(point, shape):
                raise ValueError("city_point_outside_municipality_boundary")
            groups[code] = {"code": code, "name": name, "uf": uf, "point": list(point), "boundary": shape, "members": []}
        category = row.get("classification_category") or "unclassified"
        allowed = {"slaughter", "processing_and_preparation", "animal_keeping_and_production", "research_and_animal_use", "other_regulated_premises", "unclassified"}
        categories = row.get('category_keys') or [category]
        categories = sorted({value if value in allowed else 'unclassified' for value in categories})
        groups[code]["members"].append({"id": row["facility_id"], "sif": sif,
            "name": row.get("canonical_name"), "categoryKeys": categories})
    if set(groups) != set(codes):
        raise ValueError("pilot_municipality_missing")
    for group in groups.values():
        group["members"].sort(key=lambda member: member["id"])
    return {"schemaVersion": "uec-municipality-pilot-v1", "membershipProof": "verified-public-projection", "sourceId": "br.sif.registered",
            "releaseId": identity["release_id"], "manifestSha256": identity["manifest_sha256"],
            "suppressionGeneration": identity["suppression_generation"], "attribution": ATTRIBUTION,
            "municipalities": [groups[code] for code in codes]}


def validate_public_proof(proof: dict, identity: dict, raw: bytes, count: int) -> None:
    if (proof.get('proof') != 'verified-public-projection'
        or proof.get('eligible_records') != count
        or proof.get('transaction_isolation') != 'repeatable_read'
        or proof.get('projection') not in {'uec.public_discovery_api_candidate_read_model', 'uec.public_discovery_api_read_model'}
        or proof.get('projection_sha256') != hashlib.sha256(raw).hexdigest()
        or any(proof.get(key) != identity[key] for key in ('release_id', 'manifest_sha256', 'suppression_generation'))):
        raise ValueError('baseline_public_eligibility_proof_mismatch')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("published", "baseline", "registered", "localities", "boundaries", "identity", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--municipality", action="append", required=True)
    args = parser.parse_args()
    if not args.output.resolve().is_relative_to((ROOT / "data/staging").resolve()):
        raise ValueError("pilot_output_must_remain_in_ignored_staging")
    published, approved = [json.loads(path.read_bytes()) for path in (args.published, args.baseline)]
    with args.registered.open(encoding="utf-8-sig", newline="") as stream:
        fresh = list(csv.DictReader(stream, delimiter=";"))
    shapes = {code: boundary(args.boundaries / ("ibge-boundary-" + code + ".raw"), code) for code in args.municipality}
    identity = json.loads(args.identity.read_bytes())["data"]
    proof = json.loads(args.baseline.with_suffix('.eligibility.json').read_bytes())
    validate_public_proof(proof, identity, args.baseline.read_bytes(), len(approved))
    result = build(published, approved, city_reference(args.localities), shapes, identity, args.municipality)
    raw = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(raw)
    report = {"reconciliation": reconciliation(published, fresh), "municipality_pins": len(result["municipalities"]),
              "represented_records": sum(len(group["members"]) for group in result["municipalities"]),
              "pilot_sha256": hashlib.sha256(raw).hexdigest(), "pilot_bytes": len(raw),
              "facility_coordinates_assigned": 0, "database_writes": False, "publication_changed": False}
    args.output.with_suffix(".report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
