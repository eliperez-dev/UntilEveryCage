# Development

Start with the [README fixture setup](../README.md#start-here) for UI work and
use `npm --prefix frontend test` for the frontend unit suite. For a small
change, run a focused test and `npm --prefix frontend run check`. The fixture
map is for local interaction checks; use the approved v0 workflow below for
data-backed acceptance. See [Architecture](architecture/README.md) to locate
the code that owns the behavior.

## Approved v0 development baseline

**Maintainer decision, 2026-10-06:** `v0 — Early Access` is the approved
real-data baseline. It contains 63,601 curated searchable records from 13
sources, including 48,756 map locations and 54,256 names. It is approved
release data. V2 product launch scope and the next dated dataset are owned by
[the current roadmap](PRODUCT-READINESS.md), not the old v0/v1 sequence.
V0 must remain available as a historical release, subject
to current corrections and privacy restrictions.

The tracked aggregate-only contract is
`pipeline/contracts/development-baseline.json`. It binds the exact internal
release ID and immutable manifest checksum to these counts. The baseline retains its historical internal identity; new public dataset labels
use dates. Schema/product contract versions are separate identifiers.

Run the read-only verification with the local database URL supplied privately
through `UEC_DATABASE_URL`:

```powershell
python scripts/dev.py baseline
```

Verified local setup (2026-10-06), in the existing PostgreSQL container at
`127.0.0.1:55433`:

- Frozen reference: `uec_v0_review_r3`, read-only by default; never a test target.
- Writable development copy: `uec_v0_dev`, restored from the verified archive.
- Private backup: `D:/UntilEveryCage-backups/database/v0-early-access-20261006/`.
  The archive checksum and restore receipt are in `backup-verification.json`.

Point the development API's privately supplied database URL at `uec_v0_dev`
and its official release projection. Do not point the public-data UI at the
larger private research projection: withheld records remain in the private
backup for provenance, but are not part of approved v0 output. Database
credentials are not stored in the tracked baseline contract. A rollback-only
write probe passed on the copy; the reference's verified counts were unchanged.

For later restores, replay the latest restriction ledger using the production
operations runbook; an old snapshot does not override newer restrictions.
After a bulk import or restore, refresh PostgreSQL planner statistics before
timing API requests. Include `uec.observation_taxonomy_assignment_sets`,
`uec.observation_taxonomy_assignments` and
`uec.public_discovery_read_model_rows`; missing statistics can distort query
plans. This is database maintenance, not a change to release membership.

Use a verified disposable v0 copy for normal development, migration trials
and mutating tests. Never run a reset, seed, truncate, schema experiment or
destructive test against the frozen reference database. A clone starts with
the exact approved snapshot; subsequent source refreshes create future-release
work and do not change v0. Preserve the verified snapshot on D: and use the
existing PostgreSQL backup/restore procedure, rather than another Docker stack.
After creating a clone or bulk import, update planner statistics with targeted
`ANALYZE` on the affected tables before timing queries or geocoding workers.
Missing clone statistics can make an indexed queue claim take minutes; this
maintenance changes statistics, not source records or release membership.
The country first-pass CLI refreshes its source/queue statistics after batches
of at least 100 requests, with bounded locks and one refreshing worker at a time.

All new data-backed integration and feature acceptance tests must run against
v0 copies. Keep synthetic unit and adversarial fixtures where needed to test
cases the real dataset does not contain, but do not count fixture-only success
as real-data readiness. If the real baseline is unavailable, report that test
as blocked; do not silently switch datasets. Public CI can continue its
sanitized fixture tests until a secure real-baseline input is configured; a
local verified v0 acceptance run is required in addition. Never upload private
source artifacts, excluded rows, database credentials, or a full research
snapshot to public CI or Git.

The older fixture/legacy workflows below remain diagnostic tools, not the
default data-backed product development environment.

Municipality reference candidates are prepared with
`python -m pipeline.sources.brazil.municipality_references --help` from retained
government geometry and the read-only `public_projection` capture. All artifacts
stay under ignored `data/`; the builder never changes facility geometry or
release membership. `UEC_MUNICIPALITY_REFERENCE_DIR` selects the private server
artifact directory, containing `<release-id>.json`. Normal public reads require
the reviewed descriptor in the immutable release manifest. For a private local
candidate, configure the API's existing loopback `UEC_DEV_PREVIEW` token and the
Vite server's unprefixed `UEC_MUNICIPALITY_REFERENCE_CANDIDATE=true` with that same
server-only token. Vite must bind explicitly to `127.0.0.1`; the token never enters
browser code. `UEC_MUNICIPALITY_PILOT_PATH` and its development asset route were
replaced by the normal API. Run the explicit aggregate-only
`pipeline.tests.e2e.brazil_municipality_reference_acceptance` with
`UEC_API_ORIGIN` and `UEC_MUNICIPALITY_PREVIEW_ORIGIN` pointing to that verified v0
copy and its local proxy.

### Integrated public-data frontend

The ordinary `/v2-preview/#/map` and `#/database` routes use the approved
official release, including in development. Set `VITE_API_ORIGIN` to your
local API origin; do not add private-preview credentials for this workflow.
The map fetches the release-scoped compact `/api/v2/map/feed?format=compact`
point projection and clusters it locally. Rust warms and retains the prepared
projection in memory; the browser reuses a bounded persistent public cache
keyed by profile, release, manifest checksum and current generation. A new
identity requires fresh data. Debug tools include a map-cache clear control.
See [the current read path](performance/v2-public-projection-read-path.md)
for validation, cancellation and cache limits. Search and record pages fetch
their data separately. CSV downloads explicitly contain at most 1,000 rows
and report whether the export is truncated; JSON remains paginated.

After migrations, run the real-data acceptance against an API serving a
verified v0 copy:

```powershell
$env:UEC_API_ORIGIN = 'http://127.0.0.1:<api-port>'
python -m unittest pipeline.tests.e2e.public_v0_integration_acceptance -v
```

The acceptance checks real release identity, counts, map precision, record
lookup and export bounds. Mutating contribution checks belong on a disposable
copy; submissions do not change the approved release or its map.

For backend search changes, run baseline and candidate APIs against the same
verified disposable v0 copy. Set `UEC_BACKEND_BASELINE_ORIGIN` and
`UEC_API_ORIGIN` to their loopback origins, then run
`python -m unittest pipeline.tests.e2e.backend_search_acceptance -v`. It compares
complete responses for country/category unions, pagination, legacy literal
search, spatial filters and map membership. Real rows remain in memory and
failures report only bounded case labels.

Production-shaped deploy, rollback, backup, restore, incident, and
fresh-machine procedures are in
[`deployment/production-operations.md`](deployment/production-operations.md).
They describe controls and verification steps; they do not claim that hosting,
staffing, retention, or provider behavior has been audited.

Use `python scripts/dev.py --help` (or `scripts/dev.ps1 --help` on Windows) to discover the V2 workflow. Commands are thin wrappers around the existing project tools:

```text
doctor                 prerequisites, ports, configuration, and optional DB reachability
up/down/status/probe   local V2 environment
launchpad              owned Postgres + API + Svelte development stack (one command)
launchpad-stop         stop only launchpad-owned processes; preserve its database
launchpad-status/probe launchpad lifecycle and contract probes
launchpad-reset        explicitly remove only the launchpad database volume
logs                   recent Compose logs
test [--full]          JavaScript tests (full runs the configured suite)
pipeline [pytest args] Python pipeline tests
contracts              database and adapter contract tests
review-packet RUN_DIR  deterministic, row-free private review packet
```

### Retained backend integration target

The source/graph lane retains `uec_real_preview_test_graph_20261020` in the
existing loopback PostgreSQL container on port 55433 as its writable working
copy. Its historical name is retained because the real Italy acceptance test
guards that exact target. It was cloned from the verified v0 reference before
backend migrations and private source imports. It is not the frozen reference,
the separate `uec_v0_dev` database, a new public release, or the database used by
the existing frontend preview. Do not silently repoint that preview.

Supply the working target's importer URL through `UEC_DATABASE_URL`. Optional
graph materialization uses a separate least-privilege graph-writer URL in
`UEC_GRAPH_DATABASE_URL`, the exact target name in `UEC_GRAPH_DATABASE_NAME`,
and `UEC_GRAPH_DATABASE_PURPOSE=private-graph-materialization-v1`. Credentials
and preview tokens are not documentation or repository inputs. Follow the
[private graph boundary](../pipeline/common/GRAPH-PERSISTENCE.md) and
[source refresh contract](api/real-preview-contract.md).

Current source/run evidence belongs in [source-status.json](source-status.json),
not in this operating guide. Native coordinate pairs are retained evidence,
not automatically eligible map geometry; use the importer's `map_visible_count`
rather than adding numeric and coarse location counts. Preserve the working
database at sprint cleanup; remove only owned temporary API processes, test
restore databases, credentials and build scratch.

The separate `uec_graph_release_20261021` staging copy combines the approved
2026-10-18 release with the retained graph for its serving-package build. It is
not the source-refresh working copy above or the existing frontend preview.
Keep its pristine package separate from disposable restriction-test restores;
current hosted database and acceptance details live in
[product readiness](PRODUCT-READINESS.md#current-state).

### Local community contribution pilot

Production intake is implemented separately from this local development setup;
see [production operations](deployment/production-operations.md) for the required
separate write role, secrets, caps and retention. The
[contribution contract](governance/user-submitted-data.md) owns flows and boundaries.

Use an assigned migrated disposable database and unused loopback API port.
Set `UEC_RUNTIME_MODE=development`, `UEC_BIND_HOST=127.0.0.1`, `PORT`,
`UEC_DATABASE_URL`, `UEC_COMMUNITY_ENABLED=true`, a distinct operator token and
explicit supported retention/admission caps. Do not log credentials.
Run `cargo run --locked --bin uec-api`. For a separate Vite instance,
`VITE_COMMUNITY_PILOT=true` and `VITE_API_ORIGIN` select this intake API.
Use the [frontend guide](frontend/README.md) for current navigation and tracking;
do not restore the old two-field receipt UI or email-draft bug reports.

For an authorized combined local preview, `UEC_REAL_PREVIEW_API_ORIGIN` routes
private reads to the separately authenticated loopback data service.
`UEC_COMBINED_PREVIEW=true`, `VITE_LOCAL_DATA_MODE=real-preview` and the
server-only preview token preserve the existing proxy boundary.

For synthetic intake acceptance, use an empty disposable loopback database,
`UEC_COMMUNITY_TEST_DATABASE_URL` and `UEC_COMMUNITY_TEST_BINARY`, then run
`python -m unittest pipeline.tests.e2e.test_community_intake -q`.
The test guards its target and seeds fixtures. Never use source, frozen,
community-production or serving databases as disposable targets.

## First checkout

Concurrent standard pipeline gates can use a unique `-ProjectName
uec-standard-<task>` and unused `-DatabasePort` with `pipeline/tests/run-standard.ps1`.
Its default project and port remain unchanged. Never use the real-data stack as
the standard fixture database.

The standard gate includes a guarded SQL/HTTP community-intake and moderator
publication regression against its empty synthetic database before fixture
seeding. This supplements the separate acceptance run against a verified
disposable copy of the approved v0 baseline; it does not replace that run.

Install the pinned root dependencies before running the root JavaScript suite:

```powershell
npm ci
python scripts/dev.py --json doctor
```

The doctor reports missing dependencies with a corrective command and distinguishes an expected `uec-local-v2` database from an unknown process occupying port 5433. Missing `UEC_RUNTIME_MODE` and `UEC_DATABASE_URL` are informational when documented local defaults apply. For the Svelte preview, install its separate dependencies with `npm --prefix frontend ci`.

## Continuous integration

The `Tests` workflow cancels superseded runs for the same branch or pull request.
Backend API acceptance runs in three independent shards; each module still owns
its fresh disposable database. Local `run-suite.ps1 -Suite full` keeps its normal
unsharded behavior. Add `-ShardIndex 1 -ShardCount 3` to reproduce a CI shard, or
`-ListTests` to inspect its module inventory without starting Docker.

Frontend build, unit, lint and boundary checks run alongside three browser
shards. `npm run build` already runs the full type/locale check once. From
`frontend/`, use `npx playwright test --config=playwright.ci.config.ts --shard=1/3`
to reproduce a browser shard. The CI config retains the curated Chromium specs
and mobile-search WebKit coverage. Each shard uses one browser worker to avoid
competing software-rendered map frames. Failed synthetic traces retain their
one-day expiry. Set `UEC_CAPTURE_UI=true` when explicitly collecting the
forum/operator/search review screenshots; ordinary CI omits those unused images.

The stable `frontend` and `e2e` required checks succeed only when every dependent
check/shard succeeds; failed, cancelled or skipped work cannot produce a green
gate. Schema, suppression, privacy, backup/restore and package checks remain in
the workflow.

## Frontend contributor path

The root JavaScript commands exercise the legacy static/Jest application. The Svelte V2 preview has its own pinned dependencies and commands in [`frontend/`](../frontend/README.md):

The legacy suite uses Jest 30 with security overrides for `glob` and
`test-exclude`'s `minimatch`. Verify override changes with
`npm test -- --coverage`. The V2 suite uses Vitest 4 and Zod 4 with the patched
Vite 6 build toolchain.

On Windows, the Vite dev server polls source files once per second (binary
assets every two seconds) to avoid the native watcher loop when a directory
is deleted and recreated. Build output, coverage and browser-test reports are
excluded from watching. Source changes still reload normally, with up to a
one-second detection delay. `tests/unit/devWatcher.test.ts` exercises folder
replacement and subsequent edits with the application's watcher settings.

```powershell
cd frontend
npm ci
npm run check
npm test
npm run lint
npm run boundary
npm run build
npm run dev
```

If another service occupies the default test port, set `UEC_PLAYWRIGHT_PORT`
to an unused loopback port for browser tests. The database-backed standard
gate accepts `-DatabasePort <unused-port>` and connects through IPv4 loopback,
matching its Compose publication boundary.

The fixture preview is available for isolated UI/unit checks without a database. Use the approved v0 copy for data-backed UI development. `npm run test:e2e:fixture` starts its own local preview and proves fixture behavior only. Do not add `?mode=local-v2` until `python scripts/dev.py --json doctor` reports a healthy environment, then use `up`, `probe`, and `npm run test:e2e:local` as documented in the frontend README. `status` distinguishes a running Axum process from a database-only local environment, and `probe` reports a concise next step when the backend is unavailable. Port conflicts and an unavailable Docker engine are environment problems, not a reason to stop an unknown process or silently fall back to fixtures.

### Local real-preview for map testing

For an existing isolated real-preview environment, use
`python scripts/dev.py real-preview up`, `status`, `probe`, and `down`.
Check the reported loopback ports after a restart. Stopping preserves the
database. Reset only a verified disposable Compose volume. Imports verify
handoff manifests, artifact hashes, and counts before writing; unavailable
inputs stay unavailable. Use the source-owned runner for new refreshes.

Synthetic fixtures remain available for diagnostics. For a prepared disposable candidate
release that needs real-location rendering tests, use the guarded local
real-preview route only after following
[the preview protocol](deployment/dev-preview.md#local-real-preview-protocol).
The launchpad never imports or discovers data: it only forwards an explicit,
complete allowlist to the loopback API. Set these values in the current shell
(never in a `.env` file or command line) and start the owned stack:

```powershell
$env:UEC_LOCAL_REAL_PREVIEW = 'true'
$env:UEC_DEV_PREVIEW = 'true'
$env:UEC_DEV_PREVIEW_TOKEN = '<memory-only-token>'
$env:UEC_TEST_RELEASE_ID = '<prepared-candidate-release-id>'
$env:UEC_TEST_RELEASE_TOKEN = '<memory-only-token>'
python scripts/dev.py launchpad
```

All four preview values are required when the flag is true; otherwise the
launchpad fails closed. It always binds the API and Vite to `127.0.0.1` and
passes the tokens only to the API child. The Vite child does not inherit them;
the frontend must retain any user-entered token only in memory and send it as
the required request header. Do not use a tunnel, browser persistence,
analytics, CSV export, screenshots with sensitive rows, or a remote host.
`launchpad-stop` and clearing these variables ends the local session; it does
not make a candidate published or alter the empty public projection.

The superseded local rehearsal used a bounded 50,750-row legacy V1
snapshot (48,703 mapped; 2,047 unmapped), explicitly labeled
legacy/development-only/not-V2-reviewed and never promotable. Keep map reads
viewport-bounded; do not mount all rows as DOM markers or serialize the corpus
into a frontend artifact.

## Troubleshooting persistent local V2 state

`local-v2.ps1 start` uses the named `uec-local-v2` Compose project and keeps its
volume across normal stops. Migration application records checksums and
refuses to run when an already-applied migration differs from the checkout.
That failure is intentional: never edit an old migration or bypass the check.

If the error names `migration checksum changed after application`, first run
`python scripts/dev.py --json status` and confirm which checkout owns the
database. If the volume contains work you need, stop and preserve it, then
restore the matching checkout or migrate it through an explicit maintainer-
reviewed procedure. If it is only the disposable synthetic local fixture, an
operator may intentionally remove just that named project and volume, after
confirming the target:

```powershell
docker compose -p uec-local-v2 -f docker-compose.pipeline.yml down -v --remove-orphans
python scripts/dev.py up
```

This reset is destructive to the local synthetic database and is not part of
ordinary `down`; do not run it against production or an unknown Compose
project. The migration ledger exists to prevent accidental history changes.

## One-command frontend launchpad

After both dependency sets are installed, the complete loopback development
stack can be started with:

```powershell
python scripts/dev.py launchpad
```

The command validates Docker, Compose, Python, Cargo, Node, npm, PowerShell,
the frontend dependencies, and the API/frontend ports before starting
anything. It owns a distinct Compose project (`uec-v2-launchpad`) and a
distinct `target/launchpad` process/state directory. It starts the local
Postgres/PostGIS service, applies the checked-in migrations, starts the Rust
API on `http://127.0.0.1:8000`, and starts Vite on
`http://127.0.0.1:4173/v2-preview/`. The launchpad emits only URLs, aggregate
data mode, release id, and a row-free summary; it never prints credentials,
private paths, or rows.

The default mode is the checked-in sanitized contract fixture. Private data is
never discovered automatically. To select a prepared private development
dataset, set both variables explicitly before starting:

```powershell
$env:UEC_DEV_DATASET_MODE = 'private'
$env:UEC_DEV_DATASET_MANIFEST = 'D:\approved\uec\development-manifest.json'
python scripts/dev.py launchpad
```

The manifest is an aggregate-only control document owned by the development
dataset workflow. It must declare `mode: "private"`, `ready: true`, a safe
`release_id`, and may include integer counts under `row_free_summary`.
Malformed or missing private configuration fails closed before any service is
started. The launchpad does not scan directories, acquire data, or import raw
records.

The local real-preview protocol is independent of this dataset selection: it
does not change the synthetic default, the row-free private-artifact mode, or
`public_projection.json`.

Use `python scripts/dev.py launchpad-probe` to check API liveness/readiness and
the Vite preview. Use `python scripts/dev.py launchpad-stop` for an ordinary
stop; the database volume is preserved. There is no implicit reset command.
Only the launchpad's explicitly named Compose project and verified Vite
process lease are eligible for cleanup, so an unrelated container or process
is not stopped.

If the disposable fallback database must be recreated, use the explicit
destructive command `python scripts/dev.py launchpad-reset`. It targets only
the `uec-v2-launchpad` Compose project and its volume, then requires a fresh
`launchpad` start.

## Migration runner

`pipeline/scripts/maintenance/apply-migrations.py` sorts SQL filenames lexically.
Migration identity is the full filename stem, not just its numeric prefix, so
same-prefix files remain distinct. Applied filenames/content/order must not be
rewritten: append a new migration. SHA-256 mismatches stop replay.
The runner accepts equivalent LF/CRLF encodings, including a differently
terminated first line found in the original Windows-authored migration 066.
It reconstructs and hashes those byte forms without changing the stored ledger
digest; SQL/content changes still fail before replay.
Each migration and ledger insert is transactional; failed SQL rolls back while
completed earlier migrations remain. Connection retry is bounded (ten attempts,
one second apart) and does not change ordering. Inspect the exact target and
existing migration ledger before a restore or migration; never reset persistent
data to bypass a checksum discrepancy.

For a deliberately separate runtime database, `--only` accepts explicit full
migration stems. The runner first validates every recorded checksum against the
checkout, including migrations outside that selection, then applies only the
selected missing migrations in normal order. This does not baseline an existing
unrecorded schema, infer dependencies or waive checksum errors. The production
runbook owns the community runtime's selected scope and prerequisite checks.
