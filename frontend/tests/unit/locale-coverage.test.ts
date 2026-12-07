import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { catalogIssues, publicMessages, repositoryCoverage } from '../../scripts/locale-coverage.mjs';

const fixtures: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'uec-locale-coverage-'));
  fixtures.push(root);
  const catalogs = join(root, 'src/app/locales');
  mkdirSync(catalogs, { recursive: true });
  writeFileSync(join(catalogs, 'es.ts'), `export const es = { 'Known': 'Conocido' };`);
  for (const locale of ['fr', 'de', 'nl', 'da', 'zh-Hans', 'it', 'pl', 'pt']) writeFileSync(join(catalogs, locale + '.json'), JSON.stringify({ Known: 'Localized' }));
  writeFileSync(join(catalogs, 'pt-PT.json'), '{}');
  writeFileSync(join(root, 'src/app/App.svelte'), `<h1>{tr('Known')}</h1>`);
  return root;
}
afterEach(() => {
  for (const root of fixtures.splice(0)) {
    const resolved = realpathSync(root);
    if (dirname(resolved) !== realpathSync(tmpdir()) || !basename(resolved).startsWith('uec-locale-coverage-')) throw new Error('Unexpected coverage-fixture cleanup target.');
    rmSync(resolved, { recursive: true });
  }
});

describe('public translation coverage gate', () => {
  it('finds literal and conditional messages without treating conditions, comments or source content as interface keys', () => {
    const source = `<script lang="ts">
      const selected = $derived(kind === 'general' ? 'Write a post' : 'Add evidence');
      const ignored = "tr('Not a real call')";
    </script>
    <!-- tr('Not a real template call') -->
    <p>{tr(selected)}</p><p>{tr('Country')}</p>
    <p>{tr(kind === 'bug' ? 'Send report' : 'Send for review')}</p>
    <p>{tr(record.sourceName)}</p>`;
    expect([...publicMessages(source)].sort()).toEqual(['Add evidence', 'Country', 'Send for review', 'Send report', 'Write a post']);
  });
  it('includes translated snippet captions and alt descriptions, without registering image paths or numeric arguments', () => {
    const source = `{#snippet screenshot(src, caption, description, width)}
      <img {src} alt={tr(description)} {width} /><p>{tr(caption)}</p>
    {/snippet}
    {@render screenshot('/example.webp', 'New public caption', 'New image description', 320)}`;
    expect([...publicMessages(source)].sort()).toEqual(['New image description', 'New public caption']);
  });
  it('reads TypeScript conditional source keys and ignores comparison operands', () => {
    expect([...publicMessages(`const label = flag === 'internal' ? 'First' : 'Second'; tr(label);`, 'model.ts')].sort()).toEqual(['First', 'Second']);
  });
  it('fails a newly introduced public message missing from a supported catalog', () => {
    const required = publicMessages(`<h1>{tr('New page title')}</h1>`);
    expect(catalogIssues({ fr: {}, de: { 'New page title': 'Neue Überschrift' } }, required)).toEqual(['fr: missing "New page title"']);
  });
  it('rejects blank translations and missing, renamed or duplicated interpolation fields', () => {
    expect(catalogIssues({ fr: { '{count} records': ' ' } }, ['{count} records'])).toHaveLength(1);
    for (const translated of ['Résultats', '{total} résultats', '{count} {count} résultats']) {
      expect(catalogIssues({ fr: { '{count} records': translated } }, ['{count} records'])).toEqual(['fr: interpolation mismatch for "{count} records"']);
    }
    expect(catalogIssues({ fr: { '{count} records': '{count} résultats' } }, ['{count} records'])).toEqual([]);
  });
  it('requires source-key registration as well as locale parity', () => {
    expect(catalogIssues({ fr: { Existing: 'Existant', Unexpected: 'Inattendu' } }, ['Existing'])).toEqual(['fr: unregistered "Unexpected"']);
  });
  it('fails the repository gate when new public copy was never added to any catalog', () => {
    const root = fixture();
    expect(repositoryCoverage(root).issues).toEqual([]);
    writeFileSync(join(root, 'src/app/App.svelte'), `<h1>{tr('New public title')}</h1>`);
    expect(repositoryCoverage(root).issues).toContain('app/App.svelte: public message is not registered: "New public title"');
  });
  it('keeps private operator copy outside the public scan and rejects unknown regional overrides', () => {
    const root = fixture();
    mkdirSync(join(root, 'src/app/contributions'));
    writeFileSync(join(root, 'src/app/contributions/OperatorReviewPanel.svelte'), `<p>{tr('Private operator message')}</p>`);
    expect(repositoryCoverage(root).issues).toEqual([]);
    writeFileSync(join(root, 'src/app/locales/pt-PT.json'), JSON.stringify({ Unregistered: 'Inválido' }));
    expect(repositoryCoverage(root).issues).toContain('pt-PT: unknown regional key "Unregistered"');
  });
});
