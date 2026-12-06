# Release manifest verification

Promotion stores an immutable machine-readable `uec-release-manifest-v2` with the release/profile IDs, ruleset and projection schema versions, generated/retrieved timestamps, current suppression generation, source coverage, eligible row counts, independent review/publication state, limitations, supersession, and an inventory of declared distributed files. Supply each file with a repeated `--artifact <path>` option; promotion hashes the file bytes and records its basename, size, and SHA-256. If there really are no distributed files, the operator must explicitly pass `--no-distributed-artifacts`. Map releases additionally stage private XYZ MVT tiles with `pipeline/scripts/maintenance/build_public_map_artifacts.py` and pass the resulting `map-artifact.json` using `--map-artifact-manifest`. Promotion checks release/profile identity, the unchanged suppression generation, and each tile hash before placing the versioned object under `manifest.map_artifact`. `--manifest <path>` exports the canonical JSON whose SHA-256 is stored in `uec.release_manifests`; the CLI result printed to stdout is a separate operation receipt. Obtain the manifest from a trusted project channel, verify its SHA-256 against the stored digest, then hash each listed artifact locally.

The workflow does not discover distributed files or prove that the operator supplied a complete inventory. An empty declared inventory is not evidence that no files were distributed. `source_coverage` is aggregate coverage metadata; record-level provenance remains in the public projection rows. A release must have an exact `cleared` entry in `uec.source_rights_decisions` for every source artifact contributing visible output. Coverage can still report `attribution_required` when source metadata carries an attribution obligation; attribution is not the rights decision. The bulk packager refuses missing, unknown, restricted, out-of-scope, or ambiguous decisions. Hashing at promotion does not freeze later distribution bytes. The database promotion and writing `--manifest` to disk are separate operations; if the file write fails, the database manifest remains stored and an operator must recover and verify it before distribution. These limits require operational review before making a full release-integrity claim.

Migration 062 adds a bounded, whole-cohort review path for an isolated frozen candidate. Prepare a local template from the exact candidate and measured membership; it includes the member count/digest and one scope per contributing source artifact, not a hand-authored source-record list:

```powershell
python pipeline/scripts/stages/record-release-cohort-review.py `
  --prepare <candidate-release-id> --expected-database <uec_v0_review_database> `
  --output data/reports/release-cohort-review.json
```

The output must stay in ignored local storage. Preparation is serializable and read-only for the database. It leaves factual review `unreviewed`, privacy `pending`, publication ineligible, rights `unknown`, and classification/geometry interpretation unreviewed; method/evidence references and reviewer attribution are empty. A maintainer must author every decision and provide explicit method and evidence references before the document passes validation. The file allowlist rejects extra fields so source rows, addresses, coordinates, credentials, and free-form payloads cannot be embedded.

Run a row-free dry-run first. The command compares the document's release/profile/ruleset, freeze and inventory hashes, exact member count/digest, artifact digests, taxonomy/crosswalk versions, suppression state, and complete source/artifact coverage. The member digest is deterministic over ordered release/facility/observation/source-record/artifact bindings and the complete current taxonomy assignment payload. Apply is explicit and atomic:

```powershell
python pipeline/scripts/stages/record-release-cohort-review.py `
  --review data/reports/release-cohort-review.json `
  --expected-database <uec_v0_review_database>

python pipeline/scripts/stages/record-release-cohort-review.py `
  --review data/reports/release-cohort-review.json `
  --expected-database <uec_v0_review_database> --apply
```

Apply appends `uec.release_cohort_review_documents` and source/artifact scope rows, release-scoped publication events, and matching append-only rights decisions. It may update only candidate `release_members.default_visible` and the release control summary. It refuses active suppression, stale/conflicting timestamps, incomplete coverage, mismatched hashes, a non-candidate/test-only release, and changed membership. Exact replay of the same document is idempotent; a changed document cannot silently replace it. Excluded taxonomy display categories remain non-visible and are identified by a policy reason/reference. The geometry worker should join `uec.release_cohort_review_current` through the member's observation/source/artifact binding and the latest matching versioned taxonomy assignment, using `pipeline.common.release_cohort_review.APPROVED_GEOMETRY_MEMBERS_CTE` for set-based selection.

The recorded statuses are attributable operator decisions, not proof that a factual review, privacy check, legal determination, or geometry assessment actually occurred. Each is kept separate and requires its own explicit method/evidence reference. Factually unreviewed status is preserved; it does not imply privacy eligibility or project approval. Existing smaller release workflows can still use migration 022's release-scoped publication events. Validation reports `publication_not_approved` until the current event for each record is scoped to that release and passes its gates; validation and promotion never create approval events.

Checksums detect alteration relative to a trusted reference; they do not prove factual accuracy, privacy eligibility, or government-source correctness. Withdrawn or sanitized artifacts must remain marked and must not be silently replaced. Signing is not claimed until key custody, distribution, rotation, revocation, and compromised-release handling are separately reviewed and tested.

Municipality reference artifacts are a separate optional component, supplied
with `--municipality-reference-manifest`. The promotion gate verifies the private
artifact bytes, release/profile, current suppression generation, complete member
and municipality counts, member-binding structure and boundary containment.
After rebuilding discovery in the same transaction, it verifies every member's
exact source-record/public-locality binding against the target release and
rejects members with an eligible mapped location.
It requires an attributable privacy, rights and geometry decision with method
and evidence references; preparation leaves these pending and publication
ineligible. The descriptor becomes `manifest.municipality_reference_artifact`
and participates in immutable-manifest comparison. The private raw artifact is
not a bulk public download. Its API rechecks current public eligibility and
locality, removes members with mapped locations, and returns only public member
IDs/category keys with administrative geometry. Never rewrite an already frozen
historical manifest. A loopback private candidate does not grant publication approval.
The Brazil builder accepts `--target-release-id` for that intended release;
`prepared_source_release_id` and the preparation manifest digest retain the
approved source cohort's identity separately.

For an explicitly approved display supplement to an existing promoted release,
migration 130 provides a separate append-only municipality artifact/event ledger.
`python -m pipeline.sources.brazil.release_component` defaults to a serializable,
read-only preflight against an explicitly named database. It verifies the exact
base-manifest digest, current restriction generation, artifact bytes, complete
member bindings and independent privacy/rights/geometry review. `--apply` requires
an attributable activation decision and appends the bytes, reviewed descriptor
and event atomically; exact replay is idempotent. Withdrawal appends an event and
takes precedence over any file-backed component. Neither operation rewrites the
base manifest, release membership, facility coordinates, graph, or restriction
generation. Advancing that generation for a display-only change would invalidate
unchanged graph projections. The no-store reference endpoint loads the latest
decision on each request and the frontend fetches it on map hydration/filter
changes; existing open clients need to reload after an operational supplement
change. Current source/review/privacy restrictions still apply on every read.
Selected serving packages retain the selected releases' supplement bytes and
decision history, while the API role receives only SELECT on the bounded view.
The deployment and withdrawal procedure is in the production operations runbook.
