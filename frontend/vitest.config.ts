import { defineConfig } from 'vitest/config';

// Keep framework-independent tests separate from the app's Svelte transforms.
// Vitest and the app share the patched Vite 6 runtime.
export default defineConfig({
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'] },
});
