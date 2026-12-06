import { defineConfig, devices } from '@playwright/test';

const livePreviewUrl = process.env.UEC_REAL_PREVIEW_URL;
const chromiumExecutablePath = process.env.UEC_PLAYWRIGHT_CHROMIUM_PATH;
const firefoxExecutablePath = process.env.UEC_PLAYWRIGHT_FIREFOX_PATH;
const localPort = Number(process.env.UEC_PLAYWRIGHT_PORT ?? '4173');
if (!Number.isInteger(localPort) || localPort < 1024 || localPort > 65535) {
  throw new Error('UEC_PLAYWRIGHT_PORT must be a TCP port between 1024 and 65535.');
}
const localPreviewUrl = `http://127.0.0.1:${localPort}/v2-preview/`;
// Use the real Chromium compositor for WebGL/camera fidelity. The separate
// headless shell stalls native cluster placement under the same gestures.
// Keep the existing assertions and Firefox/WebKit coverage unchanged.
const desktopChromium = { ...devices['Desktop Chrome'], channel: 'chromium', ...(chromiumExecutablePath ? { launchOptions: { executablePath: chromiumExecutablePath } } : {}) };
const desktopFirefox = { ...devices['Desktop Firefox'], ...(firefoxExecutablePath ? { launchOptions: { executablePath: firefoxExecutablePath } } : {}) };

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'line' : 'list',
  timeout: 30_000,
  use: { baseURL: livePreviewUrl ?? localPreviewUrl, trace: 'retain-on-failure' },
  ...(livePreviewUrl ? {} : { webServer: { command: `npm run dev -- --host 127.0.0.1 --port ${localPort} --strictPort`, url: localPreviewUrl, timeout: 30_000, reuseExistingServer: false } }),
  projects: livePreviewUrl ? [
    { name: 'chromium-live-preview', use: desktopChromium },
    ...(firefoxExecutablePath ? [{ name: 'firefox-live-preview', use: desktopFirefox }] : []),
  ] : [
    { name: 'chromium', use: desktopChromium },
    { name: 'firefox', use: desktopFirefox },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
