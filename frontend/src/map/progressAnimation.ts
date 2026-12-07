import type { MapTask } from './status';

export type ProgressSettings = Readonly<{
  enabled: boolean; tickHz: number; renderHz: number; holdMs: number; ceiling: number; marginPercent: number;
  expectedMs: Readonly<Record<MapTask, number>>;
}>;
export const DEFAULT_PROGRESS_SETTINGS: ProgressSettings = {
  enabled: true, tickHz: 200, renderHz: 30, holdMs: 50, ceiling: 90, marginPercent: 15,
  // Live cold/warm browser sample; rounded upward to 50 ms before the margin.
  // Module/restore and unmeasured tile fallback share related measured stages.
  expectedMs: { map: 550, dataset: 550, locations: 1050, results: 300, details: 150, filters: 150, pins: 5250, restore: 5250, tiles: 1200, terrain: 1200 },
};
export type ProgressPatch = Partial<Omit<ProgressSettings, 'expectedMs'>> & { expectedMs?: Partial<Record<MapTask, number>> };
const bounded = (value: number | undefined, previous: number, min: number, max: number) =>
  value !== undefined && Number.isFinite(value) ? Math.round(Math.max(min, Math.min(max, value))) : previous;
export function configureProgress(previous: ProgressSettings, patch: ProgressPatch): ProgressSettings {
  return {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : previous.enabled,
    tickHz: bounded(patch.tickHz, previous.tickHz, 25, 1000), renderHz: bounded(patch.renderHz, previous.renderHz, 10, 60),
    holdMs: bounded(patch.holdMs, previous.holdMs, 0, 500), ceiling: bounded(patch.ceiling, previous.ceiling, 50, 99),
    marginPercent: bounded(patch.marginPercent, previous.marginPercent, 0, 100),
    expectedMs: Object.fromEntries(Object.entries(previous.expectedMs).map(([task, value]) =>
      [task, bounded(patch.expectedMs?.[task as MapTask], value, 50, 30000)])) as Record<MapTask, number>,
  };
}
type Job = { key: number; task: MapTask; label?: string | undefined; zoom?: number | undefined; iteration: number; started: number; updated: number; measured: number | undefined;
  value: number; finished: boolean; shown: boolean; holdAt: number | null };

/** A logical 1%-per-tick clock, evaluated at the display rate, never a 200 Hz timer. */
export class ProgressAnimation {
  private jobs = new Map<number, Job>();
  private current: number | null = null;
  private hasShown = false;
  private advance(job: Job, at: number, settings: ProgressSettings) {
    const estimate = Math.min(settings.ceiling, (at - job.started) * 100 / (settings.expectedMs[job.task] * (1 + settings.marginPercent / 100)));
    const target = job.finished ? 100 : job.measured ?? estimate;
    const distance = Math.max(0, at - job.updated) * settings.tickHz / 1000;
    const previous = job.value;
    job.value = target >= previous ? Math.min(target, previous + distance) : Math.max(target, previous - distance);
    job.updated = at;
  }
  loading(key: number, task: MapTask, started: number, measured: number | undefined, at: number, settings: ProgressSettings, metadata: { label?: string | undefined; zoom?: number | undefined; iteration: number } = { iteration: 1 }) {
    let job = this.jobs.get(key);
    if (!job) {
      const value = measured === undefined ? Math.min(settings.ceiling, Math.max(0, at - started) * 100 / (settings.expectedMs[task] * (1 + settings.marginPercent / 100))) : Math.min(99, Math.max(0, measured));
      job = { key, task, ...metadata, started, updated: at, measured, value, finished: false, shown: false, holdAt: null };
      this.jobs.set(key, job);
    } else {
      this.advance(job, at, settings);
      job.measured = measured === undefined ? undefined : Math.min(99, Math.max(0, measured));
      job.label = metadata.label;
      job.zoom = metadata.zoom;
      if (!job.shown) job.value = job.measured ?? Math.min(settings.ceiling, Math.max(0, at - started) * 100 / (settings.expectedMs[task] * (1 + settings.marginPercent / 100)));
    }
  }
  complete(key: number, at: number, settings: ProgressSettings) {
    const job = this.jobs.get(key); if (!job) return;
    if (!job.shown) { this.jobs.delete(key); return; }
    this.advance(job, at, settings); job.finished = true; job.updated = at;
  }
  cancel(key: number) { this.jobs.delete(key); if (this.current === key) this.current = null; }
  clear() { this.jobs.clear(); this.current = null; this.hasShown = false; }
  resume(at: number, hiddenMs: number) {
    for (const job of this.jobs.values()) { job.updated = at; if (job.holdAt !== null) job.holdAt += hiddenMs; }
  }
  present(eligible: readonly number[], at: number, settings: ProgressSettings) {
    for (const job of this.jobs.values()) this.advance(job, at, settings);
    let job = this.current === null ? undefined : this.jobs.get(this.current);
    if (job?.finished && job.value >= 100) {
      if (job.holdAt === null) job.holdAt = at;
      else if (at - job.holdAt >= settings.holdMs) { this.cancel(job.key); job = undefined; }
    }
    if (!job || !job.finished && !eligible.includes(job.key)) {
      job = eligible.map(key => this.jobs.get(key)).find(Boolean);
      this.current = job?.key ?? null;
    }
    if (!job) return null;
    if (!job.shown && !this.hasShown && job.measured === undefined) job.value = 0;
    this.hasShown = true;
    job.shown = true;
    return { key: job.key, task: job.task, label: job.label, iteration: job.iteration, zoom: job.zoom,
      percent: Math.floor(job.value + 1e-7), estimated: !job.finished && job.measured === undefined };
  }
  get finishing() { return [...this.jobs.values()].some(job => job.finished); }
}
