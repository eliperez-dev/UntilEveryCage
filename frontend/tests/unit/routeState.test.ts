import { describe, expect, it } from 'vitest';
import { canonicalRouteHref, databaseMapHref, legacyMapBookmark, mapHrefFromHash, mapHrefFromParams, parseRoute, safeMapHref, serializeRoute } from '../../src/app/routeState';

describe('routeState', () => {
  it('exposes local secure routes only under the explicit development gate without retaining credentials', () => {
    const fragment = '#/secure-inbox?case_id=18c6ef3a-28cd-4c8e-a9bb-3951f45f210d&access_secret=' + '2'.repeat(64);
    expect(parseRoute(fragment).kind).toBe('not-found');
    expect(parseRoute(fragment, false, true)).toEqual({ kind: 'secure-inbox' });
    expect(parseRoute('#/secure-review', false, true)).toEqual({ kind: 'secure-review' });
    expect(serializeRoute({ kind: 'secure-inbox' })).toBe('#/secure-inbox');
    expect(mapHrefFromHash(fragment)).toBe('#/map');
  });
  it('opens the separate landing at root and preserves explicit map release links', () => {
    expect(parseRoute('')).toEqual({ kind: 'landing' });
    expect(parseRoute('#')).toEqual({ kind: 'landing' });
    expect(parseRoute('#/')).toEqual({ kind: 'landing' });
    expect(serializeRoute({ kind: 'landing' })).toBe('#/');
    expect(parseRoute('#/map')).toEqual({ kind: 'map' });
    expect(parseRoute('#/map?release_id=release-2026-10')).toEqual({ kind: 'map', releaseId: 'release-2026-10' });
    expect(serializeRoute({ kind: 'map', releaseId: 'release-2026-10' })).toBe('#/map?release_id=release-2026-10');
  });

  it('translates V1 map bookmarks without putting their search text in the new URL', () => {
    const bookmark = (path: string) => legacyMapBookmark(new URL(path, 'https://example.test'));
    const allLayers = 'slaughter,processing,labs,breeders,dealers,exhibitors';
    expect(bookmark(`/?lat=40.7128&lng=-74.006&zoom=12&country=all&state=all&layers=${allLayers}`))
      .toEqual({ href: '/#/map?lat=40.7128&lon=-74.006&z=11', query: '' });
    expect(bookmark('/index.html?lat=50&lng=359&zoom=19&country=UK&layers=dealers,exhibitors,slaughter&search=Example+Farm'))
      .toEqual({ href: '/#/map?lat=50&lon=-1&z=18&list=open&category=slaughter&category=other_regulated_premises&country=GB', query: 'Example Farm' });
    expect(bookmark('/?lat=200&lng=bad&zoom=12&country=CA'))
      .toEqual({ href: '/#/map?country=CA', query: '' });
    expect(bookmark('/?utm_source=example')).toBeUndefined();
    expect(bookmark('/?lat=50&lng=-1&zoom=12#/about')).toBeUndefined();
    expect(bookmark('/about.html?lat=50&lng=-1&zoom=12')).toBeUndefined();
  });

  it('redirects old database bookmarks into map search while preserving safe context', () => {
    expect(parseRoute('#/database')).toEqual({ kind: 'map' });
    expect(canonicalRouteHref('#/database')).toBe('#/map?list=open');
    const oldLink = '#/database?lat=44.5&lon=8.1&z=5&basemap=satellite&release_id=r-2026-10&selected=stale&category=slaughter&country=es&precision=unmapped&source_filter=es.rgseaa&q=private&extra=unsafe';
    expect(databaseMapHref(oldLink)).toBe('#/map?lat=44.5&lon=8.1&z=5&basemap=satellite&list=open&category=slaughter&precision=unmapped&country=ES&source_filter=es.rgseaa&release_id=r-2026-10');
    expect(parseRoute(oldLink)).toEqual({ kind: 'map', releaseId: 'r-2026-10' });
    expect(databaseMapHref('#/database?map=' + encodeURIComponent('#/map?lat=38&lon=-96&z=4&country=US&release_id=nested') + '&country=ES&release_id=explicit')).toBe('#/map?lat=38&lon=-96&z=4&list=open&country=ES&release_id=explicit');
  });

  it('keeps explicitly enabled private database research separate from public aliases', () => {
    const link = '#/database?f1a=field&source=us.fsis';
    expect(parseRoute(link, true)).toEqual({ kind: 'database', returnMapHref: '#/map?source=us.fsis' });
    expect(canonicalRouteHref(link, true)).toBeUndefined();
    expect(canonicalRouteHref(link)).toBe('#/map?list=open&source=us.fsis');
  });

  it('opens legacy About and FAQ URLs in the matching section and preserves safe map context', () => {
    expect(parseRoute('#/about')).toEqual({ kind: 'about', section: 'overview' });
    expect(parseRoute('#/about/manifesto')).toEqual({ kind: 'about', section: 'overview' });
    expect(serializeRoute(parseRoute('#/about/manifesto') as { kind: 'about'; section: 'overview' })).toBe('#/about');
    expect(parseRoute('#/about?section=sources')).toEqual({ kind: 'about', section: 'sources' });
    expect(parseRoute('#/about/sources')).toEqual({ kind: 'about', section: 'technology' });
    expect(parseRoute('#/faq?section=contributions')).toEqual({ kind: 'about', section: 'contributions' });
    expect(canonicalRouteHref('#/faq')).toBe('#/about?section=questions');
    expect(canonicalRouteHref('#/about/faq')).toBe('#/about?section=records');
    expect(canonicalRouteHref('#/methodology')).toBe('#/about?section=technology');
    expect(canonicalRouteHref('#/about/help?map=' + encodeURIComponent('#/map?country=ES&release_id=synthetic&q=private'))).toBe('#/about?section=help&map=' + encodeURIComponent('#/map?country=ES&release_id=synthetic'));
    for (const section of ['questions', 'technology', 'records', 'contributions', 'help'] as const) {
      const route = { kind: 'about' as const, section, returnMapHref: '#/map?country=ES' };
      expect(parseRoute(serializeRoute(route))).toEqual(route);
    }
  });

  it('shares About tabs without repurposing legacy sections or retaining unsafe context', () => {
    for (const tab of ['how-to-use', 'reports', 'contribute', 'faq'] as const) {
      const route = { kind: 'about' as const, section: 'overview' as const, tab, returnMapHref: '#/map?country=FR&release_id=synthetic' };
      expect(parseRoute(serializeRoute(route))).toEqual(route);
    }
    expect(parseRoute('#/about?tab=unknown')).toEqual({ kind: 'about', section: 'overview' });
    expect(canonicalRouteHref('#/about?tab=connections&map=' + encodeURIComponent('#/map?country=FR'))).toBe('#/about?tab=how-to-use&map=' + encodeURIComponent('#/map?country=FR'));
    expect(parseRoute('#/about?tab=records&section=help&map=' + encodeURIComponent('#/map?country=FR&q=private'))).toEqual({ kind: 'about', section: 'help', tab: 'reports', returnMapHref: '#/map?country=FR' });
    expect(canonicalRouteHref('#/about?tab=records&map=' + encodeURIComponent('#/map?country=FR&q=private'))).toBe('#/about?tab=reports&map=' + encodeURIComponent('#/map?country=FR'));
    expect(canonicalRouteHref('#/about/manifesto?tab=records')).toBe('#/about?tab=reports');
    expect(canonicalRouteHref('#/about?section=records')).toBeUndefined();
    expect(parseRoute('#/about?section=records')).toEqual({ kind: 'about', section: 'records' });
  });

  it('preserves only validated map context when returning from Database or other routes', () => {
    const context = new URLSearchParams('lat=44.5&lon=8.1&z=5&pitch=32&bearing=-12&basemap=satellite&list=open&release_id=release-2026-10&q=private%20search&scenario=default&f1a=field&extra=unsafe');
    context.set('selected', 'stale-record');
    expect(mapHrefFromParams(context)).toBe('#/map?lat=44.5&lon=8.1&z=5&pitch=32&bearing=-12&basemap=satellite&list=open&release_id=release-2026-10');
    expect(mapHrefFromParams(context, 'release-2026-10', 'target-record')).toBe('#/map?lat=44.5&lon=8.1&z=5&pitch=32&bearing=-12&basemap=satellite&list=open&selected=target-record&release_id=release-2026-10');
    expect(mapHrefFromHash('#/database?lat=44.5&lon=8.1&z=5&pitch=32&bearing=-12&basemap=satellite&list=open&release_id=release-2026-10&q=private&extra=unsafe')).toBe('#/map?lat=44.5&lon=8.1&z=5&pitch=32&bearing=-12&basemap=satellite&list=open&release_id=release-2026-10');
    expect(mapHrefFromHash('#/database?lat=100&lon=181&z=99&pitch=90&bearing=181&list=closed&release_id=bad/value')).toBe('#/map');
    expect(safeMapHref('#/map?lat=44.5&lon=8.1&q=private&f1a=field')).toBe('#/map?lat=44.5&lon=8.1');
    expect(safeMapHref('#/database?lat=44.5')).toBeUndefined();
    expect(safeMapHref('#/map?overlap=550e8400-e29b-41d4-a716-446655440000')).toBe('#/map?overlap=550e8400-e29b-41d4-a716-446655440000');
    expect(safeMapHref('#/map?overlap=arbitrary-text')).toBe('#/map');
  });

  it('keeps API and downloads aliases with map context', () => {
    for (const kind of ['api', 'downloads'] as const) {
      const route = { kind, returnMapHref: '#/map?lat=44.5&lon=8.1' };
      expect(parseRoute(serializeRoute(route))).toEqual(route);
    }
  });

  it('retains the old API URL and uses the Database destination for new links', () => {
    expect(parseRoute('#/about/api')).toEqual({ kind: 'api' });
    expect(parseRoute('#/database/api')).toEqual({ kind: 'api' });
    expect(serializeRoute({ kind: 'api' })).toBe('#/database/api');
    expect(parseRoute('#/database/downloads')).toEqual({ kind: 'downloads' });
  });

  it('parses the contribution hub, form subroutes, and bug route', () => {
    expect(parseRoute('#/contribute?target=synthetic-record')).toEqual({ kind: 'contribute', targetRecordId: 'synthetic-record' });
    expect(parseRoute('#/contribute/facility')).toEqual({ kind: 'community', page: 'form', formKind: 'facility' });
    expect(parseRoute('#/contribute/evidence?target=synthetic-record&map=%23%2Fmap%3Flat%3D44.5%26lon%3D8.1%26q%3Dprivate')).toEqual({ kind: 'community', page: 'form', formKind: 'evidence', targetRecordId: 'synthetic-record', returnMapHref: '#/map?lat=44.5&lon=8.1' });
    expect(parseRoute('#/contribute/evidence?target=4c4708fa-cdde-51dd-b7b9-30c907f7acce')).toMatchObject({ kind: 'community', page: 'form', formKind: 'evidence', targetRecordId: '4c4708fa-cdde-51dd-b7b9-30c907f7acce' });
    expect(parseRoute('#/contribute/privacy-removal')).toEqual({ kind: 'community', page: 'form', formKind: 'privacy_removal' });
    expect(parseRoute('#/contribute/bug')).toEqual({ kind: 'bug-report' });
    expect(serializeRoute({ kind: 'community', page: 'form', formKind: 'evidence', targetRecordId: 'synthetic-record' })).toBe('#/contribute/evidence?target=synthetic-record');
  });

  it('keeps all five contribution task routes addressable', () => {
    const paths = [
      ['facility', 'facility'], ['evidence', 'evidence'], ['correction', 'correction'],
      ['duplicate', 'duplicate'], ['privacy_removal', 'privacy-removal'],
    ] as const;
    for (const [formKind, path] of paths) {
      const route = { kind: 'community', page: 'form', formKind } as const;
      expect(parseRoute(`#/contribute/${path}`)).toEqual(route);
      expect(serializeRoute(route)).toBe(`#/contribute/${path}`);
    }
  });

  it('round-trips all selector types with record and map context, retaining old aliases', () => {
    for (const formKind of ['facility', 'evidence', 'correction', 'duplicate', 'privacy_removal', 'bug'] as const) {
      const route = { kind: 'contribute' as const, formKind, targetRecordId: 'synthetic-record', returnMapHref: '#/map?lat=44.5&lon=8.1' };
      expect(parseRoute(serializeRoute(route))).toEqual(route);
    }
    expect(parseRoute('#/contribute?type=unsupported')).toEqual({ kind: 'contribute' });
  });

  it('keeps receipt, review, and published community pages addressable', () => {
    expect(parseRoute('#/contribution-status')).toEqual({ kind: 'community', page: 'status' });
    expect(parseRoute('#/community')).toEqual({ kind: 'community', page: 'hub' });
    const claimRoute = { kind: 'community' as const, page: 'claim-detail' as const, claimId: 'synthetic-claim', releaseId: 'synthetic-release' };
    const link = '#/community/claim?id=synthetic-claim&release_id=synthetic-release';
    expect(parseRoute(link)).toEqual(claimRoute);
    expect(serializeRoute(claimRoute)).toBe(link);
    expect(parseRoute('#/contribution-review')).toEqual({ kind: 'community', page: 'review' });
  });

  it('round-trips a public claim link with its explicit release context', () => {
    const route = { kind: 'community' as const, page: 'claim-detail' as const, claimId: 'claim-42', releaseId: 'release-2026-10', returnMapHref: '#/map?lat=44.5&lon=8.1' };
    const serialized = serializeRoute(route);
    expect(serialized).toContain('release_id=release-2026-10');
    expect(parseRoute(serialized)).toEqual(route);
  });

  it('preserves record links and rejects unsupported paths', () => {
    expect(parseRoute('#/records/syn-north-star?source=shared')).toEqual({ kind: 'record', facilityId: 'syn-north-star', returnMapHref: '#/map' });
    expect(parseRoute('#/locations/syn-river-meadow')).toEqual({ kind: 'record', facilityId: 'syn-river-meadow', returnMapHref: '#/map' });
    expect(parseRoute('#/search?q=eggs')).toEqual({ kind: 'not-found', fragment: '/search?q=eggs' });
  });

  it('round-trips a public record snapshot with profile and release membership', () => {
    const route = { kind: 'record' as const, facilityId: '18c6ef3a-28cd-4c8e-a9bb-3951f45f210d', profile: 'community' as const, releaseId: 'synthetic-release', returnMapHref: '#/map?release_id=synthetic-release' };
    expect(parseRoute(serializeRoute(route))).toEqual(route);
    expect(parseRoute('#/records/synthetic?profile=private&release_id=bad/value')).toEqual({kind:'record',facilityId:'synthetic',returnMapHref:'#/map'});
  });

  it('keeps legacy location routes and hash fallback below a preview base path', () => {
    expect(parseRoute('#/locations/syn-river-meadow')).toEqual({ kind: 'record', facilityId: 'syn-river-meadow', returnMapHref: '#/map' });
    const previewUrl = new URL('https://example.test/v2-preview/#/records/syn-north-star');
    expect(parseRoute(previewUrl.hash)).toEqual({ kind: 'record', facilityId: 'syn-north-star', returnMapHref: '#/map' });
  });

  it('rejects malformed public claim links and does not guess unsupported paths', () => {
    expect(parseRoute('#/community/claim?id=')).toEqual({ kind: 'not-found', fragment: '/community/claim?id=' });
    expect(parseRoute('#/community/claim?id=synthetic-claim')).toEqual({ kind: 'not-found', fragment: '/community/claim?id=synthetic-claim' });
    expect(parseRoute('#/community/claim?id=synthetic-claim&release_id=unsafe%2Fvalue')).toEqual({ kind: 'not-found', fragment: '/community/claim?id=synthetic-claim&release_id=unsafe%2Fvalue' });
    expect(parseRoute('#/search?q=eggs')).toEqual({ kind: 'not-found', fragment: '/search?q=eggs' });
  });
});

it('routes general discussions and email preference fragments without treating credentials as map context',()=>{
 expect(parseRoute('#/contribute?type=general')).toMatchObject({kind:'contribute',formKind:'general'});
 expect(parseRoute('#/contribute/general')).toMatchObject({kind:'community',page:'form',formKind:'general'});
 expect(parseRoute('#/email-preferences?submission_id=synthetic&token=private')).toEqual({kind:'community',page:'email-preferences'});
});
