import { writable } from 'svelte/store';

export const MAP_STATUS_CONTEXT = Symbol('map-status');
export type MapTask = 'dataset' | 'locations' | 'results' | 'details' | 'filters' | 'pins' | 'restore' | 'tiles' | 'terrain';
export const TASK_LABELS: Record<MapTask | 'map', string> = {
  dataset: 'Checking **dataset**', locations: 'Loading **locations**', results: 'Loading **results**',
  details: 'Loading **record**', filters: 'Loading **filters**', pins: 'Building **cluster index**',
  restore: 'Restoring **cluster index**', tiles: 'Loading **tiles**', terrain: 'Loading **terrain**', map: 'Loading **map**',
};
export const ISSUE_LABELS: Record<MapIssue, string> = {
  'dataset-failed': 'Dataset check failed', 'verification-failed': 'Map data rejected', 'renderer-failed': 'Map unavailable',
  'pins-failed': 'Pins unavailable', 'map-data-failed': 'Locations unavailable', offline: 'Connection failed',
  'results-failed': 'Search unavailable', 'details-failed': 'Record unavailable', 'record-unavailable': 'Record unavailable',
  busy: 'Search busy', 'rate-limited': 'Rate limited', 'slow-data': 'Locations loading slowly',
  'slow-results': 'Search loading slowly', 'slow-filters': 'Filters loading slowly', 'slow-details': 'Record loading slowly',
  'slow-dataset': 'Dataset check slow', 'slow-pins': 'Index building slowly', 'slow-tiles': 'Tiles loading slowly',
  'imagery-failed': 'Imagery unavailable', 'slow-frames': 'Map movement slow', 'terrain-failed': 'Terrain unavailable',
  'filters-failed': 'Filters unavailable',
};
export const ISSUES = {
  'dataset-failed': ['error', 100, 'The selected dataset could not be verified. Please retry.'],
  'verification-failed': ['error', 100, 'Map data could not be verified. Please retry.'],
  'renderer-failed': ['error', 90, 'The interactive map could not start. You can still use results.'],
  'pins-failed': ['error', 85, 'Map pins could not be prepared. Please retry.'],
  'map-data-failed': ['error', 80, 'Map locations could not be loaded. Please retry.'],
  'offline': ['error', 80, 'Could not reach the map service. Check your connection and retry.'],
  'results-failed': ['error', 75, 'Search results could not be loaded. Please retry.'],
  'details-failed': ['error', 75, 'Record details could not be loaded. Please retry.'],
  'record-unavailable': ['warning', 75, 'This record is unavailable in the selected dataset.'],
  'busy': ['warning', 75, 'Search is busy. Retrying…'],
  'rate-limited': ['warning', 75, 'Too many requests. Please wait a moment.'],
  'slow-data': ['warning', 70, 'Fetching locations is taking longer than usual.'],
  'slow-results': ['warning', 70, 'Search results are taking longer than usual.'],
  'slow-filters': ['warning', 35, 'Filters are taking longer than usual to load.'],
  'slow-details': ['warning', 70, 'This record is taking longer than usual to load.'],
  'slow-dataset': ['warning', 70, 'Checking the dataset is taking longer than usual.'],
  'slow-pins': ['warning', 65, 'Preparing map pins is taking longer than usual.'],
  'slow-tiles': ['warning', 60, 'Some map detail is taking longer than usual.'],
  'imagery-failed': ['warning', 60, 'Some map imagery could not load.'],
  'slow-frames': ['warning', 50, 'Map movement is running slowly.'],
  'terrain-failed': ['warning', 40, 'Terrain could not load. Showing a flat map.'],
  'filters-failed': ['warning', 35, 'Filters could not load. Search is still available.'],
} as const;
export type MapIssue = keyof typeof ISSUES;
export type TileProgress = Readonly<{ ready: number; total: number }>;
export type MapNotice = Readonly<{ id: string; severity: 'loading' | 'warning' | 'error'; message?: string;
  tasks?: readonly MapTask[]; task?: MapTask; issue?: MapIssue; progress?: TileProgress; retry?: (() => void) | undefined }>;
type Observation = { state: 'loading' | 'ready' | 'error' | 'idle'; kind: MapTask; context: string;
  issue?: MapIssue | undefined; progress?: TileProgress | undefined; suppressSlow?: boolean; retry?: (() => void) | undefined };
type Entry = Observation & { started: number; progressed: number; order: number };
export const MAP_STATUS_TIMING = { showAfter: 350, data: 3000, tiles: 5000, pins: 10000, frameWindow: 2000, slowFrame: 50 } as const;

/** Unknown stage progress is explicitly zero; never derive it from elapsed time. */
export function mapProgressPercent(progress?: TileProgress): number {
  if (!progress || !Number.isFinite(progress.ready) || !Number.isFinite(progress.total) || progress.total <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, progress.ready / progress.total)) * 100);
}

/** Per-map, memory-only task state. Contexts are never exposed or persisted. */
export function createMapStatus(options: { now?: () => number; autoTick?: boolean } = {}) {
  const now = options.now ?? (() => performance.now());
  const notice = writable<MapNotice | null>(null);
  const entries = new Map<string, Entry>();
  let active = true, offline = false, sequence = 0, selected: string | null = null, loadingSelection: string | null = null, published = '';
  let timer: ReturnType<typeof setInterval> | undefined;
  function publish() {
    const warnings: { id: string; issue: MapIssue; entry: Entry }[] = [];
    const pending = [...entries].filter(([, entry]) => entry.state === 'loading');
    for (const [id, entry] of entries) {
      let issue = entry.issue;
      if (!issue && entry.state === 'loading' && !entry.suppressSlow) {
        const age = now() - entry.started;
        if (entry.kind === 'pins' || entry.kind === 'restore') { if (age >= MAP_STATUS_TIMING.pins) issue = 'slow-pins'; }
        else if (entry.kind === 'tiles' || entry.kind === 'terrain') { if (now() - entry.progressed >= MAP_STATUS_TIMING.tiles) issue = 'slow-tiles'; }
        else if (age >= MAP_STATUS_TIMING.data) issue = entry.kind === 'dataset' ? 'slow-dataset' : entry.kind === 'details' ? 'slow-details'
          : entry.kind === 'results' ? 'slow-results' : entry.kind === 'filters' ? 'slow-filters' : 'slow-data';
      }
      if (issue) warnings.push({ id, issue, entry });
    }
    if (offline && pending.some(([, entry]) => !['pins', 'restore'].includes(entry.kind))) {
      const entry = pending.find(([, value]) => !['pins', 'restore'].includes(value.kind))![1];
      warnings.push({ id: 'offline', issue: 'offline', entry });
    }
    warnings.sort((a, b) => {
      const x = ISSUES[a.issue], y = ISSUES[b.issue];
      return Number(y[0] === 'error') - Number(x[0] === 'error') || y[1] - x[1]
        || Number(b.id === selected) - Number(a.id === selected) || a.entry.order - b.entry.order;
    });
    let value: MapNotice | null = null, revision = 0;
    if (active && warnings[0]) {
      const winner = warnings[0], [severity, , message] = ISSUES[winner.issue];
      selected = winner.id;
      revision = winner.entry.order;
      value = { id: winner.id, severity, message, issue: winner.issue, retry: winner.entry.retry };
    } else {
      selected = null;
      const visible = pending.filter(([, entry]) => entry.kind === 'dataset' || now() - entry.started >= MAP_STATUS_TIMING.showAfter);
      if (active && visible.length) {
        const tasks = [...new Set(visible.map(([, entry]) => entry.kind))];
        const current = visible.find(([id]) => id === loadingSelection) ?? visible[0]!;
        loadingSelection = current[0];
        const { kind: task, progress } = current[1];
        value = { id: 'loading', severity: 'loading', tasks, task, ...(progress ? { progress } : {}) };
      } else {
        loadingSelection = null;
      }
    }
    const signature = JSON.stringify(value && { ...value, retry: Boolean(value.retry), revision });
    // Timers do not create render work or live announcements when nothing changes.
    if (signature !== published) { published = signature; notice.set(value); }
    if (active && pending.length && options.autoTick !== false) timer ??= setInterval(publish, 250);
    else if (timer !== undefined) { clearInterval(timer); timer = undefined; }
  }
  return {
    notice,
    observe(id: string, observation: Observation) {
      if (!active) return;
      if (observation.state === 'ready' || observation.state === 'idle') { entries.delete(id); publish(); return; }
      const previous = entries.get(id), same = previous?.context === observation.context && previous.state === observation.state && previous.kind === observation.kind;
      const progressChanged = previous?.progress?.ready !== observation.progress?.ready || previous?.progress?.total !== observation.progress?.total;
      entries.set(id, { ...observation, started: same ? previous.started : now(),
        progressed: same && !progressChanged ? previous.progressed : now(), order: same ? previous.order : ++sequence });
      publish();
    },
    warning(id: string, issue: MapIssue | null, context = '') {
      if (!issue) { entries.delete(id); publish(); return; }
      if (!active) return;
      const previous = entries.get(id);
      entries.set(id, { state: 'error', kind: 'tiles', context, issue,
        started: previous?.started ?? now(), progressed: now(), order: previous?.order ?? ++sequence });
      publish();
    },
    clear(id: string) { entries.delete(id); publish(); },
    setActive(value: boolean) { active = value; if (!value) { entries.clear(); loadingSelection = null; } publish(); },
    setOffline(value: boolean) { offline = value; publish(); },
    tick: publish,
    destroy() { active = false; entries.clear(); publish(); },
  };
}
export type MapStatus = ReturnType<typeof createMapStatus>;

export function classifyMapFailure(error: unknown, fallback: MapIssue): MapIssue {
  if (!error || typeof error !== 'object') return fallback;
  const value = error as { kind?: string; status?: number; code?: string };
  if (value.status === 429 || value.kind === 'rate-limited') return 'rate-limited';
  if (value.kind === 'invalid-contract') return 'verification-failed';
  if (value.kind === 'restricted' && fallback === 'details-failed') return 'record-unavailable';
  if (value.kind === 'network') return 'offline';
  return fallback;
}

/** A bounded frame window, sampled only during visible camera movement. */
export class MapFrameHealth {
  private start = 0;
  private last = 0;
  private samples: { at: number; ms: number }[] = [];
  reset(at: number) { this.start = this.last = at; this.samples = []; }
  sample(at: number): boolean {
    this.samples.push({ at, ms: at - this.last }); this.last = at;
    this.samples = this.samples.filter(value => at - value.at <= MAP_STATUS_TIMING.frameWindow).slice(-300);
    if (at - this.start < MAP_STATUS_TIMING.frameWindow || this.samples.length < 20) return false;
    const values = this.samples.map(value => value.ms).sort((a, b) => a - b);
    return values[Math.min(values.length - 1, Math.floor(values.length * .95))]! > MAP_STATUS_TIMING.slowFrame;
  }
}
