"""Run the existing authenticated retention endpoint from a scheduled job.

Uses only Python's standard library. Credentials stay in process environment;
redirects are rejected and output contains only aggregate cleanup counts.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        return None


def run(origin, token, *, opener=None, sleep=time.sleep):
    parsed = urllib.parse.urlsplit(origin)
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username is not None
            or parsed.password is not None or parsed.path not in ('', '/')
            or parsed.query or parsed.fragment or any(c.isspace() for c in origin)):
        raise ValueError('maintenance origin must be a bare HTTPS origin')
    # Accessing port also rejects malformed/non-numeric ports before networking.
    parsed.port
    if not 32 <= len(token) <= 512 or any(ord(c) < 33 or ord(c) > 126 for c in token):
        raise ValueError('maintenance token is missing or invalid')
    opener = opener or urllib.request.build_opener(NoRedirect())
    url = origin.rstrip('/') + '/api/private/community/maintenance'
    for attempt in range(3):
        request = urllib.request.Request(url, data=b'', method='POST', headers={
            'Authorization': 'Bearer ' + token, 'Accept': 'application/json',
            'User-Agent': 'UEC-community-maintenance',
        })
        try:
            with opener.open(request, timeout=60) as response:
                if response.status != 200:
                    raise RuntimeError('maintenance returned an unexpected status')
                body = response.read(4097)
            if len(body) > 4096:
                raise ValueError('maintenance response exceeds the expected aggregate size')
            decoded = json.loads(body)
            keys = ('contacts_expired', 'receipts_expired', 'submissions_expired')
            if not isinstance(decoded, dict) or any(type(decoded.get(k)) is not int or decoded[k] < 0 for k in keys):
                raise ValueError('maintenance response is missing valid aggregate counts')
            return {key: decoded[key] for key in keys}
        except urllib.error.HTTPError as error:
            retryable = error.code in (429, 500, 502, 503, 504)
            error.close()
            if not retryable or attempt == 2:
                raise RuntimeError('maintenance request failed') from None
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt == 2:
                raise RuntimeError('maintenance request failed') from None
        sleep((2, 10)[attempt])


def main():
    try:
        result = run(os.environ.get('UEC_COMMUNITY_MAINTENANCE_ORIGIN', ''),
                     os.environ.get('UEC_COMMUNITY_MAINTENANCE_TOKEN', ''))
    except Exception:
        # Provider errors, URLs, response bodies and credentials never reach logs.
        print('Community maintenance failed; check service readiness and private job configuration.', file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())
