// @vitest-environment node
import { resolve } from 'node:path';
import { resolveConfig } from 'vite';
import { expect, it } from 'vitest';

it('builds V2 into its own output directory', async () => {
  const config = await resolveConfig({}, 'build');
  expect(resolve(config.root, config.build.outDir)).toBe(resolve('dist'));
});
