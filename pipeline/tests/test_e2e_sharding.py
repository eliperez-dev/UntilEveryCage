"""The parallel API gate must run every isolated module exactly once."""
import json
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
RUNNER = ROOT / 'pipeline/tests/e2e/run-suite.ps1'


class E2EShardingTests(unittest.TestCase):
    def inventory(self, suite, index=1, count=1):
        result = subprocess.run(
            ['pwsh', '-NoProfile', '-File', str(RUNNER), '-Suite', suite,
             '-ShardIndex', str(index), '-ShardCount', str(count), '-ListTests'],
            cwd=ROOT, capture_output=True, text=True, check=True,
        )
        return json.loads(result.stdout)['modules']

    def test_shards_preserve_each_suite_without_duplicates_or_omissions(self):
        for suite in ('core', 'full'):
            with self.subTest(suite=suite):
                original = self.inventory(suite)
                shards = [self.inventory(suite, index, 3) for index in (1, 2, 3)]
                combined = [module for shard in shards for module in shard]
                self.assertTrue(all(shards))
                self.assertCountEqual(combined, original)
                self.assertEqual(len(combined), len(set(combined)))

    def test_invalid_shard_cannot_report_an_empty_success(self):
        result = subprocess.run(
            ['pwsh', '-NoProfile', '-File', str(RUNNER), '-Suite', 'full',
             '-ShardIndex', '4', '-ShardCount', '3', '-ListTests'],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)


if __name__ == '__main__':
    unittest.main()
