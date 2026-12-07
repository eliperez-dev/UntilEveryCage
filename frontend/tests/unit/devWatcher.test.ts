// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import config from '../../vite.config';

let server: ViteDevServer | undefined;
let fixture: string | undefined;
afterEach(async () => {
  await server?.close();
  if (fixture) await rm(fixture, { recursive: true, force: true });
});

it.runIf(process.platform === 'win32')('ignores generated folders and keeps watching source after rapid directory replacement', async () => {
  if (typeof config !== 'function') throw new Error('Expected configurable Vite setup');
  const settings = await config({ command: 'serve', mode: 'test' });
  fixture = await mkdtemp(join(tmpdir(), 'uec-vite-watch-'));
  const source = join(fixture, 'src', 'replaced');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'before.ts'), 'export const before = true;');
  const generated = ['dist', 'coverage', 'test-results', 'playwright-report', 'blob-report'];
  for (const name of generated) {
    await mkdir(join(fixture, name));
    await writeFile(join(fixture, name, 'generated.txt'), 'generated');
  }

  // Exercise the actual application's watcher options without API/data plugins.
  server = await createServer({
    configFile: false, root: fixture, logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: settings.server?.watch },
  });
  const events: { event: string; path: string }[] = [];
  server.watcher.on('all', (event, path) => events.push({ event, path: resolve(path) }));
  await new Promise<void>(ready => server!.watcher.once('ready', ready));
  // Vite adds several watch roots during startup; wait for the source scan too.
  await expect.poll(() => Object.entries(server!.watcher.getWatched())
    .some(([path, children]) => resolve(path) === resolve(source) && children.includes('before.ts')), { timeout: 7000 }).toBe(true);
  await writeFile(join(source, 'before.ts'), 'export const before = "edited before replacement";');
  await expect.poll(() => events.some(entry => entry.event === 'change' && entry.path === resolve(source, 'before.ts')), { timeout: 7000 }).toBe(true);
  const watched = Object.keys(server.watcher.getWatched()).map(path => resolve(path));
  for (const name of generated) expect(watched).not.toContain(resolve(fixture, name));

  // Build tools and branch switches can replace a folder before the watcher
  // processes its removal. The old Windows native watch then spins forever.
  await rm(source, { recursive: true });
  await mkdir(source);
  const replacement = join(source, 'after.ts');
  await writeFile(replacement, 'export const after = true;');
  await expect.poll(() => events.some(entry => entry.event === 'add' && entry.path === resolve(replacement)), { timeout: 7000 }).toBe(true);
  await writeFile(replacement, 'export const after = "edited after replacement";');
  await expect.poll(() => events.some(entry => entry.event === 'change' && entry.path === resolve(replacement)), { timeout: 7000 }).toBe(true);
}, 30000);
