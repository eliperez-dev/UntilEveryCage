import { describe, expect, it, vi } from 'vitest';
import { analyticsDomain, createPublicAnalytics, recordPublicPage, startPublicAnalytics } from '../../src/app/publicAnalytics';
import { parseRoute, type RouteState } from '../../src/app/routeState';

function fixture(overrides: Partial<Parameters<typeof createPublicAnalytics>[0]> = {}) {
  const fetch = vi.fn().mockResolvedValue(new Response('', { status: 202 }));
  const tracker = createPublicAnalytics({ domain: 'untileverycage.org', origin: 'https://untileverycage.org', enabled: true,
    referrer: 'https://www.linkedin.com/private-profile?email=synthetic@example.test#secret', fetch, ...overrides });
  const bodies = () => fetch.mock.calls.map(([, request]) => JSON.parse(request.body));
  return { tracker, fetch, bodies };
}

describe('minimal public analytics', () => {
  it('sends only fixed page labels and a referring hostname', () => {
    const { tracker, fetch, bodies } = fixture();
    tracker.visit(parseRoute('#/records/00000000-0000-4000-8000-000000000001?release_id=synthetic&map=private-coordinates'));
    expect(bodies()).toEqual([{ name: 'pageview', domain: 'untileverycage.org', url: 'https://untileverycage.org/record', referrer: 'https://www.linkedin.com/' }]);
    expect(fetch.mock.calls[0]?.[0]).toBe('https://plausible.io/api/event');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true, headers: { 'Content-Type': 'text/plain' } });
    expect(JSON.stringify(bodies())).not.toMatch(/00000000|private-coordinates|email=|secret/);
  });

  it('does not recount camera/filter changes but counts separate record views anonymously', () => {
    const { tracker, bodies } = fixture();
    for (const hash of ['#/map?lat=10&lon=20', '#/map?lat=12&country=BR&z=8', '#/map?selected=synthetic']) tracker.visit(parseRoute(hash));
    for (const id of ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']) tracker.visit({ kind: 'record', facilityId: id });
    expect(bodies().map(row => row.url)).toEqual(['https://untileverycage.org/map', 'https://untileverycage.org/record', 'https://untileverycage.org/record']);
    expect(JSON.stringify(bodies())).not.toMatch(/lat|lon|selected|00000000/);
  });

  it.each<RouteState>([
    { kind: 'community', page: 'review' }, { kind: 'community', page: 'status' }, { kind: 'community', page: 'email-preferences' },
    { kind: 'secure-inbox' }, { kind: 'secure-review' }, { kind: 'database' }, { kind: 'bug-report' },
    { kind: 'contribute', formKind: 'privacy_removal' }, { kind: 'contribute', formKind: 'correction' },
    { kind: 'community', page: 'form', formKind: 'duplicate' }, { kind: 'not-found', fragment: 'synthetic-private-token' },
  ])('does not measure private/report routes: %j', route => {
    const { tracker, fetch } = fixture();
    tracker.visit(route);
    tracker.event('Public contribution sent');
    tracker.event('Data download clicked');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stops custom events on entry to a private route and excludes preview mode', () => {
    const { tracker, bodies } = fixture();
    tracker.visit({ kind: 'downloads' });
    tracker.visit({ kind: 'community', page: 'review' });
    tracker.event('Data download clicked');
    tracker.visit({ kind: 'map' }, true);
    expect(bodies()).toHaveLength(1);
  });

  it('counts only allowlisted actions in their own public context', () => {
    const { tracker, bodies } = fixture();
    tracker.visit({ kind: 'downloads' });
    tracker.event('Data download clicked');
    tracker.event('Public contribution sent');
    tracker.visit({ kind: 'contribute', formKind: 'general' });
    tracker.event('Public contribution sent');
    tracker.event('synthetic-private-form-data' as never);
    expect(bodies().map(row => row.name)).toEqual(['pageview', 'Data download clicked', 'pageview', 'Public contribution sent']);
    expect(bodies().every(row => Object.keys(row).sort().join(',') === 'domain,name,referrer,url')).toBe(true);
  });

  it.each([
    { domain: '' }, { domain: 'https://untileverycage.org/private' }, { domain: 'localhost' },
    { origin: 'https://untileverycage.onrender.com' }, { origin: 'http://untileverycage.org' },
    { origin: 'http://127.0.0.1:4193' }, { enabled: false }, { optedOut: () => true },
  ])('makes no requests when disabled or outside the configured production host: %j', options => {
    const { tracker, fetch } = fixture(options);
    tracker.visit({ kind: 'landing' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('honors a privacy preference that changes during a visit', () => {
    let optedOut = false;
    const { tracker, bodies } = fixture({ optedOut: () => optedOut });
    tracker.visit({ kind: 'downloads' });
    optedOut = true;
    tracker.event('Data download clicked');
    expect(bodies()).toHaveLength(1);
  });

  it.each([{ doNotTrack: '1' }, { doNotTrack: 'yes' }, { globalPrivacyControl: true }])('honors browser privacy signals: %j', signals => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 202 }));
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_PLAUSIBLE_DOMAIN', 'untileverycage.org');
    vi.stubGlobal('window', { location: { origin: 'https://untileverycage.org' }, fetch });
    vi.stubGlobal('navigator', signals);
    const stop = startPublicAnalytics();
    try {
      recordPublicPage({ kind: 'landing' });
      expect(fetch).not.toHaveBeenCalled();
    } finally { stop(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });

  it('normalizes www and removes self-referrals, credentials, queries and fragments', () => {
    const { tracker, bodies } = fixture({ origin: 'https://www.untileverycage.org', referrer: 'https://untileverycage.org/?private=secret' });
    tracker.visit({ kind: 'landing' });
    expect(bodies()).toEqual([{ name: 'pageview', domain: 'untileverycage.org', url: 'https://untileverycage.org/' }]);
    const external = fixture({ referrer: 'https://synthetic:password@example.test/private?secret=yes#receipt' });
    external.tracker.visit({ kind: 'landing' });
    expect(external.bodies()[0]?.referrer).toBe('https://example.test/');
    expect(analyticsDomain(' UNTILEVERYCAGE.ORG ')).toBe('untileverycage.org');
  });

  it('ignores malformed referrers and synchronous or asynchronous transport failures', async () => {
    const { tracker, bodies } = fixture({ referrer: 'javascript:synthetic-private-data' });
    tracker.visit({ kind: 'landing' });
    expect(bodies()[0]).not.toHaveProperty('referrer');
    for (const fetch of [vi.fn().mockRejectedValue(new Error('blocked')), vi.fn(() => { throw new Error('unavailable'); })]) {
      const { tracker: broken } = fixture({ fetch });
      expect(() => broken.visit({ kind: 'map' })).not.toThrow();
      await Promise.resolve();
    }
  });
});
