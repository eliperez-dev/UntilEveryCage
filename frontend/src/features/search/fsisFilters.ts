export const FSIS_FILTER_OPTIONS = {
  slaughter_volume: [
    ['1', 'Under 1,000'], ['2', '1,000 to under 10,000'], ['3', '10,000 to under 100,000'],
    ['4', '100,000 to under 10 million'], ['5', '10 million or more'],
  ],
  processing_volume: [
    ['1', 'Under 10,000'], ['2', '10,000 to under 100,000'], ['3', '100,000 to under 1 million'],
    ['4', '1 million to under 10 million'], ['5', '10 million or more'],
  ],
  slaughter_species: [
    ['cattle', 'Cattle'], ['pigs', 'Pigs'], ['chickens', 'Chickens'], ['turkeys', 'Turkeys'],
    ['ducks', 'Ducks'], ['sheep', 'Sheep'], ['goats', 'Goats'],
  ],
} as const;

export type FsisFilterKey = keyof typeof FSIS_FILTER_OPTIONS;
export type FsisFilters = Partial<Record<FsisFilterKey, string>>;
export const FSIS_FILTER_KEYS = Object.keys(FSIS_FILTER_OPTIONS) as FsisFilterKey[];
export const FSIS_FILTER_NAMES = {
  slaughter_volume: 'Slaughter volume (animals / 360 days)',
  processing_volume: 'Processing volume (pounds / month)',
  slaughter_species: 'Animals slaughtered',
} as const;

export function readFsisFilters(params: URLSearchParams): FsisFilters {
  const result: FsisFilters = {};
  for (const key of FSIS_FILTER_KEYS) {
    const value = params.get(key);
    if (value && FSIS_FILTER_OPTIONS[key].some(([code]) => code === value)) result[key] = value;
  }
  return result;
}

export function writeFsisFilters(params: URLSearchParams, filters?: FsisFilters) {
  for (const key of FSIS_FILTER_KEYS) {
    const value = filters?.[key];
    if (value) params.set(key, value);
  }
}
