import type { Plugin } from 'vite';

/** Public asset names only, used to refresh a failed module cache before one reload. */
export function mapRecoveryAssets(): Plugin {
  return {
    name: 'map-recovery-assets',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(output => output.type === 'chunk');
      const map = chunks.find(chunk => chunk.facadeModuleId?.replaceAll('\\', '/').endsWith('/src/design-lab/DesignLab.svelte'));
      const entry = chunks.find(chunk => chunk.isEntry && chunk.name === 'index');
      if (!map || !entry) this.error('Public map recovery entries are missing');
      const files = new Set<string>();
      const visit = (name: string) => {
        if (files.has(name)) return;
        const output = bundle[name];
        if (output?.type !== 'chunk') return;
        files.add(name);
        output.imports.forEach(visit);
      };
      visit(map.fileName);
      for (const output of Object.values(bundle)) {
        if (output.type === 'asset' && /^assets\/DesignLab-[\w-]+\.css$/.test(output.fileName)) files.add(output.fileName);
      }
      if (files.size > 16) this.error('Public map recovery asset budget exceeded');
      this.emitFile({ type: 'asset', fileName: 'map-recovery.json', source: JSON.stringify({ entry: entry.fileName, files: [...files] }) });
    },
  };
}
