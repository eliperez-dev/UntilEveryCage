# Refresh source data and publish a new dataset

This is the operator procedure for a later data update. It complements the
[user/operator manual](user-operator-manual.md) and
[production runbook](production-operations.md); source artifact/history details
remain in [source operations](../architecture/source-operations.md).
The [ethics policy](../ETHICS.md) and current restrictions apply throughout.

The normal sequence is:

```text
Acquire sources → private import → location enrichment → compare/review
→ freeze candidate → approve/validate → prepare serving package
→ rehearse → authorized production cutover → verify
```

The public application is a reader. Acquisition, raw files, geocoding and private
research stay outside Render's public serving environment. Refreshing a source
or deploying code does not itself publish a new dataset. Community moderation
also does not update curated facility records or map coordinates.

## What is automated, and what still needs an engineer

Existing tools support source-specific acquisition/import, local location
enrichment, bounded geocoding, cohort review, validation, transactional promotion
and selected-column serving-package export/restore. There is no complete
unattended “redownload everything and replace production” command or public
admin button for this process.

In particular, `bridge-v0-candidates.py` still binds its release-baseline mode
to the October 18 baseline identity, retained release inventory and specific
October build databases/source scopes. `prepare-prospective-release-snapshot.py`
also has historical database/exclusion guards. A future all-source release
requires an engineer to prepare and test the new exact candidate selection and
its assembly path. Do not rename a database, change a digest or remove a guard
just to make an old release command accept new inputs. The commands below begin
the generic review/promotion phase only **after** the new candidate exists.

## 1. Prepare the refresh

1. Choose a new immutable release ID, for example `release-YYYY-MM-DD`, and record
   which source snapshots it should contain. Use the current release manifest's
   source coverage as the starting cohort; the entire source registry includes
   research leads, evidence sources and unpublished adapters as well.
2. Read the selected entries in [source status](../source-status.json),
   [source registry](../../pipeline/source_registry.json),
   [source operations settings](../../pipeline/source_operations.json) and the
   source's country/adapter instructions. Recheck access, source schema, terms,
   attribution and any required browser export or source-specific scope. A
   registered source is not automatically enabled or approved for publication.
3. Record the current release/profile, manifest digest, restriction generation,
   application revision and independently retained restriction ledger. Verify a
   current backup and recovery route. Keep actual credentials/private payloads
   in restricted operations storage, not in the documentation or Git.
4. Prepare an assigned disposable local database and private evidence directory
   with sufficient space. Follow [development](../development.md#approved-v0-development-baseline):

   ```powershell
   python scripts/dev.py --json doctor
   python scripts/dev.py baseline
   python scripts/real_preview.py --help
   ```

   Supply `UEC_DATABASE_URL` through the private environment and verify the
   connected database/user before writes. Use a verified writable v0 copy for
   acceptance, never the frozen reference. A new release candidate is separate
   work; do not rewrite v0 or use the live database as a test environment.

## 2. Download and import one source at a time

For a source enabled in the normal private-preview policy, the shared path is:

```powershell
$env:UEC_REAL_PREVIEW_RUNS_ROOT = 'D:\UntilEveryCage-Operations\source-refresh\runs'
python scripts/real_preview.py refresh --source <source-id>
```

The directory is a private example; provision its access/storage first. The
source ID is explicit, such as `us.fsis`, rather than a country name. Refresh
acquires the permitted source, processes/classifies it and imports its exact
handoff into the configured loopback preview database. It does not promote a
release or call an external address geocoder. Source-specific administrative
reference downloads can be part of processing. Existing source policy and terms
requirements still govern what the command can acquire.

For an interrupted completed acquisition, inspect its evidence before using
`--existing-run <runner-run-id>` to finish that exact run. That resumes retained
input; it is not a fresh download. Use the documented strict live acceptance
path for a supported source when live end-to-end evidence is required:

```powershell
python scripts/real_preview.py strict-live-private-e2e --source <source-id>
```

The lower-level runner also accepts repeated explicit sources:

```powershell
python -m pipeline.refresh_private --help
```

Its `--mode live-acquisition`, `--authorize-live-source` and `--terms-review
SOURCE=PATH` options make acquisition authorization explicit. Its default mode
is **fixture**, not live. `--all-eligible` means implemented/partial registry
entries, not the currently published source cohort; do not use it as a shortcut
for “refresh the website.” Candidate imports require their separate guarded
disposable-database path, and different source kinds use different importers.

For each source, retain retrieval time, upstream observation/publication date,
artifact hash, adapter revision/configuration, parsing/QA/quarantine counts and
private handoff identity. An unchanged upstream file is a successful observation,
not proof that the upstream data itself became more current. Assisted/browser
exports and selected report years/scopes need their source's explicit procedure.

If a source fails, do not overwrite the last good artifact, silently substitute
an old file or publish a partial run as a complete refresh. Either resolve the
failure or explicitly approve carrying forward its last eligible snapshot with
its actual old dates and a clear release limitation.

## 3. Update locations separately

Imported source coordinates remain evidence from that snapshot. Address-only
records need a separate location process. Reviewed local administrative
references can be imported with `import-location-references`; see the
[location enrichment contract](../async-location-enrichment-contract.md) for
required file/source/URL/date arguments. Then:

```powershell
python scripts/real_preview.py enrich-locations --source <source-id> --limit 1000
python scripts/real_preview.py geospatial-status --source <source-id>
```

`enrich-locations` currently resolves from local references only; it does not
send requests to a commercial geocoder. `--limit` is a bound, not a promise to
process the whole source. Inspect aggregate resolved/unresolved/conflict/provider-
blocked counts and the pending state before scheduling another bounded batch.

External geocoding uses the separate [private worker](../geocoding-worker.md),
an approved source/provider profile, explicit queue activation, credentials and
rate/cost budgets. An old provider pilot is not permission to geocode every new
snapshot. Preserve accepted historical evidence, and reuse it only where the
supported matching/provenance rules bind it to unchanged eligible input. Changed
addresses, conflicting results and new source versions need appropriate review.
Never turn a city/municipality reference into an exact facility point.

For Brazil and other reviewed administrative geometry, prepare the component for
the **new release's** exact eligible members, locality bindings and restriction
state. Do not copy the October descriptor or its member counts into a future
release. Follow the [municipality component contract](../architecture/release-manifest-verification.md)
and the Brazil builder's help; an existing-release display supplement is a
different operation from assembling a new dataset.

## 4. Compare and freeze the candidate

Before approval, inspect aggregate changes per source and sample the private
evidence where necessary:

- Added/changed/not-observed records, duplicate/identifier changes and schema drift.
- Names/classifications, mapped/unmapped totals and precision transitions.
- New or changed locations, implausible geographic jumps and ambiguous matches.
- Current suppression/privacy exclusions, source rights and attribution.
- Graph/report coverage, municipality groups and preserved historical links.

A row disappearing from a source means **not observed**, not automatically
closed. Do not silently join records by similar names or discard missing-coordinate
records. Verify stable facility/source identities where supported so old record
links and Community anchors continue to resolve correctly.

The engineer assembles the new candidate in the private review database from
the explicitly selected source snapshots and reviewed location evidence. Freeze
the exact member/observation/artifact/taxonomy bindings, preserve the prior
published release, and measure candidate membership separately from public-
eligible, mapped and coarse-reference counts. Stop here if the existing assembly
tool cannot represent the intended new cohort safely; generic promotion cannot
repair a wrongly assembled candidate.

## 5. Review, validate and promote in the private release database

These templates assume `UEC_DATABASE_URL` already names the verified private
review database. Replace placeholders with its measured values. They are not
instructions to connect to production.

```powershell
python pipeline/scripts/stages/record-release-cohort-review.py `
  --prepare <new-release-id> --expected-database <review-database> `
  --output data/reports/<new-release-id>-review.json
```

Preparation writes an unapproved template. The maintainer records actual scoped
privacy, rights, classification/geometry, factual-review and publication decisions
with method/evidence references. Do not fill every field with “approved” merely
because the source was used previously. Changed membership or evidence invalidates
the old review. Dry-run, then explicitly apply the authored review:

```powershell
python pipeline/scripts/stages/record-release-cohort-review.py `
  --review data/reports/<new-release-id>-review.json `
  --expected-database <review-database>
python pipeline/scripts/stages/record-release-cohort-review.py `
  --review data/reports/<new-release-id>-review.json `
  --expected-database <review-database> --apply
python pipeline/scripts/stages/validate-release.py <new-release-id> `
  --expected-records <measured-release-member-count> `
  --output data/reports/<new-release-id>-validation.json
```

Only after the passing report is reviewed, rerun validation with
`--mark-validated`. That changes local candidate state, not public traffic.
For an MVT-backed release, build its private map artifacts and pass their
manifest at promotion; do not advertise tile files that were never staged:

```powershell
python pipeline/scripts/maintenance/build_public_map_artifacts.py <new-release-id> `
  --output-root <private-map-artifact-root>
```

Promote on the private release database with an exact distribution inventory:

```powershell
python pipeline/scripts/stages/promote-release.py <new-release-id> `
  --no-distributed-artifacts `
  --manifest data/reports/<new-release-id>-manifest.json
```

Use `--no-distributed-artifacts` only when there truly are no distributed files;
otherwise supply every file with repeated `--artifact` arguments. Add
`--map-artifact-manifest <path>` for staged MVT and
`--municipality-reference-manifest <path>` for the reviewed locality component
when applicable. Required files must exist and match this release before promotion.

Promotion rechecks eligibility and atomically switches release selection/builds
the discovery read model in that database. Failure rolls back the transaction.
The exported manifest is canonical JSON; stdout is a separate receipt. Recover
and verify a stored manifest if its file export fails after database commit;
do not assume that a missing output file means promotion did not happen.

If source-backed connections are included, materialize/review their input and
build the release graph before packaging using the documented private graph
target variables and `build-public-graph-projection.py --release-id <new-release-id>`.
An empty graph is not acceptance evidence for a release intended to have links.
See [release activation](../architecture/release-activation-defects.md) and
[manifest verification](../architecture/release-manifest-verification.md).

## 6. Prepare and rehearse the production data package

The existing serving-package tool exports an allowlisted derivative, excluding
raw acquisition, geocoder responses and private research payloads. It is not an
incremental updater: restore requires empty package-owned target relations.
Do not run its restore over the populated live database.

Load connection URLs privately into `UEC_SOURCE_URL` (approved private release
database) and `UEC_TARGET_URL` (new isolated serving target). The command templates
are:

```powershell
python pipeline/scripts/maintenance/prepare-release-serving-package.py export `
  --source-database-url-env UEC_SOURCE_URL `
  --release-id <new-release-id> --release-id <retained-public-release-id> `
  --migration-inventory-sha256 <verified-migration-inventory-digest> `
  --schema-artifact pre_data=<sha256> --schema-artifact post_data=<sha256> `
  --output <new-private-package-directory>
python pipeline/scripts/maintenance/prepare-release-serving-package.py restore `
  --target-database-url-env UEC_TARGET_URL `
  --package <private-package-directory> --apply-api-grants
```

Repeat `--release-id` for every historical release being retained. Verify their
manifests/read models and Community record anchors, not just the new default.
The target schema, extensions, permitted schema derivative, pristine singleton
bootstrap, pre/post archive order, role grants and checksum checks are mandatory;
the two commands are not a substitute for the detailed
[selected serving-package procedure](production-operations.md#selected-public-serving-package-and-hosted-restore).

Refresh planner statistics with `ANALYZE` on the isolated target, replay the
**latest** independent restrictions, regenerate/verify the restriction snapshot
and run the private environment gate. Test the production-mode API and actual UI:
release/default/history, list/detail/filter counts, full map membership, coarse
boundaries, CSV, graph/report links, privacy suppression and negative private-
route/grant checks. Run required real-v0 regression acceptance on its disposable
copy in addition to new-release checks. Do not upload real rows or private
packages to public CI. Verify any required external map files are delivered
through their documented runtime storage; the database package is not a generic
copy of the artifact filesystem.

## 7. Apply the authorized Render cutover

Use a rehearsed new serving database, preserving the old target for rollback.
Creating hosted resources or modifying the live service is a separately
authorized operational step. Record the exact application revision, new/retained
release IDs, manifest/package/migration digests and current restriction identity.

1. Verify the candidate target, backup and rollback route. Pause if restrictions
   changed after rehearsal. Replay them and repeat the affected review, artifact
   and validation steps under the immutable-manifest rules; a new candidate can
   be required. Never edit an old manifest or its digest to accept changed inputs.
2. Supply the new serving connection through `UEC_DATABASE_URL`, the authenticated
   TLS configuration/pin for that target where used, and the matching independent
   ledger/snapshot controls. Update the Render trusted manifest secret file and
   `UEC_RELEASE_MANIFEST_SHA256` together. Database selection and its trusted
   startup controls must agree before the service restarts.
3. Preserve `UEC_COMMUNITY_DATABASE_URL`, its database contents, operator tokens,
   email/subscription data and maintenance configuration. The serving package
   does not migrate Community data. If intake shares the old physical database,
   keep that database available; do not delete it after moving serving traffic.
4. Restart/redeploy the tested application with the coordinated configuration.
   A data-only release need not redesign or change frontend code, but the running
   process must pass startup with the new trusted controls. Route traffic only
   after `/health/ready` passes.
5. Check default and historical release/manifest identities, aggregate counts,
   search, map/pins, a locality boundary, record/source links, exports and
   Community anchors. Check a fresh browser and an existing cached client: old
   release selections can remain intentional, but data must not mix releases.
6. Monitor errors, database pressure and moderation/email/maintenance health.
   Record the result privately; update source metadata only in its owning
   inventory when supported by evidence. Keep acquisition dates distinct from
   upstream data dates. Announce the new dataset only after verification.

An in-place incremental production import is not supplied by the generic tools
above. If retaining one physical database is necessary, an engineer must design
and rehearse a bounded migration that preserves Community, history, permissions
and restrictions; do not improvise it with table replacement or manual SQL.

## Recovery and scope of this document

If acquisition/review/validation fails, leave production on the previous eligible
release. If cutover fails, restore the prior serving connection and compatible
trusted controls, replay **current** restrictions and pass readiness before
resuming traffic. Old manifests can fail reactivation after restriction changes;
follow [rollback](production-operations.md#rollback), not a blind A→B→A command.
Do not restore an old snapshot over newer Community submissions or erase the
latest suppression ledger to obtain a green startup check.

This runbook was checked against the existing CLI help, parser/code contracts
and operational references. No source was acquired, candidate created, review
applied, database changed or release promoted while writing it. A later source
schema/provider change can require adapter work; this is an operator procedure,
not a claim that a future refresh will run without intervention.
