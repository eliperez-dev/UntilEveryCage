import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { nativeViewportRequest, type ViewportPoint, type ViewportResult } from './nativeViewportIndex';

export function viewportCoordinateCount(points: readonly ViewportPoint[], bounds: [number, number], width: number, height: number,
  project: (coordinate: [number, number]) => { x: number; y: number }, limit: number): number {
  let count = 0;
  for (const point of points) {
    const [lon, lat] = point.coordinates;
    const first = Math.max(-16, Math.floor((bounds[0] - lon) / 360) - 1), last = Math.min(16, Math.ceil((bounds[1] - lon) / 360) + 1);
    for (let copy = first; copy <= last; copy++) {
      const p = project([lon + copy * 360, lat]);
      if (Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height && ++count > limit) return count;
    }
  }
  return count;
}

let nextSerial = Date.now();
const VIEWPORT_SETTLE_MS = 180;
const ZOOM_QUIET_MS = 150;
type Bounds = [number, number, number, number];
type Options = {
  enabled(): boolean; threshold(): number; cutoff(): number;
  beforeChange(expanding: boolean): void;
  onPending?(pending: boolean): void;
  onChange(expanded: boolean, count: number | null): void;
};
const contains = (outer: Bounds, inner: Bounds) => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];
const padded = (bounds: Bounds, margin: number): Bounds => {
  const dx = (bounds[2] - bounds[0]) * margin, dy = (bounds[3] - bounds[1]) * margin;
  return [bounds[0] - dx, Math.max(-90, bounds[1] - dy), bounds[2] + dx, Math.min(90, bounds[3] + dy)];
};
/** A display decision is separate from its geographic buffer. Panning refreshes
 * raw tiles directly; only an actual density change switches the hierarchy. */
export class ViewportClusteringController {
  private generation = 0;
  private token = 0;
  private pending = false;
  private displayActive = false;
  private clearing: Promise<void> | undefined;
  private expanded = false;
  private count: number | null = null;
  private signature = '';
  private displaySignature = '';
  private coverage: Bounds | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private decision: boolean | undefined;
  private decisionSince = 0;
  private lastZoomAt = -Infinity;
  private holding = false;
  constructor(private map: MapLibreMap, private options: Options) {
    map.on('move', this.move); map.on('moveend', this.move); map.on('resize', this.move);
    map.on('zoomstart', this.zoom); map.on('zoom', this.zoom); map.on('zoomend', this.move);
    map.on('sourcedata', this.sourceReady);
    this.refresh();
  }
  private eligible(): boolean { return this.options.enabled() && this.options.threshold() > 0; }
  private hold(pending: boolean): void {
    if (this.holding === pending) return;
    this.holding = pending; this.options.onPending?.(pending);
  }
  private report(expanded: boolean, count: number | null) {
    if (expanded !== this.expanded || count !== this.count) {
      this.expanded = expanded; this.count = count; this.options.onChange(expanded, count);
    }
  }
  private sourceReady = (event: { sourceId?: string; isSourceLoaded?: boolean; sourceDataType?: string }) => {
    if (event.sourceId !== 'locations') return;
    if (event.sourceDataType === 'metadata') this.signature = '';
    if (event.isSourceLoaded) this.refresh();
  };
  private move = () => { this.refresh(); };
  private zoom = () => {
    this.lastZoomAt = performance.now(); this.signature = ''; this.decision = undefined;
    this.hold(this.eligible() && this.map.getZoom() < this.options.cutoff()); this.refresh();
  };
  refresh(force = false): void {
    if (this.disposed) return;
    if (force) { this.generation++; this.signature = ''; this.decision = undefined; }
    if (this.timer === undefined) this.timer = setTimeout(() => { this.timer = undefined; void this.update(); }, 120);
  }
  invalidate(): void {
    this.generation++; this.signature = ''; this.decision = undefined; this.hold(false);
    // The caller immediately replaces the source data. Restoring its old full
    // hierarchy here could repaint stale records during that replacement.
    this.token = 0; this.displayActive = false; this.coverage = undefined; this.displaySignature = '';
    this.report(false, null);
  }
  private source(): GeoJSONSource | undefined { return this.map.getSource('locations') as GeoJSONSource | undefined; }
  private bounds(): Bounds {
    const b = this.map.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }
  private pose(): string {
    const m = this.map, c = m.getCenter(), canvas = m.getCanvas();
    return JSON.stringify([c.lng, c.lat, m.getZoom(), m.getPitch(), m.getBearing(), canvas.clientWidth, canvas.clientHeight, this.options.threshold()]);
  }
  private notifyTiles(source: GeoJSONSource): void {
    source.fire('data', { dataType: 'source', sourceDataType: 'content' });
    this.map.triggerRepaint();
  }
  private clear(animate: boolean): Promise<void> {
    return this.clearing ??= this.restore(animate).finally(() => { this.clearing = undefined; });
  }
  private async restore(animate: boolean): Promise<void> {
    const source = this.source(), generation = this.generation;
    if (source && this.token && this.displayActive) {
      // Arm before the worker can serve even one tile from the next hierarchy.
      if (animate && !this.disposed) this.options.beforeChange(false);
      this.displayActive = false;
      try {
        const changed = await nativeViewportRequest(source, { action: 'display', token: this.token, serial: ++nextSerial, ordinals: null });
        if (!this.disposed && generation === this.generation) this.report(false, null);
        if (changed === true && generation === this.generation && this.source() === source) this.notifyTiles(source);
      } catch { /* A replacement source already defaults to its full hierarchy. */ }
    }
    if (generation === this.generation) {
      this.displayActive = false; this.coverage = undefined; this.displaySignature = '';
      if (!this.disposed) this.report(false, null);
    }
  }
  private async update(): Promise<void> {
    if (this.disposed) return;
    if (this.clearing) await this.clearing;
    if (this.disposed) return;
    if (this.pending) { this.refresh(); return; }
    const map = this.map, source = this.source();
    if (!source || !this.eligible()) {
      this.decision = undefined; await this.clear(false); this.hold(false); return;
    }
    if (map.isZooming()) {
      this.hold(true);
      // Keep the raw scene across the native cutoff. If zooming reveals new
      // space, read its density before deciding whether the hierarchy changes.
      if (!this.displayActive || this.coverage && contains(this.coverage, this.bounds())) { this.refresh(); return; }
    }
    if (!map.isZooming() && performance.now() - this.lastZoomAt < ZOOM_QUIET_MS) { this.hold(true); this.refresh(); return; }
    const pose = this.pose();
    if (pose === this.signature) { this.hold(false); return; }
    const generation = this.generation;
    let queryBounds = padded(this.bounds(), .5);
    this.pending = true;
    try {
      let result = await nativeViewportRequest(source, { action: 'query', bounds: queryBounds }) as ViewportResult | null;
      if (this.disposed || generation !== this.generation || source !== this.source()) return;
      if (map.isZooming() && !this.displayActive || !contains(queryBounds, this.bounds())) { this.refresh(); return; }
      if (!result || typeof result !== 'object' || !Array.isArray(result.points) || !Number.isSafeInteger(result.token)) return;
      // Dense neighbors outside the window must not make a sparse window look
      // dense merely because its optional drawing buffer exceeded the cap.
      if (!result.complete) {
        queryBounds = padded(this.bounds(), .02);
        result = await nativeViewportRequest(source, { action: 'query', bounds: queryBounds }) as ViewportResult | null;
        if (this.disposed || generation !== this.generation || source !== this.source()) return;
        if (map.isZooming() && !this.displayActive || !contains(queryBounds, this.bounds())) { this.refresh(); return; }
        if (!result || typeof result !== 'object' || !Array.isArray(result.points) || !Number.isSafeInteger(result.token)) return;
      }
      if (result.token !== this.token && typeof result.expanded === 'boolean') {
        this.displayActive = result.expanded;
        if (!result.expanded) { this.coverage = undefined; this.displaySignature = ''; this.report(false, null); }
      }
      this.token = result.token;
      const canvas = map.getCanvas(), bounds = this.bounds(), limit = this.options.threshold();
      const count = viewportCoordinateCount(result.points, [bounds[0], bounds[2]], canvas.clientWidth, canvas.clientHeight, point => map.project(point), limit);
      const nativeRaw = map.getZoom() >= this.options.cutoff();
      const target = result.complete && (nativeRaw || count <= limit);
      if (!target && (nativeRaw || map.isZooming())) {
        // Dense newly revealed space returns to the native hierarchy under
        // the current zoom hold. Above the cutoff that hierarchy is also raw.
        await this.clear(false); this.decision = undefined;
        this.report(false, count > limit ? count : null); this.signature = this.pose();
        this.refresh(); return;
      }
      if (target !== this.expanded) {
        if (this.decision !== target) { this.decision = target; this.decisionSince = performance.now(); }
        if (performance.now() - this.decisionSince < VIEWPORT_SETTLE_MS) { this.hold(true); this.refresh(); return; }
      } else this.decision = undefined;
      const evaluatedPose = this.pose();
      if (!target) {
        this.hold(true); await this.clear(true);
        this.report(false, count > limit ? count : null);
      } else {
        const ordinals = result.points.map(point => point.ordinal).sort((a, b) => a - b);
        const next = result.token + ':' + ordinals.join(',');
        const reuseBuffer = this.displayActive && this.coverage && contains(this.coverage, queryBounds);
        if (!reuseBuffer && (!this.displayActive || next !== this.displaySignature)) {
          this.hold(true);
          if (!this.expanded && !nativeRaw) this.options.beforeChange(true);
          const applied = await nativeViewportRequest(source, { action: 'display', token: result.token, serial: ++nextSerial, ordinals });
          if (applied === true && this.token === result.token) this.displayActive = true;
          if (generation !== this.generation || this.disposed || source !== this.source()) {
            if (this.token === result.token) await this.clear(false);
            return;
          }
          if (applied !== true) { this.refresh(true); return; }
          // A camera change during this RPC is not a data invalidation. Keep
          // the valid raw scene and refresh its buffer without reclustering.
          this.report(true, count); this.displaySignature = next; this.coverage = queryBounds;
          this.notifyTiles(source);
        } else {
          this.report(true, count);
          // Do not shrink a valid buffer when zooming in. It already contains
          // every needed point and supplies raw arrivals when zooming back out.
          if (!reuseBuffer) this.coverage = queryBounds;
        }
      }
      this.decision = undefined;
      this.signature = evaluatedPose;
      if (evaluatedPose !== this.pose()) this.refresh();
    } catch { this.signature = ''; this.decision = undefined; /* Retain the last valid scene. */ }
    finally {
      this.pending = false;
      if (!this.disposed) this.hold(this.eligible() && (map.isZooming() && map.getZoom() < this.options.cutoff()
        || this.decision !== undefined && this.decision !== this.expanded));
    }
  }
  dispose(): void {
    this.disposed = true; this.generation++; clearTimeout(this.timer); this.hold(false);
    this.map.off('move', this.move); this.map.off('moveend', this.move); this.map.off('resize', this.move);
    this.map.off('zoomstart', this.zoom); this.map.off('zoom', this.zoom); this.map.off('zoomend', this.move);
    this.map.off('sourcedata', this.sourceReady);
    void this.clear(false);
  }
}
