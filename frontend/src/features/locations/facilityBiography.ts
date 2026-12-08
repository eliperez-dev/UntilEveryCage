import type { PublicAphisReportLink, PublicGraphConnection } from '../../api/publicGraphSchema';
import type { DerivedSourceVolumeRange, Location } from '../../domain/location';
import type { TaxonomyAssignment } from '../../domain/taxonomy';
import { ANIMAL_NARRATIVES } from './facilityNarrativeAnimal';
import { FOOD_NARRATIVES, SLAUGHTER_SPECIES_PRACTICES } from './facilityNarrativeFood';
import type { FacilityNarrativeEntry, NarrativeReference } from './facilityNarrativeTypes';
import { aphisExplanationClasses, CLASSIFICATION_EXPLANATIONS, classificationExplanation, type ClassificationExplanationKey } from './classificationExplanation';
import { classificationLabel, recordCategoryKey } from './classificationSummary';

type Translate = (text: string) => string;
export type FacilityBiographyEvidence = Readonly<{
  /** Report rows must come from a repository page validated for this release. */
  releaseId?: string;
  reportReferences?: readonly PublicAphisReportLink[];
  connections?: readonly PublicGraphConnection[];
}>;
export type FacilityBiography = Readonly<{
  shortBio: string;
  narrative: string;
  practice: string;
  details: string;
  references: readonly NarrativeReference[];
  hasVolumeDetails: boolean;
  hasSlaughterVolumeDetails: boolean;
  hasProcessingVolumeDetails: boolean;
}>;

export const FACILITY_NARRATIVES: Readonly<Partial<Record<ClassificationExplanationKey, FacilityNarrativeEntry>>> = {
  ...FOOD_NARRATIVES,
  ...ANIMAL_NARRATIVES,
};

function variant(identity: string, salt: string, count = 3): number {
  let hash = 2166136261;
  for (const character of `${identity}:${salt}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0) % count;
}
const affirmative = (value: string | boolean) => value === true || (typeof value === 'string' && /^(?:yes|y|true|1)$/i.test(value.trim()));
const affirmativeKeys = (flags: Readonly<Record<string, string | boolean>> | undefined) => Object.entries(flags ?? {})
  .filter(([, value]) => affirmative(value)).map(([key]) => key.toLowerCase());
const supported = (assignment: TaxonomyAssignment) => assignment.method !== 'candidate' && ['mapped', 'partial'].includes(assignment.status);
const knownKey = (key: string): key is ClassificationExplanationKey => Object.hasOwn(CLASSIFICATION_EXPLANATIONS, key);
const compatibleActivities: Readonly<Record<string, readonly string[]>> = {
  slaughter: ['slaughter'],
  animal_keeping_and_production: ['animal_keeping', 'animal_production'],
  processing_and_preparation: ['meat_processing', 'poultry_processing', 'fish_processing', 'dairy_processing', 'egg_processing', 'cutting', 'mixed_food_processing', 'processing'],
  research_and_animal_use: ['research'],
  other_regulated_premises: ['animal_by_products', 'logistics_and_storage', 'export', 'butcher_retail', 'fish_retail', 'retail_and_prepared_food', 'commercial_food_business', 'catering_and_institutional_kitchens', 'food_contact_and_packaging', 'animal_products_adjacent', 'general_food_business'],
};

function supportedActivities(record: Location): ClassificationExplanationKey[] {
  if (!record.taxonomy) return knownKey(record.category) ? [record.category] : [];
  const assignments = record.taxonomy.assignments;
  const allowed = record.taxonomy.primaryCategories.flatMap(category => compatibleActivities[category] ?? []);
  return [...new Set([
    ...record.taxonomy.leafActivities.filter(leaf => {
      const matches = assignments.filter(item => item.leafKey === leaf.key);
      return !matches.length || matches.some(supported);
    }).map(leaf => leaf.key),
    ...assignments.filter(supported).flatMap(item => item.leafKey ? [item.leafKey] : []),
  ])].filter(knownKey).filter(key => allowed.includes(key)).sort();
}

function slaughterSpeciesGroup(name: string): keyof typeof SLAUGHTER_SPECIES_PRACTICES | undefined {
  if (/^(?:(?:young_|mature_)?(?:chicken|turkey)|duck|goose|geese|guinea|squab|poultry)(?:s|_slaughter)?$/.test(name)) return 'poultry';
  if (/^(?:pigs?|swine|hogs?|sow)(?:_slaughter)?$/.test(name)) return 'pigs';
  if (/^(?:cattle|calves|beef_cow|bull|steer|heifer|calf|veal_calf)(?:_slaughter)?$/.test(name)) return 'cattle';
  if (/^(?:sheep|lambs?|goats?)(?:_slaughter)?$/.test(name)) return 'sheep_goats';
  return undefined;
}

/** Only reviewed, affirmative slaughter flags choose a species-specific method
 * explanation. The same fields never establish animals kept or bred. */
function slaughterPractice(record: Location) {
  const names = affirmativeKeys(record.sourceFacts?.speciesSlaughtered);
  const groups = new Set<string>();
  for (const name of names) {
    const group = slaughterSpeciesGroup(name);
    if (!group) return undefined;
    groups.add(group);
  }
  const group = groups.size === 1 ? [...groups][0] : undefined;
  return group && Object.hasOwn(SLAUGHTER_SPECIES_PRACTICES, group)
    ? SLAUGHTER_SPECIES_PRACTICES[group as keyof typeof SLAUGHTER_SPECIES_PRACTICES] : undefined;
}

function safeHttps(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url.href : undefined;
  } catch { return undefined; }
}
function displayDate(value: string, locale: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) return undefined;
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date);
}

function volumeRange(range: DerivedSourceVolumeRange, translate: Translate, locale: string): string | undefined {
  if (range.verificationState !== 'source_codebook_verified'
    || range.methodVersion !== 'fsis-mpi-volume-codebook-2026-03-24-v1' || !safeHttps(range.sourceCodebookUrl)) return undefined;
  const valid = (value: number | null): value is number => value !== null && Number.isSafeInteger(value) && value >= 0;
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  if (range.bounds === 'exclusive_upper' && range.lower === null && valid(range.upper) && range.upper > 0)
    return translate('fewer than {upper}').replace('{upper}', number(range.upper));
  if (range.bounds === 'inclusive_lower_unbounded' && valid(range.lower) && range.upper === null)
    return translate('{lower} or more').replace('{lower}', number(range.lower));
  if (range.bounds === 'inclusive_lower_exclusive_upper' && valid(range.lower) && valid(range.upper) && range.lower < range.upper)
    return translate('{lower} to fewer than {upper}').replace('{lower}', number(range.lower)).replace('{upper}', number(range.upper));
  return undefined;
}

/** Builds full-page editorial context exclusively from the public record and
 * release-qualified evidence already accepted by the repositories. Popup text
 * remains owned by classificationExplanation; record prose uses facility voice. */
export function facilityBiography(
  record: Location, translate: Translate = text => text, locale = 'en', evidence: FacilityBiographyEvidence = {},
): FacilityBiography {
  let subjectUsed = false;
  const name = record.name.trim();
  const useName = Boolean(name) && variant(record.id, 'biography-subject') === 0;
  const subject = () => {
    if (subjectUsed) return translate('It');
    subjectUsed = true;
    return useName ? name : translate('This facility');
  };
  const short = classificationExplanation(record, translate, locale, subject);
  const key = short.keys[0] ?? 'unclassified';
  const entry = FACILITY_NARRATIVES[key];
  const identity = `${record.id}:${key}`;
  const classes = aphisExplanationClasses(record);
  const speciesCompatible = ['slaughter', 'meat_slaughter', 'poultry_slaughter', 'processing_and_preparation', 'processing', 'meat_processing', 'poultry_processing', 'cutting'].includes(key);
  const speciesContext = speciesCompatible && !classes.length ? slaughterPractice(record) : undefined;
  const ratiteSlaughter = key === 'poultry_slaughter' && affirmativeKeys(record.sourceFacts?.speciesSlaughtered).some(name => /^ratites?(?:_slaughter)?$/.test(name));
  const practiceEntry = speciesContext ?? (ratiteSlaughter ? FACILITY_NARRATIVES.slaughter : entry);
  const narrative = translate(entry?.narratives[variant(identity, 'narrative', entry.narratives.length)] ?? '');
  const practice = translate(practiceEntry?.practices[variant(identity, 'practice')] ?? '');
  const details: string[] = [];
  const shortReferences = short.references.map(reference => reference.href === 'https://www.aphis.usda.gov/animal_welfare/downloads/graybook.pdf'
    ? { label: 'APHIS licensing and registration guide', href: 'https://www.aphis.usda.gov/sites/default/files/graybook.pdf' } : reference);
  const references: NarrativeReference[] = [...shortReferences, ...(entry?.references ?? []), ...(practiceEntry?.references ?? [])];
  const list = (items: readonly string[]) => new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
  const sourceReference = safeHttps(record.evidence?.sourceUrl);
  const addSource = () => { if (sourceReference) references.push({ label: 'Source record', href: sourceReference }); };

  if (!classes.length) {
    const describedActivities = new Set<ClassificationExplanationKey>(short.keys);
    if (short.keys.some(activity => activity === 'meat_slaughter' || activity === 'poultry_slaughter')) describedActivities.add('slaughter');
    const recordedActivities = new Set<ClassificationExplanationKey>(supportedActivities(record));
    if (['processing_and_preparation', 'processing', 'meat_processing', 'poultry_processing', 'cutting'].includes(key)
      && affirmativeKeys(record.sourceFacts?.processingActivities).includes('meat_cutting')) recordedActivities.add('cutting');
    const extra = [...recordedActivities].filter(activity => !describedActivities.has(activity) && activity !== recordCategoryKey(record)
      && !['processing', 'animal_keeping', 'general_food_business', 'unclassified'].includes(activity)
      && !(key === 'cold_store' && activity === 'logistics_and_storage'));
    if (extra.length) {
      const labels = extra.map(activity => {
        const label = translate(classificationLabel(activity));
        return locale.startsWith('en') ? label.toLocaleLowerCase(locale) : label;
      });
      details.push(translate('{facility} also carries out {activities}.').replace('{activities}', list(labels)).replace('{facility}', subject));
      addSource();
    }
  } else {
    const labels: Readonly<Record<string, string>> = {
      A: 'Breeder', B: 'Dealer', C: 'Exhibitor', F: 'Federal research facility', H: 'Intermediate handler', R: 'Research facility', T: 'Carrier',
    };
    // G/V need the full native designation and already have guarded short-bio
    // handling. Do not invent their meaning from a courtesy code alone.
    const extra = classes.filter(code => labels[code] && !short.keys.includes(`aphis_${code.toLowerCase()}` as ClassificationExplanationKey));
    if (extra.length) {
      details.push(translate('It is also registered with APHIS as {activities}.').replace('{activities}',
        list(extra.map(code => `${translate(labels[code]!)} (${translate('Class')} ${code})`))));
      addSource();
    }
  }

  let hasSlaughterVolumeDetails = false;
  let hasProcessingVolumeDetails = false;
  if (!classes.length && record.sourceId === 'us.fsis') {
    const slaughterSupported = recordCategoryKey(record) === 'slaughter' || supportedActivities(record).includes('slaughter')
      || affirmativeKeys(record.sourceFacts?.speciesSlaughtered).some(name => slaughterSpeciesGroup(name) !== undefined);
    const processingSupported = recordCategoryKey(record) === 'processing_and_preparation'
      || supportedActivities(record).some(activity => ['meat_processing', 'poultry_processing', 'fish_processing', 'dairy_processing', 'egg_processing', 'cutting', 'mixed_food_processing', 'processing'].includes(activity))
      || affirmativeKeys(record.sourceFacts?.processingActivities).some(activity => /^(?:(?:raw_intact_|raw_non_intact_|nrte_|rte_)?(?:beef|pork|lamb|goat|horse|equine|bison|poultry|chicken|turkey|duck|fish|seafood|shellfish|dairy|egg|meat)_processing|meat_cutting)$/.test(activity));
    const seen = new Set<string>();
    for (const range of record.sourceFacts?.derivedSourceVolumeRanges ?? []) {
      const formatted = volumeRange(range, translate, locale);
      if (!formatted) continue;
      const signature = JSON.stringify([range.unit, range.period, range.bounds, range.lower, range.upper]);
      if (seen.has(signature)) continue;
      if (range.unit === 'head' && range.period === 'trailing_360_days' && slaughterSupported) {
        details.push(translate('An estimated {range} animals were slaughtered here in the last 360 days.').replace('{range}', formatted));
        hasSlaughterVolumeDetails = true;
      } else if (range.unit === 'pounds' && range.period === 'month' && processingSupported) {
        details.push(translate('{facility} processes an estimated {range} pounds per month.').replace('{range}', formatted).replace('{facility}', subject));
        hasProcessingVolumeDetails = true;
      } else continue;
      seen.add(signature);
      references.push({ label: 'Volume classification guide', href: safeHttps(range.sourceCodebookUrl)! });
      addSource();
    }
  }

  const operators = new Set<string>();
  for (const edge of evidence.connections ?? []) {
    if (!evidence.releaseId || edge.provenance.release_id !== evidence.releaseId || edge.connection_type !== 'exact'
      || edge.confidence_band !== 'exact' || edge.relationship_type !== 'operator' || edge.match_method !== 'source_assertion'
      || edge.conflicting || edge.contradictions.length || !edge.source_references.length) continue;
    const facility = edge.from.entity_id === record.id ? edge.from : edge.to.entity_id === record.id ? edge.to : undefined;
    const operator = edge.from.entity_id === record.id ? edge.to : edge.to.entity_id === record.id ? edge.from : undefined;
    const name = operator?.display_name?.trim();
    if (facility?.entity_type !== 'facility' || operator?.entity_type !== 'organization' || !operator.entity_id || !name) continue;
    operators.add(name);
  }
  if (operators.size) {
    details.push(translate('{facility} is operated by {operators}.')
      .replace('{operators}', () => list([...operators].sort())).replace('{facility}', subject));
    addSource();
  }

  const normalizedName = record.name.trim().toLocaleLowerCase(locale);
  const aliases = [...new Map((record.sourceFacts?.alternateNames ?? []).map(name => name.trim())
    .filter(name => name && name.toLocaleLowerCase(locale) !== normalizedName)
    .map(name => [name.toLocaleLowerCase(locale), name])).values()];
  if (aliases.length) {
    details.push(translate('{facility} also goes by {names}.')
      .replace('{names}', () => list(aliases)).replace('{facility}', subject));
    addSource();
  }
  const grant = record.sourceId === 'us.fsis' && record.sourceFacts?.grantDate ? displayDate(record.sourceFacts.grantDate, locale) : undefined;
  if (grant) {
    details.push(translate('Its grant was issued on {date}.').replace('{date}', grant));
    addSource();
  }

  if (evidence.releaseId && ['us.aphis', 'us.aphis.annual-reports', 'us.inspections'].includes(record.sourceId ?? '')) {
    const years = new Set<string>(), inspectionDates = new Set<string>(), columnEYears = new Set<string>();
    for (const reference of evidence.reportReferences ?? []) {
      if (reference.evidence_type === 'annual_reports' && reference.source_id === 'us.aphis.annual-reports' && /^\d{4}$/.test(reference.event_period)) {
        years.add(reference.event_period);
        const reportUrl = safeHttps(reference.report_url), columnEUrl = safeHttps(reference.column_e_url);
        const sourceUrl = reportUrl ?? safeHttps(reference.source_url);
        if (sourceUrl) references.push({ label: translate('Annual report ({year})').replace('{year}', reference.event_period), href: sourceUrl });
        if (columnEUrl) {
          columnEYears.add(reference.event_period);
          references.push({ label: translate('Column E explanation ({year})').replace('{year}', reference.event_period), href: columnEUrl });
        }
      } else if (reference.evidence_type === 'inspections' && reference.source_id === 'us.inspections' && displayDate(reference.event_date, locale)) {
        inspectionDates.add(reference.event_date);
        const url = safeHttps(reference.report_url) ?? safeHttps(reference.source_url);
        if (url) references.push({ label: translate('Inspection report ({date})').replace('{date}', displayDate(reference.event_date, locale)!), href: url });
      }
    }
    if (years.size) details.push(translate('Annual reports are available for {years}.').replace('{years}', list([...years].sort().reverse())));
    if (inspectionDates.size) details.push(translate('Inspection reports are dated {dates}.').replace('{dates}', list([...inspectionDates].sort().reverse().map(date => displayDate(date, locale)!))));
    if (columnEYears.size) details.push(translate('Explanations accompanying the annual reports are available for {years}.').replace('{years}', list([...columnEYears].sort().reverse())));
  }

  const uniqueReferences = [...new Map(references.filter(reference => reference.href.startsWith('#/') || safeHttps(reference.href))
    .map(reference => [reference.href, reference])).values()];
  return {
    shortBio: short.text, narrative, practice, details: details.join(' '), references: uniqueReferences,
    hasVolumeDetails: hasSlaughterVolumeDetails || hasProcessingVolumeDetails, hasSlaughterVolumeDetails, hasProcessingVolumeDetails,
  };
}
