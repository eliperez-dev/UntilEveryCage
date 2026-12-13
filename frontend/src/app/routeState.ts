import { TAXONOMY_PRIMARY_KEYS } from '../domain/taxonomy';
import { parseMapStyle } from '../map/mapStyle';
import { readFsisFilters, writeFsisFilters } from '../features/search/fsisFilters';

export type AboutSection = 'overview' | 'sources' | 'questions' | 'technology' | 'records' | 'contributions' | 'help';
export type AboutTab = 'how-to-use' | 'reports' | 'contribute' | 'faq';
export type ContributionType = 'facility' | 'evidence' | 'general' | 'correction' | 'duplicate' | 'privacy_removal' | 'bug';
export type RouteState =
  | Readonly<{ kind: 'landing' }>
  | Readonly<{ kind: 'map'; releaseId?: string }>
  | Readonly<{ kind: 'database'; releaseId?: string; returnMapHref?: string }>
  | Readonly<{ kind: 'about'; section: AboutSection; tab?: AboutTab; returnMapHref?: string }>
  | Readonly<{ kind: 'downloads'; focusTerms?: true; returnMapHref?: string }>
  | Readonly<{ kind: 'api'; returnMapHref?: string }>
  | Readonly<{ kind: 'contribute'; formKind?: ContributionType; targetRecordId?: string; returnMapHref?: string }>
  | Readonly<{ kind: 'bug-report'; returnMapHref?: string }>
  | Readonly<{ kind: 'secure-inbox' | 'secure-review' }>
  | Readonly<{ kind: 'record'; facilityId: string; profile?: 'official' | 'secondary' | 'community'; releaseId?: string; returnMapHref?: string }>
  | Readonly<{ kind: 'community'; page: 'form' | 'status' | 'email-preferences' | 'hub' | 'contribution-detail' | 'claims' | 'claim-detail' | 'review'; contributionId?: string; formKind?: 'facility' | 'evidence' | 'general' | 'correction' | 'duplicate' | 'privacy_removal'; claimId?: string; targetRecordId?: string; releaseId?: string; returnMapHref?: string }>
  | Readonly<{ kind: 'not-found'; fragment: string }>;

type RoutableState = Exclude<RouteState, { kind: 'not-found' }>;

const releaseIdPattern = /^[A-Za-z0-9._-]{1,160}$/;

function safeNumeric(params: URLSearchParams, key: string, min: number, max: number): string | undefined {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max ? String(value) : undefined;
}

export function mapHrefFromParams(params: URLSearchParams, releaseOverride?: string, selectedOverride?: string): string {
  const safe = new URLSearchParams();
  for (const [key, min, max] of [['lat', -90, 90], ['lon', -180, 180], ['z', 1, 18], ['pitch', 0, 85], ['bearing', -180, 180]] as const) {
    const value = safeNumeric(params, key, min, max);
    if (value !== undefined) safe.set(key, value);
  }
  const basemap = parseMapStyle(params.get('basemap'));
  if (basemap) safe.set('basemap', basemap);
  if (params.get('list') === 'open') safe.set('list', 'open');
  const stateCode = params.get('us_state');
  if (stateCode && /^US-[A-Z]{2}$/.test(stateCode)) safe.set('us_state', stateCode);
  const categories = new Set<string>(TAXONOMY_PRIMARY_KEYS);
  for (const value of new Set(params.getAll('category'))) if (categories.has(value)) safe.append('category', value);
  for (const value of new Set(params.getAll('precision'))) if (['exact', 'source_reported', 'approximate', 'city', 'coarse', 'unmapped'].includes(value)) safe.append('precision', value);
  for (const value of new Set(params.getAll('country').map(value => value.toUpperCase()))) if (/^[A-Z]{2}$/.test(value)) safe.append('country', value);
  for (const value of new Set(params.getAll('source_filter'))) if (/^[A-Za-z0-9._-]{1,160}$/.test(value)) safe.append('source_filter', value);
  for (const value of new Set(params.getAll('activity'))) if (/^[A-Za-z0-9 _.-]{1,240}$/.test(value)) safe.append('activity', value);
  writeFsisFilters(safe, readFsisFilters(params));
  const source = params.get('source');
  if (source && /^[A-Za-z0-9.-]{1,80}$/.test(source)) safe.set('source', source);
  const selected = selectedOverride;
  if (selected && /^[a-z0-9-]{1,80}$/i.test(selected)) safe.set('selected', selected);
  const overlap = params.get('overlap');
  if (!selected && overlap && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(overlap)) safe.set('overlap', overlap);
  const releaseId = releaseOverride ?? params.get('release_id') ?? undefined;
  if (releaseId && releaseIdPattern.test(releaseId)) safe.set('release_id', releaseId);
  return `#/map${safe.size ? `?${safe}` : ''}`;
}

export function safeMapHref(href: string | undefined | null): string | undefined {
  if (!href || !/^#\/map(?:\?.*)?$/.test(href)) return undefined;
  return mapHrefFromParams(new URLSearchParams(href.split('?')[1] ?? ''));
}

export function mapHrefFromHash(hash: string, releaseOverride?: string): string {
  return mapHrefFromParams(new URLSearchParams(hash.split('?')[1] ?? ''), releaseOverride);
}

const legacyLayerCategories = {
  slaughter: 'slaughter',
  processing: 'processing_and_preparation',
  labs: 'research_and_animal_use',
  breeders: 'animal_keeping_and_production',
  dealers: 'other_regulated_premises',
  exhibitors: 'other_regulated_premises',
};

export function legacyMapBookmark({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>): { href: string; query: string } | undefined {
  if (hash || !['/', '/index.html', '/v2-preview/', '/v2-preview/index.html'].includes(pathname)) return;
  const legacy = new URLSearchParams(search);
  const map = new URLSearchParams();

  const lat = safeNumeric(legacy, 'lat', -90, 90);
  const lng = safeNumeric(legacy, 'lng', -Infinity, Infinity);
  const zoom = safeNumeric(legacy, 'zoom', 2, 19);
  if (lat !== undefined && lng !== undefined && zoom !== undefined) {
    const lon = Number(lng);
    map.set('lat', lat);
    map.set('lon', Math.abs(lon) <= 180 ? lng : String(((lon + 180) % 360 + 360) % 360 - 180));
    // MapLibre's world is twice as wide as Leaflet's at the same zoom number.
    map.set('z', String(Number(zoom) - 1));
  }

  const country = legacy.get('country')?.toUpperCase();
  if (country && /^[A-Z]{2}$/.test(country)) map.set('country', country === 'UK' ? 'GB' : country);

  const layers = new Set(legacy.get('layers')?.split(','));
  if (!Object.keys(legacyLayerCategories).every(layer => layers.has(layer))) {
    for (const [layer, category] of Object.entries(legacyLayerCategories)) {
      if (layers.has(layer)) map.append('category', category);
    }
  }

  // V1 shared search text in its URL. Restore it in memory only.
  const searchText = legacy.get('search')?.trim() ?? '';
  const query = searchText.length <= 120 ? searchText : '';
  if (query) map.set('list', 'open');
  if (map.size) return { href: pathname.replace(/index\.html$/, '') + mapHrefFromParams(map), query };
}

export function databaseMapHref(hash: string): string {
  const params = new URLSearchParams(hash.split('?')[1] ?? '');
  const context = safeMapHref(params.get('map'));
  const merged = new URLSearchParams(context?.split('?')[1] ?? '');
  // Explicit bookmark parameters take precedence over nested map context.
  for (const key of new Set(params.keys())) {
    if (key === 'map') continue;
    merged.delete(key);
    for (const value of params.getAll(key)) merged.append(key, value);
  }
  merged.set('list', 'open');
  return mapHrefFromParams(merged);
}

export function canonicalRouteHref(hash: string, allowPrivateDatabase = false): string | undefined {
  const path = (hash.startsWith('#') ? hash.slice(1) : hash).split('?')[0];
  if (path === '/database' && !allowPrivateDatabase) return databaseMapHref(hash);
  if ((path === '/about' || path === '/about/manifesto') && ['records', 'connections'].includes(new URLSearchParams(hash.split('?')[1] ?? '').get('tab') ?? '')) {
    const route = parseRoute(hash);
    if (route.kind === 'about') return serializeRoute(route);
  }
  if (['/faq', '/about/faq', '/about/help', '/about/sources', '/methodology'].includes(path ?? '')) {
    const route = parseRoute(hash);
    if (route.kind === 'about') return serializeRoute(route);
  }
  return undefined;
}

export function parseRoute(hash: string, allowPrivateDatabase = false, allowLocalSecure = false): RouteState {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [pathPart] = raw.split('?');
  const path = pathPart || '/';
  const params = new URLSearchParams(raw.split('?')[1] ?? '');
  const requestedMapHref = params.get('map');
  const returnMapHref = safeMapHref(requestedMapHref);

  if (path === '/') return { kind: 'landing' };
  // Credentials stay in the local fragment, never in a shared route object.
  if (allowLocalSecure && (path === '/secure-inbox' || path === '/secure-review')) return { kind: path.slice(1) as 'secure-inbox' | 'secure-review' };
  if (path === '/map') { const releaseId = params.get('release_id'); return { kind: 'map', ...(releaseId && /^[A-Za-z0-9._-]{1,160}$/.test(releaseId) ? { releaseId } : {}) }; }
  if (path === '/database') {
    if (!allowPrivateDatabase) return parseRoute(databaseMapHref(hash));
    const releaseId = params.get('release_id');
    const validReleaseId = releaseId && /^[A-Za-z0-9._-]{1,160}$/.test(releaseId) ? releaseId : undefined;
    const requestedContext = safeMapHref(requestedMapHref) ?? mapHrefFromHash(hash, validReleaseId);
    const mapContext = mapHrefFromParams(new URLSearchParams(requestedContext.split('?')[1] ?? ''), validReleaseId);
    return { kind: 'database', ...(validReleaseId ? { releaseId: validReleaseId } : {}), returnMapHref: mapContext };
  }
  if (path === '/methodology' || path === '/about/sources') return { kind: 'about', section: 'technology', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/about' || path === '/about/manifesto') {
    const tab = params.get('tab') === 'records' ? 'reports' : params.get('tab') === 'connections' ? 'how-to-use' : params.get('tab');
    return { kind: 'about', section: ['sources', 'questions', 'technology', 'records', 'contributions', 'help'].includes(params.get('section') ?? '') ? params.get('section') as AboutSection : 'overview', ...(tab && ['how-to-use', 'reports', 'contribute', 'faq'].includes(tab) ? { tab: tab as AboutTab } : {}), ...(returnMapHref ? { returnMapHref } : {}) };
  }
  if (path === '/database/downloads') return { kind: 'downloads', ...(params.get('focus') === 'terms' ? { focusTerms: true } : {}), ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/faq') { const section = params.get('section'); return { kind: 'about', section: section && ['technology', 'records', 'contributions', 'help'].includes(section) ? section as AboutSection : 'questions', ...(returnMapHref ? { returnMapHref } : {}) }; }
  if (path === '/about/faq') return { kind: 'about', section: 'records', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/database/api' || path === '/about/api') return { kind: 'api', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/about/help') return { kind: 'about', section: 'help', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/contribute/bug') return { kind: 'bug-report', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/contribute') {
    const targetRecordId = params.get('target');
    const type = params.get('type');
    const formKind = type && ['facility', 'evidence', 'general', 'correction', 'duplicate', 'privacy_removal', 'bug'].includes(type) ? type as ContributionType : undefined;
    return { kind: 'contribute', ...(formKind ? { formKind } : {}), ...(targetRecordId ? { targetRecordId } : {}), ...(returnMapHref ? { returnMapHref } : {}) };
  }
  const contributionPath = path.match(/^\/contribute\/(facility|evidence|general|correction|duplicate|privacy-removal)$/);
  if (contributionPath) {
    const formKind = contributionPath[1] === 'privacy-removal' ? 'privacy_removal' : contributionPath[1] as 'facility' | 'evidence' | 'general' | 'correction' | 'duplicate';
    const targetRecordId = params.get('target');
    return { kind: 'community', page: 'form', formKind, ...(targetRecordId ? { targetRecordId } : {}), ...(returnMapHref ? { returnMapHref } : {}) };
  }
  if (path === '/email-preferences') return {kind:'community',page:'email-preferences'};
  if (path === '/contribution-status') return { kind: 'community', page: 'status', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/community') return { kind: 'community', page: 'hub', ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/community/unreviewed') return { kind: 'community', page: 'claims', ...(returnMapHref ? { returnMapHref } : {}) };
  const contributionMatch = /^\/community\/contributions\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(path);
  if (contributionMatch?.[1]) return { kind: 'community', page: 'contribution-detail', contributionId: contributionMatch[1], ...(returnMapHref ? { returnMapHref } : {}) };
  if (path === '/community/claim') {
    const claimId = params.get('id');
    const releaseId = params.get('release_id');
    if (claimId && /^[a-zA-Z0-9-]{1,80}$/.test(claimId) && releaseId && /^[A-Za-z0-9._-]{1,160}$/.test(releaseId)) return { kind: 'community', page: 'claim-detail', claimId, releaseId, ...(returnMapHref ? { returnMapHref } : {}) };
  }
  if (path === '/contribution-review') return { kind: 'community', page: 'review', ...(returnMapHref ? { returnMapHref } : {}) };

  // Keep old shared links working while the public route changes to /records/:id.
  const recordMatch = /^\/(?:records|locations)\/([a-z0-9-]+)$/.exec(path);
  if (recordMatch?.[1]) {
    const profile = params.get('profile'); const releaseId = params.get('release_id');
    const validReleaseId = releaseId && /^[A-Za-z0-9._-]{1,160}$/.test(releaseId) ? releaseId : undefined;
    const mapContext = returnMapHref
      ? mapHrefFromParams(new URLSearchParams(returnMapHref.split('?')[1] ?? ''), validReleaseId)
      : mapHrefFromParams(new URLSearchParams(), validReleaseId);
    return { kind: 'record', facilityId: recordMatch[1], ...(profile && ['official','secondary','community'].includes(profile) ? { profile: profile as 'official' | 'secondary' | 'community' } : {}), ...(validReleaseId ? { releaseId: validReleaseId } : {}), returnMapHref: mapContext };
  }

  return { kind: 'not-found', fragment: raw };
}

export function serializeRoute(route: RoutableState): string {
  if (route.kind === 'landing') return '#/';
  if (route.kind === 'secure-inbox' || route.kind === 'secure-review') return `#/${route.kind}`;
  if (route.kind === 'map') return `#/map${route.releaseId ? `?release_id=${encodeURIComponent(route.releaseId)}` : ''}`;
  if (route.kind === 'database') { const params = new URLSearchParams({ ...(route.releaseId ? { release_id: route.releaseId } : {}), ...(route.returnMapHref ? { map: route.returnMapHref } : {}) }); return `#/database${params.size ? `?${params}` : ''}`; }
  if (route.kind === 'about') { const params = new URLSearchParams({ ...(route.section !== 'overview' ? { section: route.section } : {}), ...(route.tab ? { tab: route.tab } : {}), ...(route.returnMapHref ? { map: route.returnMapHref } : {}) }); return `#/about${params.size ? `?${params}` : ''}`; }
  if (route.kind === 'downloads') {
    const params = new URLSearchParams({ ...(route.focusTerms ? { focus: 'terms' } : {}), ...(route.returnMapHref ? { map: route.returnMapHref } : {}) });
    return `#/database/downloads${params.size ? `?${params}` : ''}`;
  }
  if (route.kind === 'api') return `#/database/api${route.returnMapHref ? `?map=${encodeURIComponent(route.returnMapHref)}` : ''}`;
  if (route.kind === 'contribute') return `#/contribute${route.formKind || route.targetRecordId || route.returnMapHref ? `?${new URLSearchParams({ ...(route.formKind ? { type: route.formKind } : {}), ...(route.targetRecordId ? { target: route.targetRecordId } : {}), ...(route.returnMapHref ? { map: route.returnMapHref } : {}) })}` : ''}`;
  if (route.kind === 'bug-report') return `#/contribute/bug${route.returnMapHref ? `?map=${encodeURIComponent(route.returnMapHref)}` : ''}`;
  if (route.kind === 'community') {
    const context = route.returnMapHref ? `map=${encodeURIComponent(route.returnMapHref)}` : '';
    if (route.page === 'form') {
      const path = route.formKind === 'privacy_removal' ? 'privacy-removal' : route.formKind ?? 'facility';
      const params = new URLSearchParams({ ...(route.targetRecordId ? { target: route.targetRecordId } : {}), ...(route.returnMapHref ? { map: route.returnMapHref } : {}) });
      return `#/contribute/${path}${params.size ? `?${params}` : ''}`;
    }
    if (route.page === 'email-preferences') return '#/email-preferences';
    if (route.page === 'status') return `#/contribution-status${context ? `?${context}` : ''}`;
    if (route.page === 'hub') return `#/community${context ? `?${context}` : ''}`;
    if (route.page === 'claims') return `#/community/unreviewed${context ? `?${context}` : ''}`;
    if (route.page === 'contribution-detail') return `#/community/contributions/${encodeURIComponent(route.contributionId ?? '')}${context ? `?${context}` : ''}`;
    if (route.page === 'claim-detail') return `#/community/claim?id=${encodeURIComponent(route.claimId ?? '')}${route.releaseId ? `&release_id=${encodeURIComponent(route.releaseId)}` : ''}${context ? `&${context}` : ''}`;
    return `#/contribution-review${context ? `?${context}` : ''}`;
  }
  if (route.kind === 'record') { const params = new URLSearchParams({ ...(route.profile ? { profile: route.profile } : {}), ...(route.releaseId ? { release_id: route.releaseId } : {}), ...(route.returnMapHref ? { map: route.returnMapHref } : {}) }); return `#/records/${encodeURIComponent(route.facilityId)}${params.size ? `?${params}` : ''}`; }
  return '#/map';
}
