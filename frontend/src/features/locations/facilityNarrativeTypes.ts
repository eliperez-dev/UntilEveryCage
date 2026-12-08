export type NarrativeReference = Readonly<{ label: string; href: string }>;

/** Editorial industry context. These sentences describe an activity or method,
 * never an observation that a particular establishment uses that method. */
export type FacilityNarrativeEntry = Readonly<{
  narratives: readonly [string, string, string, ...string[]];
  practices: readonly [string, string, string];
  references: readonly NarrativeReference[];
}>;
