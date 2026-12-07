param(
  [ValidateRange(1024, 65535)]
  [int]$DatabasePort = 55434,
  [ValidatePattern('^uec-standard(?:-[a-z0-9][a-z0-9-]{0,40})?$')]
  [string]$ProjectName = 'uec-standard'
)

$ErrorActionPreference = 'Stop'
$phase = 'initialization'
trap {
  # GitHub's anonymous job view suppresses raw step output.  Keep a bounded,
  # non-sensitive annotation so a failed canonical gate identifies its phase
  # without exposing connection strings, fixture rows, or process output.
  Write-Output "::error title=standard gate failed::$phase"
  throw $_
}
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$compose = Join-Path $root 'docker-compose.pipeline.yml'
$project = $ProjectName
$port = "$DatabasePort"
$databaseUrl = "postgresql://uec:uec-local-development-only@127.0.0.1:$port/uec"

Push-Location $root
try {
  # Always begin from the same clean database state locally and in CI.
  $env:UEC_PIPELINE_DB_PORT = $port
  $phase = 'PostGIS startup'
  & docker compose -p $project -f $compose down -v --remove-orphans *> $null
  & docker compose -p $project -f $compose up -d --wait
  if ($LASTEXITCODE -ne 0) { throw "PostGIS startup failed (exit $LASTEXITCODE)." }

  $env:UEC_DATABASE_URL = "${databaseUrl}?sslmode=disable"
  $phase = 'migration application'
  python pipeline/scripts/maintenance/apply-migrations.py
  if ($LASTEXITCODE -ne 0) { throw "Migration application failed (exit $LASTEXITCODE)." }
  $phase = 'schema preflight'
  python pipeline/tests/db_schema_preflight.py
  if ($LASTEXITCODE -ne 0) { throw "Database/schema preflight failed (exit $LASTEXITCODE)." }

  Remove-Item Env:UEC_RUN_E2E -ErrorAction SilentlyContinue
  $phase = 'Rust tests'
  cargo test --locked | Tee-Object -Variable rustOutput
  if ($LASTEXITCODE -ne 0) {
    $rustExitCode = $LASTEXITCODE
    $rustOutput | ForEach-Object {
      if ($_ -match '^test ([A-Za-z0-9_:]{1,180}) \.{3} FAILED$') {
        Write-Output "::error title=Rust test failed::$($Matches[1])"
      }
    }
    throw "Rust tests failed (exit $rustExitCode)."
  }

  $phase = 'community SQL and HTTP regression'
  $env:UEC_STANDARD_COMMUNITY_ACCEPTANCE = '1'
  cargo test --locked community::intake_tests::postgres_intake_and_moderator_authorship -- --ignored --test-threads=1
  if ($LASTEXITCODE -ne 0) { throw "Community SQL/HTTP regression failed (exit $LASTEXITCODE)." }
  cargo test --locked community::subscriptions::tests::concurrent_approvals_keep_thread_watermarks_ordered -- --ignored --test-threads=1
  if ($LASTEXITCODE -ne 0) { throw "Subscription concurrency regression failed (exit $LASTEXITCODE)." }
  Remove-Item Env:UEC_STANDARD_COMMUNITY_ACCEPTANCE -ErrorAction SilentlyContinue

  $phase = 'synthetic fixture seeding'
  Get-Content (Join-Path $root 'pipeline\tests\standard_contract_seed.sql') -Raw |
    & docker compose -p $project -f $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U uec -d uec
  if ($LASTEXITCODE -ne 0) { throw "Synthetic fixture seeding failed (exit $LASTEXITCODE)." }

  # The rights proof owns its own disposable PostGIS stack and is mandatory
  # in the canonical standard run; it must never become an accidental skip.
  $env:UEC_RUN_RIGHTS_DB = '1'
  # The isolated real-preview migration contract also requires PostGIS, but
  # must not run against the standard contract-seed database. Give it a
  # dedicated disposable database inside this already-isolated Compose stack.
  $phase = 'real-preview disposable database setup'
  $previewTestDatabase = 'uec_real_preview_test_standard'
  & docker compose -p $project -f $compose exec -T postgres createdb -U uec $previewTestDatabase
  if ($LASTEXITCODE -ne 0) { throw "Real-preview test database creation failed (exit $LASTEXITCODE)." }
  & docker compose -p $project -f $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U uec -d $previewTestDatabase -c 'CREATE EXTENSION postgis'
  if ($LASTEXITCODE -ne 0) { throw "Real-preview PostGIS extension creation failed (exit $LASTEXITCODE)." }
  $env:UEC_REAL_PREVIEW_TEST_DATABASE_URL = "postgresql://uec:uec-local-development-only@127.0.0.1:$port/$previewTestDatabase"
  # Candidate-bridge integration coverage owns a different empty database in
  # this same disposable Compose stack. It never reuses the contract seed DB
  # or the retained private preview database.
  $phase = 'candidate bridge disposable database setup'
  $bridgeTestDatabase = 'uec_v0_review_bridgetest20261004'
  & docker compose -p $project -f $compose exec -T postgres createdb -U uec $bridgeTestDatabase
  if ($LASTEXITCODE -ne 0) { throw "V0 bridge test database creation failed (exit $LASTEXITCODE)." }
  & docker compose -p $project -f $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U uec -d $bridgeTestDatabase -c 'CREATE EXTENSION postgis'
  if ($LASTEXITCODE -ne 0) { throw "V0 bridge PostGIS extension creation failed (exit $LASTEXITCODE)." }
  $bridgeTestDatabaseUrl = "postgresql://uec:uec-local-development-only@127.0.0.1:$port/${bridgeTestDatabase}?sslmode=disable"
  python pipeline/scripts/maintenance/apply-migrations.py --database-url $bridgeTestDatabaseUrl
  if ($LASTEXITCODE -ne 0) { throw "V0 bridge test database migration failed (exit $LASTEXITCODE)." }
  $env:UEC_V0_BRIDGE_TEST_DATABASE = $bridgeTestDatabase
  $env:UEC_V0_BRIDGE_TEST_DATABASE_URL = $bridgeTestDatabaseUrl
  # Cohort publication controls must have an actual PostGIS proof in CI, not
  # silently pass because their explicit disposable-database guard was absent.
  $phase = 'cohort-review disposable database setup'
  $cohortTestDatabase = 'uec_v0_cohort_review_test20261005'
  & docker compose -p $project -f $compose exec -T postgres createdb -U uec $cohortTestDatabase
  if ($LASTEXITCODE -ne 0) { throw "Cohort review test database creation failed (exit $LASTEXITCODE)." }
  & docker compose -p $project -f $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U uec -d $cohortTestDatabase -c 'CREATE EXTENSION postgis'
  if ($LASTEXITCODE -ne 0) { throw "Cohort review PostGIS extension creation failed (exit $LASTEXITCODE)." }
  $env:UEC_COHORT_REVIEW_TEST_DATABASE = $cohortTestDatabase
  $env:UEC_COHORT_REVIEW_TEST_DATABASE_URL = "postgresql://uec:uec-local-development-only@127.0.0.1:$port/${cohortTestDatabase}?sslmode=disable"
  python pipeline/scripts/maintenance/apply-migrations.py --database-url $env:UEC_COHORT_REVIEW_TEST_DATABASE_URL
  if ($LASTEXITCODE -ne 0) { throw "Cohort review test database migration failed (exit $LASTEXITCODE)." }
  $phase = 'repository hygiene'
  python pipeline/scripts/maintenance/repository_hygiene.py
  if ($LASTEXITCODE -ne 0) { throw "Repository hygiene checks failed (exit $LASTEXITCODE)." }
  $phase = 'pipeline Python tests'
  python pipeline/tests/run_unittest.py --start-directory pipeline/tests
  if ($LASTEXITCODE -ne 0) { throw "Python tests failed (exit $LASTEXITCODE)." }

  $phase = 'graph unit tests'
  python -m unittest -q pipeline.common.test_real_private_graph pipeline.common.test_graph_source_mapping pipeline.common.test_graph_source_coverage pipeline.common.test_graph_projection pipeline.common.test_graph_persistence pipeline.common.test_graph_edges pipeline.common.test_graph_candidates
  if ($LASTEXITCODE -ne 0) { throw "Graph unit tests failed (exit $LASTEXITCODE)." }

  $phase = 'country adapter tests'
  python -m unittest -q pipeline.germany.test_adapter pipeline.germany.test_orchestrator pipeline.common.test_delta pipeline.common.test_orchestrator pipeline.common.test_registry pipeline.contracts.test_adapter_contract pipeline.contracts.test_candidate_handoff pipeline.sources.denmark.test_adapter pipeline.sources.uk.fsa_approved.test_adapter pipeline.sources.uk.fsa_approved.test_handoff pipeline.sources.uk.fss_approved.test_adapter pipeline.sources.uk.fss_approved.test_handoff pipeline.sources.uk.approved.test_compose
  if ($LASTEXITCODE -ne 0) { throw "Country adapter tests failed (exit $LASTEXITCODE)." }
  # Keep the live country implementations covered, not only the legacy DE adapter.
  python -m unittest -q pipeline.sources.germany.test_acquire pipeline.sources.germany.test_refresh pipeline.sources.germany.test_adapter pipeline.sources.germany.test_geocoding pipeline.sources.spain_rgseaa.test_adapter pipeline.sources.spain_rgseaa.test_location_enrichment pipeline.sources.spain_rgseaa.test_map_activation
  if ($LASTEXITCODE -ne 0) { throw "Live Germany/Spain adapter tests failed (exit $LASTEXITCODE)." }
  python -m unittest -q pipeline.sources.brazil.test_sif_registered pipeline.sources.brazil.test_municipality_pilot pipeline.sources.brazil.test_municipality_references
  if ($LASTEXITCODE -ne 0) { throw "Brazil adapter/reference tests failed (exit $LASTEXITCODE)." }
}
finally {
  Remove-Item Env:UEC_STANDARD_COMMUNITY_ACCEPTANCE -ErrorAction SilentlyContinue
  Remove-Item Env:UEC_RUN_RIGHTS_DB -ErrorAction SilentlyContinue
  Remove-Item Env:UEC_REAL_PREVIEW_TEST_DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:UEC_V0_BRIDGE_TEST_DATABASE -ErrorAction SilentlyContinue
  Remove-Item Env:UEC_V0_BRIDGE_TEST_DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:UEC_COHORT_REVIEW_TEST_DATABASE -ErrorAction SilentlyContinue
  Remove-Item Env:UEC_COHORT_REVIEW_TEST_DATABASE_URL -ErrorAction SilentlyContinue
  $savedPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  & docker compose -p $project -f $compose down -v --remove-orphans *> $null
  $ErrorActionPreference = $savedPreference
  Pop-Location
}
