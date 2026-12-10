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

type Options = {
  enabled(): boolean; threshold(): number; cutoff(): number;
  beforeChange(expanding: boolean): void;
  onChange(expanded: boolean, count: number | null): void;
};
/** Coordinate-only viewport policy. The full hierarchy is never rebuilt here. */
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
  private coverage: [number, number, number, number] | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private eligibleSince: number | undefined;
  constructor(private map: MapLibreMap, private options: Options) {
    map.on('move', this.move); map.on('moveend', this.move); map.on('zoomend', this.move); map.on('resize', this.move);
    map.on('sourcedata', this.sourceReady);
    this.refresh();
  }
  private report(expanded: boolean, count: number | null) {
    if (expanded !== this.expanded || count !== this.count) { this.expanded = expanded; this.count = count; this.options.onChange(expanded, count); }
  }
  private sourceReady = (event: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (event.sourceId === 'locations' && event.isSourceLoaded) this.refresh();
  };
  private move = () => { this.refresh(); };
  refresh(force = false): void {
    if (this.disposed) return;
    if (force) { this.generation++; this.signature = ''; this.eligibleSince = undefined; }
    if (this.timer === undefined) this.timer = setTimeout(() => { this.timer = undefined; void this.update(); }, 120);
  }
  invalidate(): void {
    this.generation++; this.signature = ''; this.eligibleSince = undefined;
    void this.clear();
  }
  private source(): GeoJSONSource | undefined { return this.map.getSource('locations') as GeoJSONSource | undefined; }
  private pose(): string {
    const m = this.map, c = m.getCenter(), canvas = m.getCanvas();
    return JSON.stringify([c.lng, c.lat, m.getZoom(), m.getPitch(), m.getBearing(), canvas.clientWidth, canvas.clientHeight, this.options.threshold()]);
  }
  private notifyTiles(source: GeoJSONSource, expanding: boolean | null): void {
    if (expanding !== null) this.options.beforeChange(expanding);
    // Same content-change event used by GeoJSONSource, retaining old tile pixels
    // until replacement tiles paint. Worker tile parse caches were invalidated.
    source.fire('data', { dataType: 'source', sourceDataType: 'content' });
    this.map.triggerRepaint();
  }
  private clear(): Promise<void> {
    return this.clearing ??= this.restore().finally(() => { this.clearing = undefined; });
  }
  private async restore(): Promise<void> {
    const source = this.source();
    if (source && this.token && this.displayActive) {
      this.displayActive = false;
      try {
        const changed = await nativeViewportRequest(source, { action: 'display', token: this.token, serial: ++nextSerial, ordinals: null });
        if (changed === true && this.source() === source) {
          if (!this.disposed) this.notifyTiles(source, false);
          else source.fire('data', { dataType: 'source', sourceDataType: 'content' });
        }
      } catch { /* A replacement source already defaults to its full hierarchy. */ }
    }
    this.coverage = undefined; this.displaySignature = '';
    if (!this.disposed) this.report(false, null);
  }
  private async update(): Promise<void> {
    if (this.disposed) return;
    if (this.clearing) await this.clearing;
    if (this.disposed) return;
    if (this.pending) { this.refresh(); return; }
    const map = this.map, source = this.source();
    if (!source || !this.options.enabled() || this.options.threshold() <= 0 || map.getZoom() >= this.options.cutoff()) {
      await this.clear(); return;
    }
    // Zoom owns the existing quiet/checkpoint animation policy. A pure pan
    // can continue while this separate viewport policy updates.
    const current = map.getBounds();
    if (this.expanded && this.coverage && (current.getWest() < this.coverage[0] || current.getEast() > this.coverage[2] || current.getSouth() < this.coverage[1] || current.getNorth() > this.coverage[3])) await this.clear();
    if (map.isZooming()) { this.refresh(); return; }
    const pose = this.pose();
    if (pose === this.signature) return;
    const bounds = map.getBounds(), west = bounds.getWest(), east = bounds.getEast(), south = bounds.getSouth(), north = bounds.getNorth();
    const dx = (east - west) * .25, dy = (north - south) * .25;
    const queryBounds: [number, number, number, number] = [west - dx, Math.max(-90, south - dy), east + dx, Math.min(90, north + dy)];
    const generation = this.generation;
    this.pending = true;
    try {
      const result = await nativeViewportRequest(source, { action: 'query', bounds: queryBounds }) as ViewportResult | null;
      if (this.disposed || generation !== this.generation || source !== this.source() || pose !== this.pose()) { this.refresh(); return; }
      if (!result || typeof result !== 'object' || !Array.isArray(result.points) || !Number.isSafeInteger(result.token)) return;
      this.token = result.token;
      const canvas = map.getCanvas(), limit = this.options.threshold();
      const count = viewportCoordinateCount(result.points, [west, east], canvas.clientWidth, canvas.clientHeight, point => map.project(point), limit);
      if (!result.complete || count > limit) { await this.clear(); this.signature = pose; this.report(false, count > limit ? count : null); this.eligibleSince = undefined; return; }
      this.eligibleSince ??= performance.now();
      if (!this.expanded && performance.now() - this.eligibleSince < 150) { this.refresh(); return; }
      const ordinals = result.points.map(point => point.ordinal).sort((a, b) => a - b), next = result.token + ':' + ordinals.join(',');
      if (!this.expanded || next !== this.displaySignature) {
        const applied = await nativeViewportRequest(source, { action: 'display', token: result.token, serial: ++nextSerial, ordinals });
        if (applied === true) this.displayActive = true;
        if (generation !== this.generation || this.disposed || source !== this.source() || pose !== this.pose()) {
          await this.clear(); this.refresh(); return;
        }
        if (applied !== true) { this.refresh(true); return; }
        const expanding = this.expanded ? null : true;
        this.notifyTiles(source, expanding);
        this.report(true, count); this.displaySignature = next; this.coverage = queryBounds;
      } else this.report(true, count);
      this.signature = pose;
    } catch { this.signature = ''; /* Keep the last valid scene; retry after native source readiness. */ }
    finally { this.pending = false; }
  }
  dispose(): void {
    this.disposed = true; this.generation++; clearTimeout(this.timer);
    this.map.off('move', this.move); this.map.off('moveend', this.move); this.map.off('zoomend', this.move); this.map.off('resize', this.move);
    this.map.off('sourcedata', this.sourceReady);
    void this.clear();
  }
}
