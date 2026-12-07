param(
  [ValidateSet('core', 'full')]
  [string]$Suite = 'core',
  [ValidateRange(1, 16)]
  [int]$ShardIndex = 1,
  [ValidateRange(1, 16)]
  [int]$ShardCount = 1,
  [switch]$ListTests
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$core = @(
  'pipeline.tests.e2e.test_public_api',
  'pipeline.tests.e2e.test_community_api',
  'pipeline.tests.e2e.test_seeded_api',
  'pipeline.tests.e2e.test_public_surface_safety',
  'pipeline.tests.e2e.test_candidate_import',
  'pipeline.tests.e2e.test_private_graph',
  'pipeline.tests.e2e.test_d4_graph_persistence',
  'pipeline.tests.e2e.test_worker_durability',
  'pipeline.tests.e2e.test_readiness'
)
$extended = @(
  'pipeline.tests.e2e.test_suppression_lifecycle',
  'pipeline.tests.e2e.test_release_summary_component',
  'pipeline.tests.e2e.test_public_discovery_read_model',
  'pipeline.tests.e2e.test_france_candidate_import',
  'pipeline.tests.e2e.test_italy_candidate_import',
  'pipeline.tests.e2e.test_germany_belgium_candidate_import',
  'pipeline.tests.e2e.test_public_map_lifecycle'
)
$tests = if ($Suite -eq 'full') { $core + $extended } else { $core }
if ($ShardIndex -gt $ShardCount -or $ShardCount -gt $tests.Count) {
  throw 'ShardIndex must be within ShardCount, and each shard must have a module.'
}
$selectedTests = @(
  for ($index = 0; $index -lt $tests.Count; $index++) {
    if (($index % $ShardCount) -eq ($ShardIndex - 1)) { $tests[$index] }
  }
)
if ($ListTests) {
  [ordered]@{ suite=$Suite; shard_index=$ShardIndex; shard_count=$ShardCount; modules=$selectedTests } | ConvertTo-Json -Depth 3
  return
}

Push-Location $root
try {
  $env:UEC_RUN_E2E = '1'
  foreach ($test in $selectedTests) {
    Write-Host "[e2e] running $test"
    & python -m unittest $test -v
    if ($LASTEXITCODE -ne 0) {
      Write-Output "::error title=API E2E module failed::$test"
      throw "E2E module failed: $test (exit $LASTEXITCODE)"
    }
  }
  Write-Host "[e2e] $Suite shard $ShardIndex/$ShardCount passed ($($selectedTests.Count) isolated modules)"
}
finally {
  Remove-Item Env:UEC_RUN_E2E -ErrorAction SilentlyContinue
  Pop-Location
}
