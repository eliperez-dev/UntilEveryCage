import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const component = readFileSync(resolve(process.cwd(), 'src/design-lab/components/MapSurface.svelte'), 'utf8');
const pinPicker = readFileSync(resolve(process.cwd(), 'src/app/ContributionPinPicker.svelte'), 'utf8');

describe('real private preview map projection', () => {
  it('keeps a rejected candidate envelope visible until an explicit cache-clear retry', () => {
    expect(component).toContain('let candidateValidationFailed = false;');
    expect(component).toContain('if (mode === "candidate-preview" && candidateValidationFailed) return;');
    expect(component).toContain('candidateValidationFailed = false;');
    expect(component).toContain('void loadNativeFeed();');
  });

  it('emits MapLibre workers through Vite worker URLs so sibling worker modules are retained', () => {
    expect(component).toContain('persistentMapWorker.ts?worker&url');
    expect(pinPicker).toContain('persistentMapWorker.ts?worker&url');
  });
});
