import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Preserve the public CI gate's existing spec and browser coverage. Native
// Playwright shards distribute individual cases across independent runners,
// with one worker per runner to avoid competing software-rendered map frames.
const chromiumSpecs = [
  'shell-routes', 'local-safety', 'private-preview', 'map-unavailable', 'navigation-consolidation',
  'facility-detail-presentation', 'pin-side-preview', 'public-pin-ring', 'viewport-clustering', 'pin-rendering-parity',
  'landing', 'landing-scale-story', 'public-api-help',
  'map-tile-cache', 'public-map-keepalive',
  'language-switch', 'new-languages', 'language-url', 'theme', 'about-tabs',
  'mobile-search-discovery', 'progressive-search', 'retired-search-source',
  'community-pilot', 'reviewed-contributions', 'forum-ui', 'general-posts', 'post-subscriptions',
  'moderator-authorship', 'operator-review-ui', 'operator-read-first',
  'operator-audit-ui', 'community-tools', 'approval-safety', 'mobile-contribution',
].map(name => `**/${name}.spec.ts`);

if (process.env.UEC_REAL_PREVIEW_URL) throw new Error('CI browser checks require the local synthetic server.');

export default defineConfig({
  ...base,
  fullyParallel: true,
  workers: 1,
  reporter: 'line',
  projects: (base.projects ?? [])
    .filter(project => project.name === 'chromium' || project.name === 'webkit')
    .map(project => ({
      ...project,
      testMatch: project.name === 'webkit' ? ['**/mobile-search-discovery.spec.ts'] : chromiumSpecs,
    })),
});
