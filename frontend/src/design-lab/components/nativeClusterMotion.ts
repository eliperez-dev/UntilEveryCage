/** A bounded visual bridge between native Supercluster levels. Never changes source data. */
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { MercatorCoordinate } from 'maplibre-gl';
import { CATEGORY_PRIMARY_BY_SOURCE_KEY, CATEGORY_PIN_IMAGES } from '../../features/locations/categoryPresentation';
import { readNativeClusterLineage } from '../../map/nativeClusterLineage';
import { prepareMotionFeatureState } from '../../map/prepareMotionFeatureState';
import { readNativeCheckpoint } from '../../map/nativeClusterCheckpoint';
import { nativeClusterParents } from '../../map/nativeClusterMetadata';
import { OVERLAP_BADGE_LAYER, OVERLAP_BADGE_SOURCE, OVERLAP_SHADOW_LAYER, SHARED_POINT_PIN_IMAGE_PREFIX, SHARED_POINT_PIN_SCALE } from './publicPinOverlap';
import { resizeMotionCanvas } from './mapSurfaceMotion';

export const DEFAULT_CLUSTER_MOTION_MS = 300;
export const DEFAULT_CLUSTER_COOLDOWN_MS = 800;
export const DEFAULT_CLUSTER_MOTION_LIMIT = 1200;
export const MAX_CLUSTER_MOTION_LIMIT = 2000;
export const DEFAULT_CLUSTER_IDLE_MS = 150;
export const CLUSTER_CHECKPOINT_ZOOMS = 3;
const NATIVE_PAINT_DEADLINE_MS = 500;
const SOURCE_READY_DEADLINE_MS = 2000;
export const CLUSTER_MOTION_HIDDEN_STATE = '__uecClusterMotionHidden';
export type ClusterMotionState = 'idle' | 'holding' | 'settling' | 'pairing' | 'playing' | 'complete' | 'unchanged' | 'density-limit' | 'missing-artwork' | 'source-timeout' | 'pairing-timeout' | 'no-lineage' | 'interrupted' | 'data-change' | 'disabled' | 'cooldown';
const LAYERS = ['clusters', 'v1-source-pins', 'approx-reference-pins', 'approx-reference-points', OVERLAP_BADGE_LAYER] as const;
const MASK_LAYERS = [...LAYERS, 'v1-source-shadows', 'approx-reference-shadows', 'shared-cluster-shadows', 'aggregate-count', OVERLAP_SHADOW_LAYER];
const MASK_PREPARE_LAYER = 'uec-cluster-motion-state';
type Properties = Record<string, unknown>;
type Node = { key: string; id?: string | number; source?: string; coordinates: [number, number]; properties: Properties; layer: string; ancestors?: string[] | undefined };
type Pair = { parent: Node; child: Node };
type Motion = { direction: 'split' | 'merge'; pairs: Pair[]; parents: Node[]; appearing: Node[]; participantKeys: ReadonlySet<string>; startedAt?: number; completedAt?: number };
type Options = { getMap: () => MapLibreMap | undefined; reducedMotion: () => boolean; enabled: () => boolean; duration: () => number; limit: () => number; idleDelay?: () => number; cooldown?: () => number; onState?: (state: ClusterMotionState) => void };
type DrawMark = [node: Node, from: Node, to: Node, progress: number, opacity: number];
type PlacedMark = { cluster: boolean; image: { canvas: HTMLCanvasElement; pixelRatio: number };
  positions: { x: number; y: number; size: number; width: number; height: number; perspective: number }[] };

function someMarkCell(x: number, y: number, width: number, height: number, visit: (cell: string) => boolean): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const cellSize = 48;
  for (let row = Math.floor(y / cellSize); row <= Math.floor((y + height) / cellSize); row++)
    for (let col = Math.floor(x / cellSize); col <= Math.floor((x + width) / cellSize); col++)
      if (visit(`${col},${row}`)) return true;
  return false;
}

/** The same stable identity exists in native children and rendered features. */
export function clusterMotionKey(properties: Properties): string | null {
  if (typeof properties.cluster_id === 'number') return `c:${properties.cluster_id}`;
  const key = properties.key ?? properties.id ?? properties.facility_id;
  return typeof key === 'string' || typeof key === 'number' ? `p:${key}` : null;
}

export function clusterMotionImage(properties: Properties): string {
  if (properties.sharedPointKey) return SHARED_POINT_PIN_IMAGE_PREFIX + Number(properties.representedCount ?? properties.count ?? properties.point_count);
  if (typeof properties.cluster_id === 'number') {
    const count = Number(properties.representedCount ?? properties.point_count);
    return `cluster-${count >= 1001 ? 'very-high' : count >= 100 ? 'high' : count >= 10 ? 'mid' : 'low'}`;
  }
  let keys = properties.category_keys;
  if (typeof keys === 'string') { try { keys = JSON.parse(keys); } catch { keys = []; } }
  const order = ['slaughter', 'research_and_animal_use', 'processing_and_preparation', 'animal_keeping_and_production', 'other_regulated_premises'] as const;
  const category = order.find(key => Array.isArray(keys) && keys.includes(key)) ?? CATEGORY_PRIMARY_BY_SOURCE_KEY[String(properties.category_key)];
  return CATEGORY_PIN_IMAGES[category ?? 'unclassified'] ?? CATEGORY_PIN_IMAGES.unclassified;
}

/** Keep stable native symbols; only the changing branch belongs to the canvas. */
export function clusterMotionOpacity(original: unknown): unknown[] {
  return ['*', original ?? 1, ['case', ['boolean', ['feature-state', CLUSTER_MOTION_HIDDEN_STATE], false], 0, 1]];
}

/** Native feature state masks all wrapped copies, so the bridge must draw them all. */
export function clusterMotionPaths(from: [number, number], to: [number, number], center: number, bounds?: [number, number]): { from: [number, number]; to: [number, number] }[] {
  const start = from[0] + Math.round((center - from[0]) / 360) * 360;
  // Pick the child's copy relative to its parent, never independently relative
  // to the camera: a branch across the date line must not travel 358 degrees.
  const end = to[0] + Math.round((start - to[0]) / 360) * 360;
  let first = 0, last = 0;
  if (bounds && bounds.every(Number.isFinite)) {
    const padding = Math.max(.5, (bounds[1] - bounds[0]) * .025);
    first = Math.max(-32, Math.ceil((bounds[0] - padding - Math.max(start, end)) / 360));
    last = Math.min(32, Math.floor((bounds[1] + padding - Math.min(start, end)) / 360));
  }
  const paths: { from: [number, number]; to: [number, number] }[] = [];
  for (let copy = first; copy <= last; copy++) paths.push({ from: [start + copy * 360, from[1]], to: [end + copy * 360, to[1]] });
  return paths;
}

export function clusterMotionPaintOrder(pairs: Pair[], before: ReadonlyMap<string, Node>, after: ReadonlyMap<string, Node>, direction: 'split' | 'merge'): { parents: Node[]; pairs: Pair[] } {
  const parentOrder = new Map([...(direction === 'split' ? before : after).keys()].map((key, index) => [key, index]));
  const childOrder = new Map([...(direction === 'split' ? after : before).keys()].map((key, index) => [key, index]));
  return {
    parents: [...new Map(pairs.map(({ parent }) => [parent.key, parent])).values()]
      .sort((a, b) => (parentOrder.get(b.key) ?? 0) - (parentOrder.get(a.key) ?? 0)),
    pairs: [...pairs].sort((a, b) => (childOrder.get(b.child.key) ?? 0) - (childOrder.get(a.child.key) ?? 0)),
  };
}

export class NativeClusterMotionController {
  private canvas: HTMLCanvasElement | undefined;
  private frame: number | undefined;
  private generation = 0;
  private before: Map<string, Node> | undefined;
  private presentNodes = new Map<string, Node>();
  private maskScope: { keys: ReadonlySet<string>; retain: boolean } | undefined;
  private hidden = new Map<string, string | number>();
  private hiddenSources = new Map<string, string>();
  private repaintQueued = false;
  private repaintPrepared = false;
  private afterPaint: (() => void)[] = [];
  private heldDrawn = false;
  private footprint: [number, number, number, number] | undefined;
  private heldAncestors = new Set<string>();
  private unknownHeldAncestry = false;
  private motion: Motion | undefined;
  private lastCompletedAt = -Infinity;
  private checkpointPending = false;
  private queued = false;
  private targetZoom = 0;
  private pending = false;
  private checkpointTarget: number | undefined;
  private armed = false;
  private settleTimeout: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private settledAt: number | undefined;
  private placementStartedAt: number | undefined;
  private placementSignature: string | undefined;
  private after: Map<string, Node> | undefined;
  private zoom = 0;
  private lastCameraZoom = 0;
  private direction: number | undefined;
  private displayDirection: 'split' | 'merge' | undefined;
  private displayPending = false;
  private images = new Map<string, { canvas: HTMLCanvasElement; pixelRatio: number }>();
  private labels = new Map<string, HTMLCanvasElement>();
  private composited = new Map<string, Node>();
  private preparing = false;
  private projected = new Map<string, { x: number; y: number }>();
  private frameCenter = 0;
  private frameWorldBounds: [number, number] | undefined;
  private frameWidth = 0;
  private frameHeight = 0;
  private frameScales = new Map<string, number>();
  private perspectives = new Map<string, number>();
  private frameProjection: { matrix: ArrayLike<number>; distance: number } | undefined;
  private drawnMarks = new Map<Node, PlacedMark>();
  private handoff: { map: MapLibreMap; listener: () => void; finish: () => void } | undefined;

  constructor(private readonly options: Options) {}

  attach(parent: HTMLElement): void {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'native-cluster-motion';
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '3' });
    parent.append(this.canvas);
    this.canvas.getContext('2d', { willReadFrequently: true });
    // Allocate the overlay and initialize its label font during map startup,
    // instead of paying that graphics/font setup cost in the first zoom frame.
    const rect = parent.getBoundingClientRect();
    if (rect.width && rect.height) {
      const context = resizeMotionCanvas(this.canvas, rect.width, rect.height, Math.min(2, window.devicePixelRatio || 1));
      if (context) {
        context.font = '700 12px "Open Sans", sans-serif'; context.textBaseline = 'top';
        context.fillText('0123456789', 0, 0); context.clearRect(0, 0, rect.width, rect.height);
      }
    }
  }

  /** Install once with the layers, rather than relayout native tiles per zoom. */
  configureLayers(): void {
    const map = this.options.getMap(); if (!map) return;
    if (!map.getLayer(MASK_PREPARE_LAYER) && map.getLayer('clusters')) {
      map.addLayer({ id: MASK_PREPARE_LAYER, type: 'custom', renderingMode: '2d',
        prerender: () => this.onRender('before'), render: () => {},
      }, 'clusters');
    }
    for (const layer of MASK_LAYERS) {
      if (!map.getLayer(layer)) continue;
      for (const property of ['icon-opacity', 'text-opacity'] as const) {
        const original = map.getPaintProperty(layer, property);
        if (JSON.stringify(original)?.includes(CLUSTER_MOTION_HIDDEN_STATE)) continue;
        map.setPaintProperty(layer, property, clusterMotionOpacity(original) as never);
      }
    }
  }

  onMoveStart(): void {
    // Panning and rotation only reproject the held scene. They must not restart
    // the zoom quiet timer or invalidate an in-flight hierarchy read.
    this.projected.clear(); this.frameScales.clear(); this.perspectives.clear();
    this.frameProjection = undefined;
  }

  private retarget(): void {
    this.generation++; this.pending = false; this.checkpointTarget = undefined;
    clearTimeout(this.settleTimeout); this.settleTimeout = undefined;
    clearTimeout(this.idleTimer); this.idleTimer = undefined; this.settledAt = undefined;
    this.placementStartedAt = undefined; this.placementSignature = undefined; this.direction = undefined;
    this.lastCameraZoom = this.options.getMap()?.getZoom() ?? this.lastCameraZoom;
    this.report(this.motion ? 'playing' : 'holding'); this.canvas?.setAttribute('data-phase', this.motion ? 'moving' : 'holding');
  }

  onDisplayChange(expanding: boolean): void {
    if (!this.armed || this.motion) this.onZoomStart();
    if (this.armed) this.displayDirection = expanding ? 'split' : 'merge';
  }

  onDisplayPending(pending: boolean): void {
    this.displayPending = pending;
    if (!pending) this.options.getMap()?.triggerRepaint();
  }

  onZoomStart(): void {
    this.displayDirection = undefined;
    this.projected.clear(); this.frameScales.clear(); this.perspectives.clear();
    this.frameProjection = undefined;
    this.handoff?.finish();
    if (this.motion && this.after && this.allowed()) {
      // Finish the short visible cue rather than snapping partially moved pins
      // to their destinations. Its destination becomes the next held scene.
      this.before = this.after; this.zoom = this.targetZoom; this.armed = true; this.queued = true;
      const bounds = this.options.getMap()!.getBounds();
      this.footprint = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
      this.retarget(); this.mask(new Set(this.before.keys()), true); return;
    }
    if (this.armed && this.before && this.allowed()) { if (this.checkpointTarget === undefined) this.retarget(); return; }
    this.cancel(false, 'idle');
    const map = this.options.getMap();
    if (!map || !this.allowed()) { this.report('disabled'); return; }
    this.zoom = map.getZoom();
    this.lastCameraZoom = this.zoom;
    this.before = this.capture();
    const bounds = map.getBounds();
    this.footprint = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
    if (!this.before?.size) { this.before = undefined; this.report('density-limit'); return; }
    if ([...this.before.values()].some(node => !this.image(clusterMotionImage(node.properties)))) { this.before = undefined; this.report('missing-artwork'); return; }
    this.armed = true;
    this.report('holding');
    // Existing identities remain in their native renderer. New descendants are
    // hidden before placement, so they cannot flash at their final destinations.
    this.presentNodes = this.before;
    this.mask(new Set(this.before.keys()), true);
    this.canvas?.setAttribute('data-phase', 'holding');
    this.draw();
  }

  onRender(phase: 'before' | 'after' | 'timer' = 'after'): void {
    if (phase === 'after') {
      if (!this.repaintPrepared) return;
      this.repaintPrepared = false;
      const callbacks = this.afterPaint; this.afterPaint = [];
      for (const callback of callbacks) callback();
      return;
    }
    if (phase === 'timer') {
      this.options.getMap()?.triggerRepaint();
      return;
    }
    this.preparing = true;
    try { this.advanceRender(); } finally { this.preparing = false; }
    if (this.repaintQueued) {
      const map = this.options.getMap();
      if (map) prepareMotionFeatureState(map, ['locations', OVERLAP_BADGE_SOURCE]);
      this.repaintQueued = false; this.repaintPrepared = true;
    }
  }

  private advanceRender(): void {
    // Native paint follows camera/terrain/layout updates. Animation-only RAFs
    // between those paints reuse the same projected positions and icon sizes.
    this.projected.clear(); this.frameScales.clear(); this.perspectives.clear();
    this.frameProjection = undefined;
    if (!this.armed) {
      if (this.motion) {
        const scene = this.capture();
        if (scene) this.presentNodes = scene;
        this.applyMask(); this.draw();
      }
      return;
    }
    if (!this.allowed()) { this.cancel(false, 'disabled'); return; }
    const map = this.options.getMap();
    if (!map) return;
    const delta = map.getZoom() - this.lastCameraZoom;
    if (map.isZooming() && Math.abs(delta) > 0.001) {
      if (this.direction !== undefined && Math.sign(delta) !== this.direction) this.retarget();
      this.direction = Math.sign(delta);
    }
    this.lastCameraZoom = map.getZoom();
    if (this.handoff) return;
    const after = this.capture(), before = this.before;
    if (!after || !before) { this.cancel(false, 'density-limit'); return; }
    // A zoom-out reveals fresh branches while an earlier cue/worker read is
    // still running. Adopt their first native scene immediately, rather than
    // forgetting it until the next checkpoint. Their subsequent parents then
    // use the same hold and lineage path as the original viewport.
    let adopted = false;
    for (const node of after.values()) {
      if (before.size < MAX_CLUSTER_MOTION_LIMIT && !before.has(node.key) && !this.motion?.participantKeys.has(node.key) && !this.relatedToHeld(node)) {
        before.set(node.key, node); adopted = true;
        for (const ancestor of node.ancestors ?? []) this.heldAncestors.add(ancestor);
      }
    }
    this.presentNodes = after;
    if (adopted && this.maskScope?.retain) this.maskScope = { keys: new Set(before.keys()), retain: true };
    this.applyMask();
    // Only claim newly exposed space after its first scene was allowed to
    // paint natively. Do not blanket-mask unseen regions while pairing waits.
    const bounds = map.getBounds?.();
    if (bounds) this.footprint = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
    // Render events run before the browser composites the two canvases. Only
    // originals no longer drawn natively need a geographic hold on the overlay.
    this.draw();
    // Pairing may await the worker while another camera frame arrives. Keep
    // the held marks attached to that frame instead of freezing the overlay.
    if (this.pending) return;
    if (this.motion) {
      if (!map.isZooming()) this.settledAt ??= performance.now();
      return;
    }
    const difference = map.getZoom() - this.zoom;
    if (Math.abs(difference) > CLUSTER_CHECKPOINT_ZOOMS + 1e-6) {
      this.beginTransition(after, this.zoom + Math.sign(difference) * CLUSTER_CHECKPOINT_ZOOMS, true, true);
      return;
    }
    // Density policy and native zoom placement share one held scene. Do not
    // animate an intermediate cluster level just before viewport expansion.
    if (this.displayPending && !map.isZooming()) { this.report('settling'); return; }
    // Both directions wait for zoom quiet and the location source only.
    // Imagery and terrain may continue loading independently.
    const idleDelay = Math.max(0, Math.min(500, this.options.idleDelay?.() ?? DEFAULT_CLUSTER_IDLE_MS));
    if (map.isZooming()) { this.settledAt = undefined; return; }
    this.settledAt ??= performance.now();
    const remaining = Math.max(
      idleDelay - (performance.now() - this.settledAt),
      this.cooldownRemaining(),
    );
    if (remaining > 0) {
      this.report('settling');
      if (this.idleTimer === undefined) this.idleTimer = setTimeout(() => { this.idleTimer = undefined; this.onRender('timer'); }, remaining);
      return;
    }
    if (map.isMoving()) {
      // A pan may keep loading new native tiles. Read the existing hierarchy
      // directly so that source placement cannot turn pan motion into a wait.
      this.beginTransition(after, map.getZoom(), false, true); return;
    }
    if (!this.sourcesReady()) {
      if (this.settleTimeout === undefined) {
        const generation = this.generation;
        this.settleTimeout = setTimeout(() => {
          if (generation !== this.generation) return;
          // Source completion can precede the next native render (notably in
          // Firefox). Use its ready hierarchy rather than aborting a valid cue.
          if (this.sourcesReady()) this.onRender('timer');
          else this.cancel(false, 'source-timeout');
        }, SOURCE_READY_DEADLINE_MS);
      }
      return;
    }
    clearTimeout(this.settleTimeout); this.settleTimeout = undefined;
    if (!this.displayDirection && Math.abs(map.getZoom() - this.zoom) < 0.01) {
      if (!map.isZooming()) this.revealSnapshot();
      return;
    }
    // Worker/source readiness precedes native symbol placement. The first
    // post-zoom frame can still be empty or show the previous tile hierarchy.
    // Confirm a nonempty stable paint instead of treating that as no lineage.
    this.placementStartedAt ??= performance.now();
    const signature = [...after.keys()].sort().join('|');
    if (!after.size || signature !== this.placementSignature) {
      if (performance.now() - this.placementStartedAt! > NATIVE_PAINT_DEADLINE_MS) { this.cancel(false, 'source-timeout'); return; }
      this.placementSignature = signature;
      map.triggerRepaint();
      return;
    }
    if (after.size === before.size && [...after.keys()].every(key => before.has(key))) {
      if (!map.isZooming()) this.revealSnapshot();
      return;
    }
    this.beginTransition(after, map.getZoom());
  }

  private beginTransition(after: Map<string, Node>, sceneZoom: number, checkpoint = false, queryIndex = false): void {
    const before = this.before; if (!before) return;
    if (before.size > this.markLimit() || after.size > this.markLimit()) { this.cancel(false, 'density-limit'); return; }
    const direction = this.displayDirection ?? (sceneZoom > this.zoom ? 'split' : 'merge');
    this.displayDirection = undefined;
    this.pending = true;
    this.checkpointTarget = checkpoint ? sceneZoom : undefined;
    this.report('pairing');
    const generation = this.generation;
    const started = performance.now();
    // Worker replies can wait behind a busy software-rendered browser frame.
    // Use the same bounded paint window for both directions; input stays live.
    const pairingBudget = NATIVE_PAINT_DEADLINE_MS;
    const timeout = setTimeout(() => { if (generation === this.generation && this.pending) this.cancel(false, 'pairing-timeout'); }, pairingBudget);
    const pair = (after: Map<string, Node>) => {
      if (generation !== this.generation) return;
      if ([...after.keys()].every(key => before.has(key))) {
        clearTimeout(timeout); this.pending = false; this.checkpointTarget = undefined;
        if (checkpoint) {
          this.before = after; this.zoom = sceneZoom; this.after = after; this.targetZoom = sceneZoom;
          this.mask(new Set(after.keys()), true); this.report('holding'); this.options.getMap()?.triggerRepaint();
        } else this.revealSnapshot();
        return;
      }
      const pairing = this.findPairs(direction === 'split' ? before : after, direction === 'split' ? after : before);
      void pairing.then(pairs => {
        clearTimeout(timeout);
        if (generation !== this.generation) return;
        this.pending = false; this.checkpointTarget = undefined;
        const participantKeys = new Set(pairs.flatMap(pair => [pair.parent.key, pair.child.key]));
        const appearing = direction === 'merge' ? [...after.values()].filter(node => !before.has(node.key) && !participantKeys.has(node.key) && this.relatedToHeld(node)).reverse() : [];
        for (const node of appearing) participantKeys.add(node.key);
        // A slow worker must never postpone input or make settled pins jump back.
        const visibleMarks = new Set([...after.keys(), ...participantKeys]).size;
        if ((!pairs.length && !appearing.length) || visibleMarks > this.markLimit() || performance.now() - started > pairingBudget || !this.allowed()) { this.cancel(false, !pairs.length ? 'no-lineage' : visibleMarks > this.markLimit() ? 'density-limit' : 'pairing-timeout'); return; }
        const destination = new Map(before);
        for (const { parent, child } of pairs) destination.delete(direction === 'split' ? parent.key : child.key);
        for (const [key, node] of after) destination.set(key, node);
        if (checkpoint && destination.size > MAX_CLUSTER_MOTION_LIMIT) { this.cancel(false, 'density-limit'); return; }
        this.armed = checkpoint;
        this.queued = checkpoint;
        this.after = checkpoint ? destination : after;
        this.targetZoom = sceneZoom;
        this.placementStartedAt = undefined; this.placementSignature = undefined; this.settledAt = undefined;
        this.motion = { direction, ...clusterMotionPaintOrder(pairs, before, after, direction), appearing, participantKeys };
        if (checkpoint) {
          this.before = destination; this.zoom = sceneZoom;
          this.mask(new Set(destination.keys()), true);
        } else this.mask(participantKeys, false);
        this.report('playing');
        this.canvas?.setAttribute('data-phase', 'moving');
        this.canvas?.setAttribute('data-direction', direction);
        // Start the cue in the next native paint, after its mask is prepared.
        // Worker delivery must not expose duplicate native/canvas symbols.
        this.options.getMap()?.triggerRepaint();
      }).catch(() => { clearTimeout(timeout); if (generation === this.generation) this.cancel(false, 'pairing-timeout'); });
    };
    if (queryIndex) void this.readScene(sceneZoom).then(target => {
      if (generation !== this.generation) { clearTimeout(timeout); return; }
      if (!target) { clearTimeout(timeout); this.cancel(false, 'density-limit'); return; }
      pair(target);
    }).catch(() => { clearTimeout(timeout); if (generation === this.generation) this.cancel(false, 'pairing-timeout'); });
    else pair(after);
  }

  private async readScene(zoom: number): Promise<Map<string, Node> | null> {
    const map = this.options.getMap(), source = map?.getSource('locations') as (GeoJSONSource & { roundZoom?: boolean }) | undefined;
    if (!map || !source) return null;
    const bounds = map.getBounds(), x = (bounds.getEast() - bounds.getWest()) * .05, y = (bounds.getNorth() - bounds.getSouth()) * .05;
    const scene = await readNativeCheckpoint(source, { zoom: Math.max(0, source.roundZoom ? Math.round(zoom) : Math.floor(zoom)), limit: this.markLimit(),
      bounds: [bounds.getWest() - x, bounds.getSouth() - y, bounds.getEast() + x, bounds.getNorth() + y] });
    if (!scene) return null;
    const layers = map.getStyle().layers.map(layer => layer.id);
    const nodes: Node[] = scene.map(node => {
      const native = this.presentNodes.get(node.key);
      const reference = ['city', 'city_reference_approximate', 'provider_locality_approximate', 'locality_reference_coarse'].includes(String(node.properties.precision));
      return { ...node, source: node.kind === 'shared' ? OVERLAP_BADGE_SOURCE : 'locations',
        layer: native?.layer ?? (node.kind === 'cluster' ? 'clusters' : node.kind === 'shared' ? OVERLAP_BADGE_LAYER : reference ? 'approx-reference-pins' : 'v1-source-pins') };
    });
    // Match native topmost-first order for the canvas's existing paint sorter.
    const layerOrder = new Map(layers.map((layer, index) => [layer, index]));
    const positions = new Map(nodes.map(node => [node.key, map.project(node.coordinates).y]));
    nodes.sort((a, b) => (layerOrder.get(b.layer) ?? 0) - (layerOrder.get(a.layer) ?? 0)
      || positions.get(b.key)! - positions.get(a.key)! || a.key.localeCompare(b.key));
    return new Map(nodes.map(node => [node.key, node]));
  }

  /** Rotation, new data, style switches and deactivation invalidate all work. */
  cancel(clearImages = false, reason: ClusterMotionState = 'interrupted'): void {
    const retainCanvas = !clearImages && reason !== 'data-change' && (this.hidden.size > 0 || this.heldDrawn || Boolean(this.motion));
    this.generation++; this.armed = false; this.pending = false; this.checkpointTarget = undefined; this.before = undefined; this.queued = false;
    this.presentNodes = new Map();
    clearTimeout(this.settleTimeout); this.settleTimeout = undefined; this.after = undefined;
    clearTimeout(this.idleTimer); this.idleTimer = undefined; this.settledAt = undefined;
    this.placementStartedAt = undefined; this.placementSignature = undefined;
    this.direction = undefined; this.displayDirection = undefined; this.footprint = undefined;
    this.heldAncestors.clear();
    this.projected.clear(); this.frameScales.clear(); this.perspectives.clear();
    this.frameProjection = undefined;
    this.motion = undefined;
    this.checkpointPending = false;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    if (clearImages) this.handoff?.finish();
    // Data/restriction changes discard the old snapshot immediately. Ordinary
    // interruption keeps the last frame until restored native paint is visible.
    this.unmask(retainCanvas);
    if (!retainCanvas) this.clear();
    if (clearImages) { this.images.clear(); this.labels.clear(); }
    this.report(reason);
  }

  /** Index/filter/restriction changes cancel lineage from the previous source. */
  invalidate(): void { this.cancel(false, 'data-change'); }

  onSourceReady(): void {
    if (!this.armed || !this.sourcesReady()) return;
    clearTimeout(this.settleTimeout); this.settleTimeout = undefined;
    this.options.getMap()?.triggerRepaint();
  }

  private report(state: ClusterMotionState): void { this.canvas?.setAttribute('data-state', state); this.options.onState?.(state); }
  private sourcesReady(): boolean {
    const map = this.options.getMap();
    return !!map?.isSourceLoaded('locations') && (!map.getSource(OVERLAP_BADGE_SOURCE) || map.isSourceLoaded(OVERLAP_BADGE_SOURCE));
  }
  private markLimit(): number { return Math.max(50, Math.min(MAX_CLUSTER_MOTION_LIMIT, this.options.limit())); }

  dispose(): void {
    this.cancel(true); this.handoff?.finish();
    const map = this.options.getMap();
    if (map?.getLayer(MASK_PREPARE_LAYER)) map.removeLayer(MASK_PREPARE_LAYER);
    this.repaintQueued = false; this.repaintPrepared = false; this.afterPaint = [];
    this.canvas?.remove(); this.canvas = undefined;
  }

  private allowed(): boolean { return this.options.enabled() && !this.options.reducedMotion() && this.options.duration() > 0; }
  private cooldownRemaining(): number {
    return (this.options.cooldown?.() ?? DEFAULT_CLUSTER_COOLDOWN_MS) - (performance.now() - this.lastCompletedAt);
  }

  /** No hierarchy changed: hand the matching snapshot back without a blank frame. */
  private revealSnapshot(): void {
    this.report('unchanged');
    this.armed = false; this.before = undefined;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.unmask(true);
  }

  private capture(): Map<string, Node> | undefined {
    const map = this.options.getMap();
    if (!map) return;
    const layers = LAYERS.filter(layer => map.getLayer(layer) && map.getLayoutProperty(layer, 'visibility') !== 'none');
    if (!layers.length) return;
    const nodes = new Map<string, Node>();
    for (const feature of map.queryRenderedFeatures({ layers })) {
      const key = clusterMotionKey(feature.properties);
      if (!key || feature.geometry.type !== 'Point' || nodes.has(key)) continue;
      const id = feature.id ?? feature.properties.cluster_id ?? feature.properties.key ?? feature.properties.id ?? feature.properties.facility_id;
      if (typeof id !== 'string' && typeof id !== 'number') continue;
      nodes.set(key, { key, id, source: feature.source, coordinates: feature.geometry.coordinates as [number, number], properties: feature.properties, layer: feature.layer.id, ancestors: nativeClusterParents(feature.properties) });
      if (nodes.size > MAX_CLUSTER_MOTION_LIMIT) return;
    }
    // The count badge represents one native leaf from an exact shared point.
    // Read that leaf's existing tile ancestry even though its individual icon
    // is filtered out. This keeps merges and splits on the same native tree.
    const badges = [...nodes.values()].filter(node => node.layer === OVERLAP_BADGE_LAYER);
    if (badges.length && map.querySourceFeatures) {
      const keys = badges.map(node => node.properties.key as string);
      const features = map.querySourceFeatures('locations', { filter: ['any',
        ['in', ['get', 'key'], ['literal', keys]], ['in', ['get', 'sharedPointKey'], ['literal', keys]],
      ] });
      for (const feature of features) {
        const parents = nativeClusterParents(feature.properties);
        if (!parents) continue;
        const cluster = typeof feature.properties.cluster_id === 'number';
        const key = cluster ? feature.properties.sharedPointKey : feature.properties.key;
        const badge = nodes.get(`p:${key}`);
        if (badge?.layer === OVERLAP_BADGE_LAYER && badge.ancestors === undefined)
          badge.ancestors = cluster ? [`c:${feature.properties.cluster_id}`, ...parents] : parents;
      }
    }
    return nodes;
  }

  private async findPairs(parents: Map<string, Node>, targets: Map<string, Node>): Promise<Pair[]> {
    const pairs: Pair[] = [];
    const unresolved: string[] = [];
    for (const child of targets.values()) {
      if (parents.has(child.key)) continue;
      if (!child.ancestors) {
        unresolved.push(child.key);
        continue;
      }
      for (const key of child.ancestors) {
        const parent = parents.get(key);
        if (!parent) continue;
        pairs.push({ parent, child });
        break;
      }
    }
    if (!unresolved.length) return pairs;
    const source = this.options.getMap()?.getSource('locations') as GeoJSONSource | undefined;
    if (!source) return pairs;
    const generation = this.generation;
    const keys = await readNativeClusterLineage(source, { parents: [...parents.keys()], targets: unresolved });
    if (generation !== this.generation) return [];
    for (const [parentKey, childKey] of keys) {
      const parent = parents.get(parentKey), child = targets.get(childKey);
      if (parent && child) pairs.push({ parent, child });
    }
    return pairs;
  }

  private heldRegionContains(node: Node): boolean {
    if (!this.footprint) return false;
    const [west, south, east, north] = this.footprint;
    const lon = node.coordinates[0] + Math.round(((west + east) / 2 - node.coordinates[0]) / 360) * 360;
    return lon >= west && lon <= east && node.coordinates[1] >= south && node.coordinates[1] <= north;
  }

  private refreshHeldAncestors(): void {
    this.heldAncestors.clear();
    this.unknownHeldAncestry = false;
    for (const node of this.before?.values() ?? []) {
      if (node.ancestors === undefined) this.unknownHeldAncestry = true;
      for (const ancestor of node.ancestors ?? []) this.heldAncestors.add(ancestor);
    }
  }

  private relatedToHeld(node: Node): boolean {
    // An empty chain is a known native root, not missing metadata. Only the
    // compatibility fallback uses the older geographic footprint heuristic.
    return node.ancestors === undefined || this.unknownHeldAncestry ? this.heldRegionContains(node)
      : this.heldAncestors.has(node.key) || node.ancestors.some(key => this.before?.has(key));
  }

  private mask(keys: ReadonlySet<string>, retain: boolean): void {
    this.handoff?.finish();
    this.refreshHeldAncestors();
    this.maskScope = { keys, retain }; this.applyMask();
  }

  private repaint(afterPaint?: () => void): void {
    if (afterPaint) this.afterPaint.push(afterPaint);
    const map = this.options.getMap(); if (!map || this.repaintQueued) return;
    this.repaintQueued = true;
    map.triggerRepaint();
  }

  private applyMask(): void {
    const map = this.options.getMap(), scope = this.maskScope;
    if (!map?.getSource('locations') || !scope) return;
    const next = new Map<string, string | number>();
    const nextSources = new Map<string, string>();
    // Tiles can temporarily drop a participant and place it again mid-cue.
    // Keep its native ID hidden until the overlay hands off to native paint.
    if (this.motion && !this.checkpointPending) {
      for (const node of [...this.motion.parents, ...this.motion.pairs.map(({ child }) => child), ...this.motion.appearing]) {
        const id = this.presentNodes.get(node.key)?.id ?? node.id;
        if (id !== undefined) {
          next.set(node.key, id);
          nextSources.set(node.key, this.presentNodes.get(node.key)?.source ?? node.source ?? 'locations');
        }
      }
    }
    for (const node of this.presentNodes.values()) {
      if (node.id !== undefined && (this.composited.has(node.key) || (scope.retain
        ? !scope.keys.has(node.key) && this.relatedToHeld(node)
        : scope.keys.has(node.key)))) {
        next.set(node.key, node.id); nextSources.set(node.key, node.source ?? 'locations');
      }
    }
    let changed = false;
    for (const [key, id] of this.hidden) if (next.get(key) !== id || nextSources.get(key) !== (this.hiddenSources.get(key) ?? 'locations')) {
      const source = this.hiddenSources.get(key) ?? 'locations';
      if (map.getSource(source)) map.removeFeatureState({ source, id }, CLUSTER_MOTION_HIDDEN_STATE);
      changed = true;
    }
    for (const [key, id] of next) if (this.hidden.get(key) !== id || nextSources.get(key) !== (this.hiddenSources.get(key) ?? 'locations')) {
      const source = nextSources.get(key)!;
      if (map.getSource(source)) map.setFeatureState({ source, id }, { [CLUSTER_MOTION_HIDDEN_STATE]: true });
      changed = true;
    }
    this.hidden = next; this.hiddenSources = nextSources;
    // The first native paint reveals which identities changed. State updates
    // plus a coalesced post-task repaint hide them before browser composition, without
    // reloading tiles or letting children flash at their destination first.
    if (changed) this.repaint();
  }

  private unmask(retainCanvas: boolean): void {
    const map = this.options.getMap();
    this.handoff?.finish();
    this.maskScope = undefined;
    if (!map || !this.hidden.size && !(retainCanvas && (this.motion || this.heldDrawn))) { if (retainCanvas) { this.motion = undefined; this.clear(); } return; }
    const handoffMotion = this.motion;
    const generation = this.generation;
    const handoffStarted = performance.now();
    const finish = () => {
      if (this.handoff?.listener !== listener) return;
      map.off('render', listener); this.handoff = undefined;
      for (const [key, id] of this.hidden) {
        const source = this.hiddenSources.get(key) ?? 'locations';
        if (map.getSource(source)) map.removeFeatureState({ source, id }, CLUSTER_MOTION_HIDDEN_STATE);
      }
      this.hidden.clear(); this.hiddenSources.clear();
      // Restore native pixels and remove the overlay in one composite. Keeping
      // both visible while a source settles darkens edges and swaps stacking.
      this.repaint(() => {
        if (retainCanvas && this.motion === handoffMotion && generation === this.generation && !this.maskScope) {
          if (handoffMotion) this.report('complete');
          this.motion = undefined;
          if (this.frame !== undefined) cancelAnimationFrame(this.frame);
          this.frame = undefined; this.clear();
        }
      });
    };
    const listener = () => {
      if (!handoffMotion || !map.getSource('locations') || this.sourcesReady() || performance.now() - handoffStarted > NATIVE_PAINT_DEADLINE_MS) finish();
    };
    this.handoff = { map, listener, finish };
    map.on('render', listener);
    if (!handoffMotion || !map.getSource('locations') || this.sourcesReady()) finish();
    else map.triggerRepaint();
  }

  private image(id: string): { canvas: HTMLCanvasElement; pixelRatio: number } | undefined {
    const cached = this.images.get(id); if (cached) return cached;
    const image = this.options.getMap()?.getImage(id);
    if (!image?.data) return;
    const canvas = document.createElement('canvas'); canvas.width = image.data.width; canvas.height = image.data.height;
    canvas.getContext('2d', { willReadFrequently: true })?.putImageData(new ImageData(new Uint8ClampedArray(image.data.data), canvas.width, canvas.height), 0, 0);
    const result = { canvas, pixelRatio: image.pixelRatio || 1 }; this.images.set(id, result); return result;
  }

  private projectNode(map: MapLibreMap, node: Node, coordinates: [number, number]): { x: number; y: number } {
    const key = `${node.key}@${coordinates[0]}`;
    let pixel = this.projected.get(key);
    if (!pixel) { pixel = map.project(coordinates); this.projected.set(key, pixel); }
    return pixel;
  }

  private markScale(map: MapLibreMap, node: Node): number {
    let scale = this.frameScales.get(node.layer);
    if (scale === undefined) {
      scale = Number(map.getLayoutProperty(node.layer, 'icon-size'));
      this.frameScales.set(node.layer, scale);
    }
    return Number.isFinite(scale) ? scale : node.key.startsWith('c:') ? 1 : 0.5;
  }

  /** Viewport-aligned symbols still change size with camera distance at pitch. */
  private perspective(coordinates: [number, number]): number {
    const map = this.options.getMap();
    if (!map || !map.getPitch() || map.getProjection()?.type === 'globe') return 1;
    const key = coordinates.join(',');
    const cached = this.perspectives.get(key); if (cached !== undefined) return cached;
    // MapLibre 6.11's symbol shader uses this same camera-distance ratio.
    // This adapter is version-locked alongside the native paint-state adapter.
    const transform = map._camera.transform;
    this.frameProjection ??= { matrix: transform.getProjectionDataForCustomLayer(true).mainMatrix, distance: transform.cameraToCenterDistance };
    const { matrix } = this.frameProjection;
    const location = MercatorCoordinate.fromLngLat(coordinates, map.queryTerrainElevation(coordinates) ?? 0);
    const distance = matrix[3]! * location.x + matrix[7]! * location.y + matrix[11]! * location.z + matrix[15]!;
    const ratio = Math.max(0, Math.min(4, .5 + .5 * this.frameProjection.distance / distance));
    this.perspectives.set(key, ratio); return ratio;
  }

  /** Rasterize a count once at the overlay's pixel ratio. Fractional pitched
   * font sizes otherwise rerasterize hundreds of fonts on each camera frame. */
  private label(count: number, cluster: boolean): HTMLCanvasElement | undefined {
    const size = cluster ? 12 : 11, key = `${size}:${count}`;
    const cached = this.labels.get(key); if (cached) return cached;
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.font = `700 ${size}px "Open Sans", sans-serif`;
    canvas.width = Math.ceil(context.measureText(String(count)).width + 4) * 2; canvas.height = (size + 8) * 2;
    context.setTransform(2, 0, 0, 2, 0, 0);
    context.fillStyle = '#172019'; context.font = `700 ${size}px "Open Sans", sans-serif`;
    context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillText(String(count), canvas.width / 4, canvas.height / 4);
    if (this.labels.size >= 256) this.labels.delete(this.labels.keys().next().value!);
    this.labels.set(key, canvas); return canvas;
  }

  private drawNode(context: CanvasRenderingContext2D, node: Node, from: Node, to: Node, progress: number, opacity: number, part: 'shadow' | 'icon' | 'text'): void {
    const map = this.options.getMap(); if (!map || opacity <= 0) return;
    let placed = this.drawnMarks.get(node);
    if (!placed) {
      const image = this.image(clusterMotionImage(node.properties)); if (!image) return;
      const cluster = node.key.startsWith('c:') && !node.properties.sharedPointKey;
      const scale = node.properties.sharedPointKey ? SHARED_POINT_PIN_SCALE : this.markScale(map, node);
      const positions: PlacedMark['positions'] = [];
      for (const path of clusterMotionPaths(from.coordinates, to.coordinates, this.frameCenter, this.frameWorldBounds)) {
        const start = this.projectNode(map, from, path.from), end = from.key === to.key ? start : this.projectNode(map, to, path.to);
        const x = start.x + (end.x - start.x) * progress, y = start.y + (end.y - start.y) * progress;
        const perspective = this.perspective(path.from) * (1 - progress) + this.perspective(path.to) * progress;
        const size = scale * perspective;
        const width = image.canvas.width / image.pixelRatio * size, height = image.canvas.height / image.pixelRatio * size;
        if (x >= -width * 2 && x <= this.frameWidth + width * 2 && y >= -height * 2 && y <= this.frameHeight + height * 2)
          positions.push({ x, y, size, width, height, perspective });
      }
      placed = { cluster, image, positions }; this.drawnMarks.set(node, placed);
    }
    const { cluster, image } = placed;
    for (const { x, y, size, width, height, perspective } of placed.positions) {
      context.globalAlpha = opacity;
      if (part === 'shadow' && !cluster) {
        const shadow = this.image('v1-pin-shadow');
        if (shadow) {
          const sw = shadow.canvas.width / shadow.pixelRatio * 2 * size, sh = shadow.canvas.height / shadow.pixelRatio * 2 * size;
          context.drawImage(shadow.canvas, x - sw / 2 + 17 * size, y - sh, sw, sh);
        }
      }
      if (part === 'icon') context.drawImage(image.canvas, x - width / 2, y - (cluster ? height / 2 : height), width, height);
      const count = Number(node.properties.representedCount ?? node.properties.point_count ?? node.properties.weight ?? 1);
      if (part === 'text' && (cluster || count > 1 && !node.properties.sharedPointKey)) {
        const label = this.label(count, cluster);
        if (label) {
          const w = label.width / 2 * perspective, h = label.height / 2 * perspective;
          context.drawImage(label, x - w / 2, y - h / 2 - (cluster ? 1.5 * perspective : 0), w, h);
        }
      }
    }
  }

  /** Include shadows and the entire travel path, not just this RAF's position. */
  private markBounds(mark: DrawMark): [number, number, number, number][] {
    const [node, from, to] = mark, map = this.options.getMap(), image = this.image(clusterMotionImage(node.properties));
    if (!map || !image) return [];
    const cluster = node.key.startsWith('c:') && !node.properties.sharedPointKey;
    const scale = node.properties.sharedPointKey ? SHARED_POINT_PIN_SCALE : this.markScale(map, node);
    const shadow = !cluster ? this.image('v1-pin-shadow') : undefined;
    return clusterMotionPaths(from.coordinates, to.coordinates, this.frameCenter, this.frameWorldBounds).map(path => {
      const a = this.projectNode(map, from, path.from), b = this.projectNode(map, to, path.to);
      const size = scale * Math.max(this.perspective(path.from), this.perspective(path.to));
      const w = image.canvas.width / image.pixelRatio * size, h = image.canvas.height / image.pixelRatio * size;
      const sw = shadow ? shadow.canvas.width / shadow.pixelRatio * 2 * size : 0;
      const sh = shadow ? shadow.canvas.height / shadow.pixelRatio * 2 * size : 0;
      return [Math.min(a.x, b.x) + Math.min(-w / 2, -sw / 2 + 17 * size) - 2,
        Math.min(a.y, b.y) - Math.max(cluster ? h / 2 : h, sh) - 2,
        Math.max(a.x, b.x) + Math.max(w / 2, sw / 2 + 17 * size) + 2,
        Math.max(a.y, b.y) + (cluster ? h / 2 : 0) + 2];
    });
  }

  /** A canvas cannot interleave with native pixels. Composite only the connected
   * overlap group, leaving every non-overlapping symbol in its native renderer. */
  private prepareComposite(marks: readonly DrawMark[]): boolean {
    if (!this.preparing || !this.maskScope) return true;
    const animated = new Set(marks.map(mark => mark[0].key));
    type Box = { node: Node; bounds: [number, number, number, number] };
    const cells = new Map<string, Box[]>(), queue = marks.flatMap(mark => this.markBounds(mark));
    for (const node of this.presentNodes.values()) {
      if (animated.has(node.key) || this.hidden.has(node.key) && !this.composited.has(node.key)) continue;
      for (const bounds of this.markBounds([node, node, node, 1, 1])) {
        const [left, top, right, bottom] = bounds;
        someMarkCell(Math.max(-100, left), Math.max(-100, top), Math.min(this.frameWidth + 100, right) - Math.max(-100, left), Math.min(this.frameHeight + 100, bottom) - Math.max(-100, top), cell => {
          const list = cells.get(cell) ?? []; list.push({ node, bounds }); cells.set(cell, list); return false;
        });
      }
    }
    const next = new Map<string, Node>();
    for (let i = 0; i < queue.length; i++) {
      const bounds = queue[i]!, [left, top, right, bottom] = bounds;
      someMarkCell(Math.max(-100, left), Math.max(-100, top), Math.min(this.frameWidth + 100, right) - Math.max(-100, left), Math.min(this.frameHeight + 100, bottom) - Math.max(-100, top), cell => {
        for (const candidate of cells.get(cell) ?? []) {
          const [l, t, r, b] = candidate.bounds;
          if (!next.has(candidate.node.key) && l <= right && r >= left && t <= bottom && b >= top) {
            next.set(candidate.node.key, candidate.node); queue.push(...this.markBounds([candidate.node, candidate.node, candidate.node, 1, 1]));
          }
        }
        return false;
      });
      // Holding may adopt up to the existing scene cap while a three-level
      // checkpoint is being read. The selected cue cap applies when playing.
      const limit = this.motion ? this.markLimit() : MAX_CLUSTER_MOTION_LIMIT;
      if (next.size + animated.size > limit) { this.cancel(false, 'density-limit'); return false; }
    }
    this.composited = next; this.applyMask();
    return true;
  }

  /** Use the actual native layer and feature order, with shadows and icons in
   * separate passes. A pin's shadow must not paint over another pin's body. */
  private drawFrame(context: CanvasRenderingContext2D, marks: readonly DrawMark[]): boolean {
    if (!this.prepareComposite(marks)) return false;
    this.drawnMarks.clear();
    const map = this.options.getMap(); if (!map) return false;
    const all: DrawMark[] = [...marks, ...[...this.composited.values()].map((node): DrawMark => [node, node, node, 1, 1])];
    const layers = new Map(map.getLayersOrder().map((id, i) => [id, i]));
    const ranks = new Map([...this.presentNodes.keys()].map((key, i) => [key, i]));
    const fallback = new Map([...this.before?.keys() ?? [], ...this.after?.keys() ?? []].map((key, i) => [key, i]));
    const tasks: { mark: DrawMark; layer: string; part: 'shadow' | 'icon' | 'text'; order: number }[] = [];
    for (const [i, mark] of all.entries()) {
      const node = mark[0], cluster = node.key.startsWith('c:') && !node.properties.sharedPointKey;
      const order = ranks.get(node.key) ?? fallback.get(node.key) ?? all.length - i;
      tasks.push({ mark, layer: node.layer, part: 'icon', order });
      if (!cluster) tasks.push({ mark, layer: node.layer === OVERLAP_BADGE_LAYER ? OVERLAP_SHADOW_LAYER
        : node.layer === 'clusters' ? 'shared-cluster-shadows' : node.layer === 'v1-source-pins' ? 'v1-source-shadows' : 'approx-reference-shadows', part: 'shadow', order });
      if (cluster || Number(node.properties.weight) > 1 && !node.properties.sharedPointKey)
        tasks.push({ mark, layer: cluster ? 'clusters' : 'aggregate-count', part: 'text', order });
    }
    tasks.sort((a, b) => (layers.get(a.layer) ?? 0) - (layers.get(b.layer) ?? 0)
      || Number(a.part === 'text') - Number(b.part === 'text') || b.order - a.order);
    context.save();
    for (const task of tasks) this.drawNode(context, ...task.mark, task.part);
    context.restore();
    return true;
  }

  private clear(): void {
    this.canvas?.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.heldDrawn = false;
    this.canvas?.removeAttribute('data-direction');
    this.canvas?.removeAttribute('data-phase');
    this.composited.clear();
    this.drawnMarks.clear();
  }

  private draw(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    const motion = this.motion, canvas = this.canvas;
    if (!canvas || !this.allowed()) { this.cancel(); return; }
    const held = this.before && (this.armed || this.pending)
      ? [...this.before.values()].filter(node => !this.presentNodes.has(node.key) && !motion?.participantKeys.has(node.key)) : [];
    if (!motion && !held.length) {
      if (this.preparing && this.composited.size) { this.composited.clear(); this.applyMask(); }
      if (this.heldDrawn) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      this.heldDrawn = false;
      return;
    }
    this.frameCenter = this.options.getMap()?.getCenter().lng ?? 0;
    const rect = canvas.getBoundingClientRect(), context = resizeMotionCanvas(canvas, rect.width, rect.height, Math.min(2, window.devicePixelRatio || 1));
    if (!context) { this.cancel(); return; }
    this.frameWidth = rect.width; this.frameHeight = rect.height;
    const map = this.options.getMap();
    const bounds = map?.getRenderWorldCopies?.() && map.getProjection?.()?.type !== 'globe' ? map.getBounds() : undefined;
    this.frameWorldBounds = bounds ? [bounds.getWest(), bounds.getEast()] : undefined;
    context.clearRect(0, 0, rect.width, rect.height);
    // Arrivals can change again during a different branch's short cue. Keep
    // their last native marks too; they must not disappear behind that cue.
    const marks = held.reverse().map((node): DrawMark => [node, node, node, 1, 1]);
    if (!motion) {
      // Native queries return topmost first; canvas paint order is the reverse.
      if (!this.drawFrame(context, marks)) return;
      this.heldDrawn = true;
      return;
    }
    const now = performance.now();
    motion.startedAt ??= now;
    const progress = Math.min(1, (now - motion.startedAt) / this.options.duration());
    const ease = 1 - Math.pow(1 - progress, 3);
    // Keep native stacking through the handoff. Interleaving parent/child pairs
    // in worker traversal order otherwise reverses overlapping facility pins.
    const splitting = motion.direction === 'split';
    for (const parent of motion.parents) marks.push([parent, parent, parent, 1, splitting ? 1 - ease : ease]);
    for (const { parent, child } of motion.pairs) marks.push([child, splitting ? parent : child, splitting ? child : parent, ease, splitting ? ease : 1 - ease]);
    for (const node of motion.appearing) marks.push([node, node, node, 1, ease]);
    if (!this.drawFrame(context, marks)) return;
    this.heldDrawn = true;
    if (progress < 1) this.frame = requestAnimationFrame(() => this.draw());
    else {
      if (motion.completedAt === undefined) {
        motion.completedAt = now;
        this.lastCompletedAt = now;
      }
      if (this.checkpointPending) return;
      if (this.queued && this.before) {
        this.queued = false; this.checkpointPending = true;
        this.mask(new Set(this.before.keys()), true);
        // This can run in an animation RAF, between native map paints. Keep
        // the final merged pixels until the newly unmasked native scene has
        // drawn; clearing here leaves a blank frame at every merge checkpoint.
        this.repaint(() => {
          if (!this.checkpointPending || this.motion !== motion) return;
          this.checkpointPending = false; this.motion = undefined;
          this.report('holding'); canvas.removeAttribute('data-direction'); canvas.setAttribute('data-phase', 'holding');
          this.draw(); this.options.getMap()?.triggerRepaint();
        });
        return;
      }
      // Hand off the settled cue after the last painted frame.
      this.queued = false; this.armed = false; this.before = undefined;
      if (!this.handoff) this.unmask(true);
      // A settled camera can otherwise go idle after the first restore frame
      // while symbols are still pending, leaving the canvas stranded forever.
      if (this.handoff) this.options.getMap()?.triggerRepaint();
      // Keep the final marks projected into the moving camera until the native
      // repaint is ready. A static canvas here makes the handoff jump sideways.
      if (this.motion) this.frame = requestAnimationFrame(() => this.draw());
    }
  }
}
