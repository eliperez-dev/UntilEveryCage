import type { RouteState } from './routeState';

const endpoint = 'https://plausible.io/api/event';
export type PublicAnalyticsEvent = 'Data download clicked' | 'Public contribution sent';
type PublicPage = '/' | '/map' | '/record' | '/about' | '/data' | '/api' | '/community' | '/community/post' | '/contribute';
type Options = {
  domain: unknown;
  origin: string;
  enabled: boolean;
  referrer?: string;
  fetch: typeof fetch;
  optedOut?: () => boolean;
};

export function analyticsDomain(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const domain = value.trim().toLowerCase();
  return domain.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    ? domain : null;
}

function publicPage(route: RouteState): PublicPage | null {
  switch (route.kind) {
    case 'landing': return '/';
    case 'map': return '/map';
    case 'record': return '/record';
    case 'about': return '/about';
    case 'downloads': return '/data';
    case 'api': return '/api';
    case 'contribute': return !route.formKind || ['facility', 'general', 'evidence'].includes(route.formKind) ? '/contribute' : null;
    case 'community':
      if (route.page === 'hub' || route.page === 'claims') return '/community';
      if (route.page === 'contribution-detail' || route.page === 'claim-detail') return '/community/post';
      if (route.page === 'form' && (!route.formKind || ['facility', 'general', 'evidence'].includes(route.formKind))) return '/contribute';
      return null;
    default: return null;
  }
}

/** Only a website hostname crosses the boundary, never a referring path/query. */
function referringSite(value: string | undefined, domain: string): string | undefined {
  try {
    const url = new URL(value ?? '');
    if (!['https:', 'http:'].includes(url.protocol) || url.hostname.replace(/^www\./, '') === domain.replace(/^www\./, '')) return;
    return `${url.protocol}//${url.hostname}/`;
  } catch { return; }
}

/** Explicit, fixed-schema events. No automatic tracker, raw URL or form capture. */
export function createPublicAnalytics(options: Options) {
  const domain = analyticsDomain(options.domain);
  let allowed = false;
  try {
    const origin = new URL(options.origin);
    allowed = options.enabled && domain !== null && origin.protocol === 'https:'
      && origin.hostname.replace(/^www\./, '') === domain.replace(/^www\./, '');
  } catch { /* Invalid configuration disables optional measurement. */ }
  const referrer = domain ? referringSite(options.referrer, domain) : undefined;
  let currentPage: PublicPage | null = null;
  let lastPageKey: string | null = null;

  function send(name: 'pageview' | PublicAnalyticsEvent, page: PublicPage) {
    try {
      if (!allowed || options.optedOut?.()) return;
      const body = JSON.stringify({ name, domain, url: `https://${domain}${page}`, ...(referrer ? { referrer } : {}) });
      void options.fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'text/plain' }, body,
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true,
      }).catch(() => {});
    } catch { /* Analytics must never delay or interrupt the website. */ }
  }

  return {
    visit(route: RouteState, privatePreview = false) {
      currentPage = privatePreview ? null : publicPage(route);
      if (!currentPage) { lastPageKey = null; return; }
      // IDs distinguish consecutive public pages in memory only. They never
      // enter the transmitted payload, logs or browser storage.
      const pageKey = currentPage + (route.kind === 'record' ? route.facilityId
        : route.kind === 'community' ? route.contributionId ?? route.claimId ?? '' : '');
      if (pageKey === lastPageKey) return;
      lastPageKey = pageKey;
      send('pageview', currentPage);
    },
    event(name: PublicAnalyticsEvent) {
      if (name === 'Data download clicked' && currentPage === '/data') send(name, currentPage);
      if (name === 'Public contribution sent' && currentPage === '/contribute') send(name, currentPage);
    },
  };
}

let active: ReturnType<typeof createPublicAnalytics> | undefined;

export function startPublicAnalytics() {
  const tracker = createPublicAnalytics({
    domain: import.meta.env.VITE_PLAUSIBLE_DOMAIN,
    enabled: import.meta.env.PROD,
    origin: window.location.origin,
    referrer: document.referrer,
    fetch: window.fetch.bind(window),
    optedOut: () => navigator.doNotTrack === '1' || navigator.doNotTrack === 'yes'
      || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true,
  });
  active = tracker;
  return () => { if (active === tracker) active = undefined; };
}

export function recordPublicPage(route: RouteState, privatePreview = false) { active?.visit(route, privatePreview); }
export function recordPublicAction(name: PublicAnalyticsEvent) { active?.event(name); }
