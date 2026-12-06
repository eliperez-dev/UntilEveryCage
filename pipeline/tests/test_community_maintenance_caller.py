"""Network-free safety and retry proof for the scheduled retention caller."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request

path = Path(__file__).parents[1] / 'scripts/maintenance/run-community-maintenance.py'
spec = importlib.util.spec_from_file_location('community_maintenance_caller', path)
caller = importlib.util.module_from_spec(spec)
spec.loader.exec_module(caller)

COUNTS = {'contacts_expired': 2, 'receipts_expired': 3, 'submissions_expired': 1}
TOKEN = 'synthetic-maintenance-caller-credential'


class Response(io.BytesIO):
    status = 200


class Opener:
    def __init__(self, *results):
        self.results = list(results)
        self.requests = []

    def open(self, request, timeout):
        self.requests.append((request, timeout))
        result = self.results.pop(0)
        if isinstance(result, Exception):
            raise result
        return Response(json.dumps(result).encode())


class CommunityMaintenanceCallerTests(unittest.TestCase):
    def test_authenticated_post_returns_only_aggregate_allowlist(self):
        opener = Opener({**COUNTS, 'unexpected_private_value': 'must never be logged'})
        self.assertEqual(caller.run('https://example.test/', TOKEN, opener=opener), COUNTS)
        request, timeout = opener.requests[0]
        self.assertEqual(request.full_url, 'https://example.test/api/private/community/maintenance')
        self.assertEqual(request.get_method(), 'POST')
        self.assertEqual(request.get_header('Authorization'), 'Bearer ' + TOKEN)
        self.assertEqual(timeout, 60)

    def test_invalid_configuration_never_reaches_network(self):
        for origin in ['', 'http://example.test', 'https://user:secret@example.test',
                       'https://example.test/path', 'https://example.test?token=secret',
                       'https://example.test#fragment', 'https://example.test:invalid',
                       'https://example.test\n']:
            opener = Opener()
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                caller.run(origin, TOKEN, opener=opener)
            self.assertEqual(opener.requests, [])
        for token in ['', 'short', TOKEN + '\n', 'x' * 513]:
            with self.subTest(token_length=len(token)), self.assertRaises(ValueError):
                caller.run('https://example.test', token, opener=Opener())

    def test_redirect_does_not_forward_operator_credential(self):
        request = urllib.request.Request('https://example.test', headers={'Authorization': 'Bearer ' + TOKEN})
        self.assertIsNone(caller.NoRedirect().redirect_request(request, None, 302, '', {}, 'https://elsewhere.test'))
        opener = Opener(urllib.error.HTTPError(request.full_url, 302, 'redirect', {}, io.BytesIO()))
        with self.assertRaises(RuntimeError):
            caller.run('https://example.test', TOKEN, opener=opener)
        self.assertEqual(len(opener.requests), 1)

    def test_retryable_failures_are_bounded_and_can_recover(self):
        delays = []
        opener = Opener(urllib.error.URLError('synthetic transport failure'),
                        urllib.error.HTTPError('https://example.test', 503, 'unavailable', {}, io.BytesIO()), COUNTS)
        self.assertEqual(caller.run('https://example.test', TOKEN, opener=opener, sleep=delays.append), COUNTS)
        self.assertEqual(delays, [2, 10])
        self.assertEqual(len(opener.requests), 3)
        opener = Opener(*[urllib.error.URLError('synthetic') for _ in range(3)])
        with self.assertRaises(RuntimeError):
            caller.run('https://example.test', TOKEN, opener=opener, sleep=lambda _: None)
        self.assertEqual(len(opener.requests), 3)

    def test_authentication_failure_is_not_retried(self):
        opener = Opener(urllib.error.HTTPError('https://example.test', 404, 'private', {}, io.BytesIO()))
        with self.assertRaises(RuntimeError):
            caller.run('https://example.test', TOKEN, opener=opener)
        self.assertEqual(len(opener.requests), 1)

    def test_malformed_success_is_not_logged_or_retried(self):
        for value in [[], {}, {**COUNTS, 'contacts_expired': True}, {**COUNTS, 'receipts_expired': -1}]:
            opener = Opener(value)
            with self.subTest(value=value), self.assertRaises(ValueError):
                caller.run('https://example.test', TOKEN, opener=opener)
            self.assertEqual(len(opener.requests), 1)

    def test_cli_failure_omits_provider_body_and_credentials(self):
        out, err = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, {'UEC_COMMUNITY_MAINTENANCE_TOKEN': TOKEN}), \
             patch.object(caller, 'run', side_effect=RuntimeError('sensitive provider body ' + TOKEN)), \
             contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            self.assertEqual(caller.main(), 1)
        self.assertEqual(out.getvalue(), '')
        self.assertNotIn(TOKEN, err.getvalue())
        self.assertNotIn('sensitive provider body', err.getvalue())

    def test_oversized_response_is_rejected_without_retry(self):
        opener = Opener({**COUNTS, 'unexpected_body': 'x' * 4096})
        with self.assertRaises(ValueError):
            caller.run('https://example.test', TOKEN, opener=opener)
        self.assertEqual(len(opener.requests), 1)


if __name__ == '__main__':
    unittest.main()
