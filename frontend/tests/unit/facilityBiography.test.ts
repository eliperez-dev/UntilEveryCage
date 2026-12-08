import { describe, expect, it } from 'vitest';
import type { PublicAphisReportLink, PublicGraphConnection } from '../../src/api/publicGraphSchema';
import type { DerivedSourceVolumeRange, Location } from '../../src/domain/location';
import type { TaxonomyAssignment, TaxonomyClassification, TaxonomyPrimaryKey } from '../../src/domain/taxonomy';
import { CLASSIFICATION_EXPLANATIONS, classificationExplanation } from '../../src/features/locations/classificationExplanation';
import { FACILITY_NARRATIVES, facilityBiography } from '../../src/features/locations/facilityBiography';
import { SLAUGHTER_SPECIES_PRACTICES } from '../../src/features/locations/facilityNarrativeFood';

const record = (values: Partial<Location> = {}): Location => ({
  id: 'synthetic-facility', name: 'Synthetic establishment', region: 'Synthetic region', category: 'slaughter',
  lat: null, lon: null, observed: 'unknown', source: 'Synthetic register', ...values,
});
const taxonomy = (categories: readonly TaxonomyPrimaryKey[], leaves: string[] = [], assignments: TaxonomyAssignment[] = []): TaxonomyClassification => ({
  displayCategory: categories[0] ?? 'unclassified', primaryCategories: categories, taxonomyVersion: 'uec-taxonomy-v1',
  leafActivities: leaves.map(key => ({ key, label: key })), assignments,
});
const assignment = (leafKey: string, values: Partial<TaxonomyAssignment> = {}): TaxonomyAssignment => ({
  primaryKey: 'processing_and_preparation', leafKey, leafLabel: leafKey, sourceCodeReference: null, sourceLabelReference: null,
  sourceCode: null, sourceLabel: null, method: 'direct', status: 'mapped', taxonomyVersion: 'uec-taxonomy-v1',
  crosswalkVersion: null, rulesetVersion: null, observationId: null, sourceRecordId: null, artifactId: null, ...values,
});
const volume = (values: Partial<DerivedSourceVolumeRange> = {}): DerivedSourceVolumeRange => ({
  ordinalCode: 'synthetic-band', lower: 100, upper: 200, bounds: 'inclusive_lower_exclusive_upper', unit: 'head',
  period: 'trailing_360_days', methodVersion: 'fsis-mpi-volume-codebook-2026-03-24-v1',
  sourceCodebookUrl: 'https://example.test/codebook', verificationState: 'source_codebook_verified', ...values,
});
const operator = (values: Partial<PublicGraphConnection> = {}): PublicGraphConnection => ({
  connection_edge_id: 'synthetic-edge',
  from: { entity_id: 'synthetic-organization', entity_type: 'organization', source_id: 'synthetic.source', identifier_type: 'business', source_identifier: 'entity:synthetic-organization', display_name: 'Synthetic operator' },
  to: { entity_id: 'synthetic-facility', entity_type: 'facility', source_id: 'synthetic.source', identifier_type: 'establishment', source_identifier: 'entity:synthetic-facility' },
  relationship_type: 'operator', connection_type: 'exact', confidence: 1, confidence_band: 'exact', match_method: 'source_assertion',
  signals: {}, contradictions: [], provenance: { source_ids: ['synthetic.source'], observed_at: '2026-01-01T00:00:00Z', release_id: 'synthetic-release' },
  source_references: [{ source_id: 'synthetic.source' }], observed_at: '2026-01-01T00:00:00Z', computed_at: '2026-01-01T00:00:00Z',
  ruleset: 'synthetic-rule', conflicting: false, publication_warning: 'Synthetic source assertion', disclaimer: 'Synthetic fixture', ...values,
});
const annual = (year = '2025'): PublicAphisReportLink => ({
  reference_id: `synthetic-${year}`, source_id: 'us.aphis.annual-reports', evidence_type: 'annual_reports', event_date: null,
  event_period: year, source_url: 'https://direct.aphis.usda.gov/awa/research-facility-report/annual-summary',
  report_url: 'https://www.aphis.usda.gov/sites/default/files/synthetic-report.pdf', column_e_url: null,
  reference_origin: 'release_approved_evidence', match_method: 'exact_source_identifier',
});
const inspection = (date: string): PublicAphisReportLink => ({
  reference_id: `synthetic-${date}`, source_id: 'us.inspections', evidence_type: 'inspections', event_date: date, event_period: null,
  source_url: 'https://direct.aphis.usda.gov/awa/search/inspection-reports', report_url: null, column_e_url: null,
  reference_origin: 'release_approved_evidence', match_method: 'exact_source_identifier',
});

describe('full-page facility biographies', () => {
  it('keeps source wording in popups while using plain facility wording in record biographies', () => {
    const input = record({ sourceId: 'us.fsis', sourceFacts: { speciesSlaughtered: { pigs: true }, processingActivities: { pork_processing: true } } });
    const result = facilityBiography(input);
    expect(classificationExplanation(input).text).toContain('The source lists slaughter of pigs and processing of pork.');
    expect(result.shortBio).toContain('slaughters pigs and processes pork.');
    expect(result.shortBio).not.toContain('The source');
    expect(result.narrative.length).toBeGreaterThan(0);
    expect(result.practice.length).toBeGreaterThan(0);
    expect(result.narrative).not.toBe(result.practice);
    expect(result.details).not.toContain('The source lists slaughter');
  });

  it('covers every established definition with at least three narratives and three practices except unclassified', () => {
    expect(Object.keys(FACILITY_NARRATIVES).sort()).toEqual(Object.keys(CLASSIFICATION_EXPLANATIONS).sort());
    for (const [key, entry] of Object.entries(FACILITY_NARRATIVES)) {
      expect(entry.narratives.length).toBeGreaterThanOrEqual(3);
      expect(entry.practices).toHaveLength(3);
      if (key === 'unclassified') continue;
      expect(new Set(entry.narratives).size, key).toBe(entry.narratives.length);
      expect(new Set(entry.practices).size, key).toBe(3);
      expect(entry.narratives.every(text => text.trim().length > 0), key).toBe(true);
      expect(entry.practices.every(text => text.trim().length > 0), key).toBe(true);
      expect(entry.references.length, key).toBeGreaterThan(0);
    }
  });

  it('makes every configured wording variant reachable and stable between visits', () => {
    const variants = Array.from({ length: 50 }, (_, id) => facilityBiography(record({ id: `synthetic-${id}` })));
    expect(new Set(variants.map(item => item.narrative)).size).toBe(FACILITY_NARRATIVES.slaughter?.narratives.length);
    expect(new Set(variants.map(item => item.practice)).size).toBe(3);
    expect(facilityBiography(record({ id: 'synthetic-17' }))).toEqual(variants[17]);
  });

  it('does not invent an industry or practice for an unclassified record', () => {
    const result = facilityBiography(record({ category: 'unclassified' }));
    expect(result.narrative).toBe('');
    expect(result.practice).toBe('');
    expect(result.details).toBe('');
  });

  it('does not repeat a broad slaughter activity already explained by its species-specific short bio', () => {
    const input = record({ taxonomy: taxonomy(['slaughter'], ['slaughter']), sourceFacts: { speciesSlaughtered: { pigs: true } } });
    const result = facilityBiography(input);
    expect(result.shortBio).toContain('Livestock slaughter');
    expect(result.details).not.toMatch(/slaughter/i);
  });

  it('uses general slaughter practices for ratites instead of chicken waterbath or gas methods', () => {
    for (let index = 0; index < 20; index += 1) {
      const input = record({ id: `synthetic-ratite-${index}`, sourceFacts: { speciesSlaughtered: { ratite_slaughter: true } } });
      const result = facilityBiography(input);
      expect(result.shortBio).toContain('slaughters ratites.');
      expect(FACILITY_NARRATIVES.slaughter?.practices).toContain(result.practice);
      expect(result.practice).not.toMatch(/waterbath|gas systems/);
    }
  });

  it('retains an affirmative cutting activity when product flags determine the short bio', () => {
    const input = record({ category: 'processing_and_preparation', sourceFacts: {
      processingActivities: { poultry_processing: true, meat_cutting: 'Yes' },
    } });
    const result = facilityBiography(input);
    expect(result.shortBio).toContain('Poultry processing');
    expect(result.details).toMatch(/cutting/i);
    expect(facilityBiography({ ...input, sourceFacts: { processingActivities: { poultry_processing: true, meat_cutting: 'No' } } }).details).not.toMatch(/cutting/i);
  });

  it('selects a species-specific slaughter explanation only from affirmative known flags', () => {
    for (const [flag, group] of [['young_chicken_slaughter', 'poultry'], ['swine_slaughter', 'pigs'], ['calf_slaughter', 'cattle'], ['goat_slaughter', 'sheep_goats']] as const) {
      const result = facilityBiography(record({ sourceFacts: { speciesSlaughtered: { [flag]: ' Yes ' } } }));
      expect(SLAUGHTER_SPECIES_PRACTICES[group].practices).toContain(result.practice);
    }
    const unknown = facilityBiography(record({ sourceFacts: { speciesSlaughtered: { pigs: 'unknown', cattle: 'false' } } }));
    expect(FACILITY_NARRATIVES.slaughter?.practices).toContain(unknown.practice);
    const mixed = facilityBiography(record({ sourceFacts: { speciesSlaughtered: { pigs: true, cattle: true } } }));
    expect(FACILITY_NARRATIVES.meat_slaughter?.practices).toContain(mixed.practice);
  });

  it('does not turn processing-product flags or APHIS carrier classifications into slaughter practices', () => {
    const processor = facilityBiography(record({ category: 'processing_and_preparation', sourceFacts: { processingActivities: { pork_processing: true } } }));
    expect(SLAUGHTER_SPECIES_PRACTICES.pigs.practices).not.toContain(processor.practice);
    const carrier = facilityBiography(record({ sourceId: 'us.aphis', sourceFacts: { nativeActivityCode: 'Class T', speciesSlaughtered: { pigs: true } } }));
    expect(FACILITY_NARRATIVES.aphis_t?.practices).toContain(carrier.practice);
    expect(carrier.details).not.toContain('slaughter');
    const storage = facilityBiography(record({ category: 'other_regulated_premises', taxonomy: taxonomy(['other_regulated_premises'], ['logistics_and_storage']), sourceFacts: { speciesSlaughtered: { pigs: true } } }));
    expect(FACILITY_NARRATIVES.logistics_and_storage?.practices).toContain(storage.practice);
  });

  it('includes all remaining supported activities while dropping candidate, conflicting and unrelated leaves', () => {
    const input = record({ category: 'processing_and_preparation', taxonomy: taxonomy(['processing_and_preparation'],
      ['meat_processing', 'cutting', 'dairy_processing', 'egg_processing', 'fish_processing', 'slaughter'], [
        assignment('egg_processing', { method: 'candidate' }), assignment('fish_processing', { status: 'conflicting' }),
      ]) });
    const result = facilityBiography(input);
    expect(`${result.shortBio} ${result.details}`).toMatch(/dairy processing/i);
    expect(result.details).not.toMatch(/egg processing|fish processing|slaughter/i);
    expect(`${result.shortBio} ${result.details}`).toMatch(/cutting/i);
  });

  it('appends APHIS classes beyond the short summary without importing unrelated food classifications', () => {
    const result = facilityBiography(record({ sourceId: 'us.aphis', taxonomy: taxonomy(['processing_and_preparation'], ['dairy_processing']),
      sourceFacts: { nativeActivityLabel: 'Class R - Research Facility; Class H - Intermediate Handler; Class T - Carrier' } }));
    expect(result.details).toContain('Carrier (Class T)');
    expect(result.details).not.toContain('Dairy');
  });

  it('preserves exclusive and unbounded volume limits, units and periods with separate display flags', () => {
    const result = facilityBiography(record({ sourceId: 'us.fsis', sourceFacts: {
      processingActivities: { meat_processing: true }, derivedSourceVolumeRanges: [
        volume({ lower: null, upper: 100, bounds: 'exclusive_upper' }),
        volume({ lower: 1000, upper: null, bounds: 'inclusive_lower_unbounded', unit: 'pounds', period: 'month' }),
      ],
    } }));
    expect(result.details).toContain('estimated fewer than 100 animals');
    expect(result.details).toContain('in the last 360 days');
    expect(result.details).toContain('1,000 or more pounds per month');
    expect(result.details).not.toMatch(/per year|annual|capacity/);
    expect(result.hasSlaughterVolumeDetails).toBe(true);
    expect(result.hasProcessingVolumeDetails).toBe(true);
    expect(result.references.some(item => item.href === 'https://example.test/codebook')).toBe(true);
  });

  it('deduplicates equivalent volume bands and rejects malformed or unsupported ranges', () => {
    const range = volume();
    const result = facilityBiography(record({ sourceId: 'us.fsis', sourceFacts: { derivedSourceVolumeRanges: [range, range, volume({ lower: 300, upper: 100 })] } }));
    expect(result.details.match(/animals were slaughtered/g)).toHaveLength(1);
    const unrelated = facilityBiography(record({ category: 'unclassified', sourceId: 'us.fsis', sourceFacts: { derivedSourceVolumeRanges: [range] } }));
    expect(unrelated.hasVolumeDetails).toBe(false);
    const wrongSource = facilityBiography(record({ sourceId: 'another.registry', sourceFacts: { derivedSourceVolumeRanges: [range] } }));
    expect(wrongSource.hasVolumeDetails).toBe(false);
  });

  it('can use slaughter volume on a processing record only when separate slaughter evidence exists', () => {
    const base = record({ category: 'processing_and_preparation', sourceId: 'us.fsis', sourceFacts: { derivedSourceVolumeRanges: [volume()] } });
    expect(facilityBiography(base).hasSlaughterVolumeDetails).toBe(false);
    expect(facilityBiography({ ...base, sourceFacts: { ...base.sourceFacts, speciesSlaughtered: { pigs: true, cattle: true } } }).hasSlaughterVolumeDetails).toBe(true);
  });

  it('uses exact source-asserted operator relationships from the selected release without claiming ownership', () => {
    const result = facilityBiography(record(), undefined, 'en', { releaseId: 'synthetic-release', connections: [operator()] });
    expect(result.details).toContain('Synthetic operator');
    expect(result.details).not.toMatch(/owner|owned/i);
    const invalid = [
      operator({ connection_type: 'inferred' }), operator({ relationship_type: 'shared_business_name' }), operator({ conflicting: true }),
      operator({ match_method: 'shared_business_identifier' }), operator({ contradictions: ['synthetic conflict'] }),
      operator({ provenance: { ...operator().provenance, release_id: 'another-release' } }),
    ];
    for (const edge of invalid) expect(facilityBiography(record(), undefined, 'en', { releaseId: 'synthetic-release', connections: [edge] }).details).not.toContain('Synthetic operator');
    expect(facilityBiography(record(), undefined, 'en', { connections: [operator()] }).details).not.toContain('Synthetic operator');
  });

  it('preserves source names literally, removes duplicate aliases and attributes grant dates neutrally', () => {
    const input = record({ sourceId: 'us.fsis', sourceFacts: { alternateNames: ['Synthetic establishment', 'Other $& name', 'Other $& name'], grantDate: '2020-02-29' } });
    const result = facilityBiography(input);
    expect(result.details).toContain('Other $& name');
    expect(result.details.match(/Other \$& name/g)).toHaveLength(1);
    expect(result.details).toContain('grant was issued on February 29, 2020');
    expect(result.details).not.toMatch(/opened|founded|operating since/);
    expect(facilityBiography({ ...input, sourceFacts: { grantDate: '2020-02-31' } }).details).toBe('');
  });

  it('adds only explicit report years and inspection dates, without inferring findings, counts or continuous coverage', () => {
    const input = record({ sourceId: 'us.aphis', sourceFacts: { nativeActivityCode: 'Class R' } });
    const result = facilityBiography(input, undefined, 'en', { releaseId: 'synthetic-release', reportReferences: [
      annual('2025'), annual('2023'), inspection('2026-01-07'), inspection('2026-02-31'),
    ] });
    expect(result.details).toContain('Annual reports are available for 2025 and 2023');
    expect(result.details).toContain('January 7, 2026');
    expect(result.details).not.toMatch(/2023–2025|2023-2025|February|violation|compliant|animals used|animals killed/);
    expect(facilityBiography(input, undefined, 'en', { reportReferences: [annual()] }).details).toBe('');
  });

  it('describes a linked Column E document without deriving an animal count or a procedure from the link', () => {
    const result = facilityBiography(record({ sourceId: 'us.aphis', sourceFacts: { nativeActivityCode: 'Class R' } }), undefined, 'en', {
      releaseId: 'synthetic-release', reportReferences: [{ ...annual(), column_e_url: 'https://www.aphis.usda.gov/sites/default/files/synthetic-explanation.pdf' }],
    });
    expect(result.details).toContain('Explanations accompanying the annual reports are available for 2025.');
    expect(result.details).not.toMatch(/without pain relief|unalleviated|\d+ animals/);
    expect(result.references.some(item => item.label === 'Column E explanation (2025)')).toBe(true);
  });

  it('never produces active links with credentials, non-HTTPS schemes or arbitrary ports', () => {
    const input = record({ sourceId: 'us.fsis', sourceFacts: { derivedSourceVolumeRanges: [volume({ sourceCodebookUrl: 'https://secret@example.test/codebook' })] } });
    expect(facilityBiography(input).hasVolumeDetails).toBe(false);
    const result = facilityBiography(record({ sourceId: 'us.aphis', sourceFacts: { nativeActivityCode: 'Class R' } }), undefined, 'en', {
      releaseId: 'synthetic-release', reportReferences: [{ ...annual(), column_e_url: 'javascript:alert(1)', report_url: 'https://example.test:444/report' }],
    });
    expect(result.references.every(item => !item.href.includes(':444') && !item.href.startsWith('javascript:'))).toBe(true);
    expect(result.details).not.toContain('Explanations accompanying');
  });

  it('varies the first reference between the facility name and this facility, then uses a pronoun', () => {
    const subjects = new Set<string>();
    for (let index = 0; index < 30; index += 1) {
      const name = `Synthetic $& {range} Works ${index}`;
      const input = record({ id: `synthetic-voice-${index}`, name, category: 'processing_and_preparation', sourceId: 'us.fsis',
        sourceFacts: { processingActivities: { poultry_processing: true }, alternateNames: ['Synthetic alias'], grantDate: '2020-02-29',
          derivedSourceVolumeRanges: [volume({ lower: 1000, upper: null, bounds: 'inclusive_lower_unbounded', unit: 'pounds', period: 'month' })] } });
      const result = facilityBiography(input);
      const prose = result.shortBio + ' ' + result.details;
      const named = result.shortBio.includes(name);
      subjects.add(named ? 'name' : 'this facility');
      expect(prose.split(name).length - 1).toBe(named ? 1 : 0);
      expect(result.details).toContain('It processes an estimated 1,000 or more pounds per month.');
      expect(result.details).toContain('It also goes by Synthetic alias.');
      expect(result.details).not.toMatch(/also carries out processing and preparation/i);
      expect(prose).not.toMatch(/source-defined|The source|The directory/);
      expect(facilityBiography(input)).toEqual(result);
    }
    expect([...subjects].sort()).toEqual(['name', 'this facility']);
  });
});
