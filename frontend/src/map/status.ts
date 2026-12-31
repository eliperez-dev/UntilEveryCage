import { writable } from 'svelte/store';
import { ProgressAnimation, DEFAULT_PROGRESS_SETTINGS, configureProgress, type ProgressPatch } from './progressAnimation';

export const MAP_STATUS_CONTEXT = Symbol('map-status');
export const MAP_STATUS_HOSTED = Symbol('map-status-hosted');
export type MapTask = 'map' | 'dataset' | 'locations' | 'results' | 'details' | 'filters' | 'pins' | 'restore' | 'tiles' | 'terrain';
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
  'search-timeout': 'Narrow the search',
};
export const ISSUES = {
  'dataset-failed': ['error', 100, 'The selected dataset could not be verified. Please retry.'],
  'verification-failed': ['error', 100, 'Map data could not be verified. Please retry.'],
  'renderer-failed': ['error', 90, 'The interactive map could not start. You can still use results.'],
  'pins-failed': ['error', 85, 'Map pins could not be prepared. Please retry.'],
  'map-data-failed': ['error', 80, 'Map locations could not be loaded. Please retry.'],
  'offline': ['error', 80, 'Could not reach the map service. Check your connection and retry.'],
  'results-failed': ['error', 75, 'Search results could not be loaded. Please retry.'],
  'search-timeout': ['warning', 76, 'Search timed out. Try more specific words or add filters.'],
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
  tasks?: readonly MapTask[]; task?: MapTask; label?: string | undefined; iteration?: number; issue?: MapIssue; progress?: TileProgress;
  percent?: number; estimated?: boolean; step?: number; total?: number; zoom?: number | undefined; retry?: (() => void) | undefined }>;
type Observation = { state: 'loading' | 'ready' | 'error' | 'idle'; kind: MapTask; context: string; label?: string | undefined;
  issue?: MapIssue | undefined; progress?: TileProgress | undefined; zoom?: number | undefined; suppressSlow?: boolean; retry?: (() => void) | undefined };
type Entry = Observation & { started: number; progressed: number; order: number; iteration: number };
export const MAP_STATUS_TIMING = { showAfter: 800, busyGrace: 2000, data: 5000, tiles: 8000, pins: 15000, frameWindow: 3000, slowFrame: 67 } as const;

/** Unknown stage progress is explicitly zero; never derive it from elapsed time. */
export function mapProgressPercent(progress?: TileProgress): number {
  if (!progress || !Number.isFinite(progress.ready) || !Number.isFinite(progress.total) || progress.total <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, progress.ready / progress.total)) * 100);
}

/** Per-map, memory-only task state. Contexts are never exposed or persisted. */
export function createMapStatus(options: { now?: () => number; autoTick?: boolean } = {}) {
  const now = options.now ?? (() => performance.now());
  const notice = writable<MapNotice | null>(null);
  const loadingNotice = writable<MapNotice | null>(null), warningNotice = writable<MapNotice | null>(null);
  const batches = new Map<string, number[]>();
  const group = (kind: MapTask) => kind === 'pins' || kind === 'restore' ? 'index'
    : ['locations', 'results', 'details', 'filters'].includes(kind) ? 'requests' : kind === 'dataset' ? 'checks' : null;
  let settings = configureProgress(DEFAULT_PROGRESS_SETTINGS, {});
  const animationSettings = writable(settings);
  const animation = new ProgressAnimation();
  const timings = new Map<MapTask, { samples: number; totalMs: number; lastMs: number }>();
  const iterations = new Map<string, number>();
  let reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pageVisible = true, hiddenAt = 0, lastFrame = -Infinity, animatedNotice: MapNotice | null = null;
  const entries = new Map<string, Entry>();
  let active = true, offline = false, sequence = 0, selected: string | null = null, loadingSelection: string | null = null, published = '';
  let loadingPublished = '', warningPublished = '', currentOrder: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function publish() {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    const at = now(), animate = settings.enabled && !reducedMotion;
    const warnings: { id: string; issue: MapIssue; entry: Entry }[] = [];
    const pending = [...entries].filter(([, entry]) => entry.state === 'loading');
    if (animate) for (const [, entry] of pending) animation.loading(entry.order, entry.kind, entry.started,
      entry.progress && entry.progress.total > 0 ? Math.min(99, mapProgressPercent(entry.progress)) : undefined, at, settings,
      { label: entry.label, iteration: entry.iteration, zoom: entry.zoom });
    else { animation.clear(); animatedNotice = null; }
    for (const [id, entry] of entries) {
      // Keep timeout classification for search recovery, without the noisy
      // narrowing warning. Verified results remain usable after refinement.
      if (entry.issue === 'search-timeout') continue;
      if (entry.issue === 'busy' && entry.state === 'loading' && at - entry.started < MAP_STATUS_TIMING.busyGrace) continue;
      let issue = entry.issue;
      if (!issue && entry.state === 'loading' && !entry.suppressSlow) {
        const age = now() - entry.started;
        const margin = 1 + settings.marginPercent / 100;
        if (entry.kind === 'pins' || entry.kind === 'restore') { if (age >= Math.round(MAP_STATUS_TIMING.pins * margin)) issue = 'slow-pins'; }
        else if (entry.kind === 'tiles' || entry.kind === 'terrain') { if (now() - entry.progressed >= Math.round(MAP_STATUS_TIMING.tiles * margin)) issue = 'slow-tiles'; }
        else if (age >= Math.round(MAP_STATUS_TIMING.data * margin)) issue = entry.kind === 'dataset' ? 'slow-dataset' : entry.kind === 'details' ? 'slow-details'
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
    let warning: MapNotice | null = null, loading: MapNotice | null = null, revision = 0;
    if (active && warnings[0]) {
      const winner = warnings[0], [severity, , message] = ISSUES[winner.issue];
      selected = winner.id;
      revision = winner.entry.order;
      warning = { id: winner.id, severity, message, issue: winner.issue, retry: winner.issue === 'search-timeout' ? undefined : winner.entry.retry };
    } else {
      selected = null;
    }
    const visible = pending.filter(([, entry]) => at - entry.started >= MAP_STATUS_TIMING.showAfter);
    if (active && animate) {
      if (pageVisible && (at - lastFrame >= 1000 / settings.renderHz || !animatedNotice && visible.length > 0)) {
        const current = animation.present(visible.map(([, entry]) => entry.order), at, settings);
        currentOrder = current?.key;
        animatedNotice = current ? { id: 'loading', severity: 'loading', task: current.task,
          label: current.label, iteration: current.iteration, zoom: current.zoom, percent: current.percent, estimated: current.estimated } : null;
        lastFrame = at;
      }
      loading = animatedNotice;
    } else if (active && visible.length) {
      const tasks = [...new Set(visible.map(([, entry]) => entry.kind))];
      const current = visible.find(([id]) => id === loadingSelection) ?? visible[0]!;
      loadingSelection = current[0];
      const { kind: task, progress } = current[1];
      currentOrder = current[1].order;
      loading = { id: 'loading', severity: 'loading', tasks, task, label: current[1].label, iteration: current[1].iteration, zoom: current[1].zoom, ...(progress ? { progress } : {}) };
    } else {
      loadingSelection = null;
    }
    if (loading?.task && currentOrder !== undefined) {
      const batch = batches.get(group(loading.task) ?? '');
      if (batch?.includes(currentOrder)) loading = { ...loading, step: batch.indexOf(currentOrder) + 1, total: batch.length };
    }
    if (!pending.length && !animation.finishing && !loading) batches.clear();
    const loadingSignature = JSON.stringify(loading), warningSignature = JSON.stringify(warning && { ...warning, retry: Boolean(warning.retry), revision });
    if (loadingSignature !== loadingPublished) { loadingPublished = loadingSignature; loadingNotice.set(loading); }
    if (warningSignature !== warningPublished) { warningPublished = warningSignature; warningNotice.set(warning); }
    // Compatibility view for consumers that only need the most urgent status.
    const value = warning ?? loading;
    const signature = JSON.stringify(value && { ...value, retry: Boolean(value.retry), revision });
    // Timers do not create render work or live announcements when nothing changes.
    if (signature !== published) { published = signature; notice.set(value); }
    if (active && pageVisible && (pending.length || animation.finishing) && options.autoTick !== false) {
      const delay = animate ? Math.max(1, 1000 / settings.renderHz - (now() - lastFrame)) : 250;
      timer = setTimeout(publish, delay);
    }
  }
  return {
    notice, loadingNotice, warningNotice,
    animationSettings,
    configureAnimation(patch: ProgressPatch) { settings = configureProgress(settings, patch); animationSettings.set(settings); lastFrame = -Infinity; publish(); },
    resetAnimation() { settings = configureProgress(DEFAULT_PROGRESS_SETTINGS, {}); animationSettings.set(settings); lastFrame = -Infinity; publish(); },
    setReducedMotion(value: boolean) { reducedMotion = value; animation.clear(); animatedNotice = null; lastFrame = -Infinity; publish(); },
    setVisible(value: boolean) {
      if (pageVisible === value) return;
      if (!value) hiddenAt = now(); else animation.resume(now(), now() - hiddenAt);
      pageVisible = value; lastFrame = -Infinity; publish();
    },
    diagnostics() { return { ...settings, reducedMotion, measurements: Object.fromEntries([...timings].map(([task, value]) =>
      [task, { samples: value.samples, meanMs: Math.round(value.totalMs / value.samples), lastMs: value.lastMs }])) }; },
    observe(id: string, observation: Observation) {
      if (!active) return;
      const previous = entries.get(id);
      if (observation.state === 'ready' || observation.state === 'idle') {
        if (previous && observation.state === 'ready' && previous.state === 'loading' && previous.context === observation.context) {
          const elapsed = Math.max(0, now() - previous.started), stats = timings.get(previous.kind) ?? { samples: 0, totalMs: 0, lastMs: 0 };
          timings.set(previous.kind, { samples: stats.samples + 1, totalMs: stats.totalMs + elapsed, lastMs: Math.round(elapsed) });
          animation.complete(previous.order, now(), settings);
        } else if (previous) { animation.cancel(previous.order); animatedNotice = null; lastFrame = -Infinity; }
        entries.delete(id); publish(); return;
      }
      const same = previous?.context === observation.context && previous.state === observation.state && previous.kind === observation.kind && previous.label === observation.label;
      if (previous && !same) {
        const nextPhase = previous.context === observation.context && previous.state === 'loading' && observation.state === 'loading';
        if (nextPhase) animation.complete(previous.order, now(), settings);
        else { animation.cancel(previous.order); animatedNotice = null; lastFrame = -Infinity; }
      }
      const progressChanged = previous?.progress?.ready !== observation.progress?.ready || previous?.progress?.total !== observation.progress?.total;
      const iteration = previous?.context === observation.context && !(previous.state === 'error' && observation.state === 'loading') ? previous.iteration : (iterations.get(id) ?? 0) + 1;
      iterations.set(id, iteration);
      entries.set(id, { ...observation, started: same ? previous.started : now(),
        progressed: same && !progressChanged ? previous.progressed : now(), order: same ? previous.order : ++sequence, iteration });
      const batchGroup = group(observation.kind);
      if (!same && observation.state === 'loading' && batchGroup) {
        const batch = batches.get(batchGroup) ?? [];
        batch.push(sequence); batches.set(batchGroup, batch);
      }
      publish();
    },
    warning(id: string, issue: MapIssue | null, context = '') {
      if (!issue) { entries.delete(id); publish(); return; }
      if (!active) return;
      const previous = entries.get(id);
      entries.set(id, { state: 'error', kind: 'tiles', context, issue,
        started: previous?.started ?? now(), progressed: now(), order: previous?.order ?? ++sequence, iteration: 1 });
      publish();
    },
    clear(id: string) { const previous = entries.get(id); if (previous) animation.cancel(previous.order); entries.delete(id); animatedNotice = null; lastFrame = -Infinity; publish(); },
    setActive(value: boolean) { active = value; if (!value) { entries.clear(); animation.clear(); animatedNotice = null; loadingSelection = null; } publish(); },
    setOffline(value: boolean) { offline = value; publish(); },
    tick: publish,
    destroy() { active = false; entries.clear(); animation.clear(); animatedNotice = null; publish(); },
  };
}
export type MapStatus = ReturnType<typeof createMapStatus>;

export function classifyMapFailure(error: unknown, fallback: MapIssue): MapIssue {
  if (!error || typeof error !== 'object') return fallback;
  const value = error as { kind?: string; status?: number; code?: string };
  if (value.code === 'search_timed_out') return 'search-timeout';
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
    return values[Math.min(values.length - 1, Math.floor(values.length * .9))]! > MAP_STATUS_TIMING.slowFrame;
  }
}
