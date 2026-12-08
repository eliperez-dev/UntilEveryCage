import { describe, expect, it } from 'vitest';
import { es } from '../../src/app/locales/es';
import fr from '../../src/app/locales/fr.json';
import de from '../../src/app/locales/de.json';
import nl from '../../src/app/locales/nl.json';
import da from '../../src/app/locales/da.json';
import italian from '../../src/app/locales/it.json';
import pl from '../../src/app/locales/pl.json';
import pt from '../../src/app/locales/pt.json';
import ptPT from '../../src/app/locales/pt-PT.json';
import zhHans from '../../src/app/locales/zh-Hans.json';
import { FACILITY_NARRATIVES, facilityBiography } from '../../src/features/locations/facilityBiography';
import { SLAUGHTER_SPECIES_PRACTICES } from '../../src/features/locations/facilityNarrativeFood';
import type { Location } from '../../src/domain/location';

const catalogs: Record<string, Record<string, string>> = { es, fr, de, nl, da, it: italian, pl, pt, 'pt-PT': { ...pt, ...ptPT }, 'zh-Hans': zhHans };
const placeholders = (text: string) => text.match(/\{[^{}]+\}/g)?.sort() ?? [];

describe('rich biography translations', () => {
  it('registers every selectable narrative, practice and reference in every supported language', () => {
    const messages = new Set<string>(['Biography sources']);
    for (const entry of [...Object.values(FACILITY_NARRATIVES), ...Object.values(SLAUGHTER_SPECIES_PRACTICES)]) {
      if ('narratives' in entry) for (const text of entry.narratives) if (text) messages.add(text);
      for (const text of entry.practices) if (text) messages.add(text);
      for (const reference of entry.references) messages.add(reference.label);
    }
    for (const [locale, catalog] of Object.entries(catalogs)) for (const message of messages) {
      expect(catalog[message]?.trim(), `${locale}: ${message}`).toBeTruthy();
      expect(placeholders(catalog[message]!), `${locale}: ${message}`).toEqual(placeholders(message));
    }
  });

  it('registers the interpolated detail sentences and source labels used by rich records', () => {
    const messages = new Set<string>();
    const base: Location = { id: 'synthetic-bio', name: 'Synthetic name', category: 'slaughter', region: 'Synthetic region',
      lat: null, lon: null, observed: 'unknown', source: 'Synthetic source', sourceId: 'us.fsis', sourceFacts: {
        alternateNames: ['Synthetic alias', 'Another synthetic alias'], grantDate: '2025-01-01', speciesSlaughtered: { pigs: true },
        derivedSourceVolumeRanges: [{ ordinalCode: 'synthetic', lower: 1000, upper: 10000, bounds: 'inclusive_lower_exclusive_upper', unit: 'head',
          period: 'trailing_360_days', methodVersion: 'fsis-mpi-volume-codebook-2026-03-24-v1', sourceCodebookUrl: 'https://example.test/codebook', verificationState: 'source_codebook_verified' }],
      } };
    facilityBiography(base, text => { if (text) messages.add(text); return text; });
    for (const message of messages) for (const [locale, catalog] of Object.entries(catalogs)) {
      expect(catalog[message]?.trim(), `${locale}: ${message}`).toBeTruthy();
      expect(placeholders(catalog[message]!), `${locale}: ${message}`).toEqual(placeholders(message));
    }
  });
});
