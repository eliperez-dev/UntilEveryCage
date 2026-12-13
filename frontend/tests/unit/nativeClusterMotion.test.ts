import { describe, expect, it, vi } from 'vitest';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { CLUSTER_MOTION_HIDDEN_STATE, clusterMotionImage, clusterMotionKey, clusterMotionOpacity, clusterMotionPaintOrder, clusterMotionPaths, NativeClusterMotionController } from '../../src/design-lab/components/nativeClusterMotion';

describe('wrapped transition geometry', () => {
  it('uses the same teal pin artwork while a shared location remains in the native hierarchy', () => {
    expect(clusterMotionImage({cluster_id: 12, point_count: 6, sharedPointKey: 'shared'})).toBe('v1-pin-shared-point-6');
    expect(clusterMotionImage({cluster_id: 12, point_count: 6, sharedPointKey: ''})).toBe('cluster-low');
  });
  it('draws every visible world copy when one native identity is masked', () => {
    const paths = clusterMotionPaths([170, 10], [172, 11], 0, [-300, 300]);
    expect(paths).toEqual([
      { from: [-190, 10], to: [-188, 11] },
      { from: [170, 10], to: [172, 11] },
    ]);
  });
  it('crosses the antimeridian by the short path instead of tearing across the map', () => {
    const paths = clusterMotionPaths([179, 0], [-179, 1], 0, [-300, 300]);
    expect(paths).toEqual([
      { from: [-181, 0], to: [-179, 1] },
      { from: [179, 0], to: [181, 1] },
    ]);
    expect(paths.every(path => Math.abs(path.to[0] - path.from[0]) === 2)).toBe(true);
  });
  it('does not repeat marks when world copies are disabled', () => {
    expect(clusterMotionPaths([170, 0], [-179, 1], 360)).toEqual([
      { from: [530, 0], to: [541, 1] },
    ]);
  });
});

describe('selective native visibility and stacking', () => {
  it('captures shared-location badges with native ancestry and masks their own source', () => {
    const representative = 'shared-record';
    const map = { getLayer: (id: string) => id === 'public-pin-stack-count', getLayoutProperty: () => 'visible',
      queryRenderedFeatures: () => [{ id: representative, source: 'public-pin-stacks', layer: { id: 'public-pin-stack-count' },
        geometry: { type: 'Point', coordinates: [0, 0] }, properties: { key: representative, sharedPointKey: representative, count: 8 } }],
      querySourceFeatures: vi.fn(() => [{ properties: { key: representative, __uecClusterParents: '4,1' } }]),
      getSource: () => ({}), setFeatureState: vi.fn(), removeFeatureState: vi.fn(), triggerRepaint: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
      enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
    const captured = controller.capture();
    expect(captured.get('p:' + representative)).toMatchObject({ source: 'public-pin-stacks', ancestors: ['c:4', 'c:1'] });
    expect(clusterMotionImage(captured.get('p:' + representative).properties)).toBe('v1-pin-shared-point-8');
    controller.presentNodes = captured; controller.mask(new Set(captured.keys()), false);
    expect(map.setFeatureState).toHaveBeenCalledWith({ source: 'public-pin-stacks', id: representative }, { [CLUSTER_MOTION_HIDDEN_STATE]: true });
    controller.mask(new Set(), false);
    expect(map.removeFeatureState).toHaveBeenCalledWith({ source: 'public-pin-stacks', id: representative }, CLUSTER_MOTION_HIDDEN_STATE);
  });
  it('pairs known tile ancestry to the closest visible parent and looks up missing links only', async () => {
    const sendAsync = vi.fn(async () => [['c:1', 'p:unknown']]);
    const getSource = vi.fn(() => ({ actorPromise: Promise.resolve({ sendAsync }) }));
    const controller = new NativeClusterMotionController({ getMap: () => ({ getSource }) as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    const outer = { key: 'c:1' }, inner = { key: 'c:2' };
    const child = { key: 'p:child', ancestors: ['c:3', inner.key, outer.key] };
    const unrelated = { key: 'p:unrelated', ancestors: [] };
    const pairs = await controller.findPairs(new Map([[outer.key, outer], [inner.key, inner]]),
      new Map([[outer.key, outer], [child.key, child], [unrelated.key, unrelated]]));
    expect(pairs).toEqual([{ parent: inner, child }]);
    expect(getSource).not.toHaveBeenCalled();
    const unknown = { key: 'p:unknown' };
    expect(await controller.findPairs(new Map([[outer.key, outer], [inner.key, inner]]),
      new Map([[child.key, child], [unknown.key, unknown]]))).toEqual([{ parent: inner, child }, { parent: outer, child: unknown }]);
    expect(sendAsync).toHaveBeenCalledWith({ type: 'GCC', data: {
      type: 'geojson', source: 'locations', uecMotionLineage: { parents: [outer.key, inner.key], targets: [unknown.key] },
    } });
  });
  function paintMap(prepare = vi.fn()) {
    return { style: { tileManagers: { locations: { prepare } } }, painter: { context: {} }, getLayersOrder: () => [],
      getSource: () => ({}), isSourceLoaded: () => true, on: vi.fn(), off: vi.fn(),
      triggerRepaint: vi.fn(), removeFeatureState: vi.fn(), redraw: vi.fn() };
  }
  function opacity(original: unknown, hidden: boolean, properties: Record<string, unknown>) {
    const parsed = createExpression(clusterMotionOpacity(original), 'icon-opacity');
    expect(parsed.result).toBe('success');
    if (parsed.result !== 'success') throw new Error(JSON.stringify(parsed.value));
    return parsed.value.evaluate({ zoom: 7 }, { type: 'Point', properties }, { [CLUSTER_MOTION_HIDDEN_STATE]: hidden });
  }
  it('leaves unchanged clusters and pins native while hiding new descendants', () => {
    expect(opacity(undefined, false, { cluster_id: 12 })).toBe(1);
    expect(opacity(undefined, false, { key: 'stable' })).toBe(1);
    expect(opacity(undefined, true, { cluster_id: 18 })).toBe(0);
    expect(opacity(undefined, true, { facility_id: 'new' })).toBe(0);
  });
  it('hides only actual transition participants and preserves existing opacity', () => {
    expect(opacity(.6, true, { cluster_id: 18 })).toBe(0);
    expect(opacity(.6, true, { id: 'child' })).toBe(0);
    expect(opacity(.6, false, { key: 'stable' })).toBe(.6);
    expect(opacity(['case', ['get', 'dim'], .25, 1], false, { key: 'stable', dim: true })).toBe(.25);
  });
  it('paints overlapping children in native bottom-to-top order, independent of worker traversal', () => {
    const node = (key: string) => ({ key, coordinates: [0, 0] as [number, number], properties: {}, layer: 'clusters' });
    const parent = node('c:1'), top = node('p:top'), bottom = node('p:bottom');
    const parentScene = new Map([[parent.key, parent]]), childScene = new Map([[top.key, top], [bottom.key, bottom]]);
    const pairs = [{ parent, child: top }, { parent, child: bottom }];
    for (const direction of ['split', 'merge'] as const) {
      const ordered = clusterMotionPaintOrder(pairs, direction === 'split' ? parentScene : childScene, direction === 'split' ? childScene : parentScene, direction);
      expect(ordered.parents).toEqual([parent]);
      expect(ordered.pairs.map(pair => pair.child.key)).toEqual(['p:bottom', 'p:top']);
    }
  });
  it('composites only the connected overlapping native symbols, including shadow neighbors', () => {
    const controller = new NativeClusterMotionController({ getMap: () => undefined, reducedMotion: () => false,
      enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
    const node = (key: string) => ({ key, properties: {}, layer: 'v1-source-pins' });
    const moving = node('p:moving'), nearby = node('p:nearby'), neighbor = node('p:shadow-neighbor'), distant = node('p:distant');
    controller.presentNodes = new Map([nearby, neighbor, distant].map(n => [n.key, n]));
    controller.preparing = true; controller.maskScope = { keys: new Set([moving.key]), retain: false };
    controller.frameWidth = 500; controller.frameHeight = 500;
    const boxes = { 'p:moving': [10, 10, 40, 40], 'p:nearby': [35, 20, 70, 50],
      'p:shadow-neighbor': [65, 30, 100, 60], 'p:distant': [200, 200, 240, 250] };
    controller.markBounds = ([n]) => [boxes[n.key]];
    controller.applyMask = vi.fn();
    expect(controller.prepareComposite([[moving, moving, moving, 1, 1]])).toBe(true);
    expect([...controller.composited.keys()]).toEqual([nearby.key, neighbor.key]);
    expect(controller.applyMask).toHaveBeenCalledOnce();
  });
  it('draws shadows in their own native layers and interleaves stable and moving pin icons', () => {
    const layers = ['approx-reference-shadows', 'approx-reference-pins', 'v1-source-shadows', 'v1-source-pins'];
    const controller = new NativeClusterMotionController({ getMap: () => ({ getLayersOrder: () => layers }) as any,
      reducedMotion: () => false, enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
    const node = (key: string, layer = 'v1-source-pins') => ({ key, layer, properties: {} });
    const top = node('p:top'), moving = node('p:moving'), bottom = node('p:bottom'), reference = node('p:reference', 'approx-reference-pins');
    controller.presentNodes = new Map([top, moving, bottom, reference].map(n => [n.key, n]));
    controller.composited = new Map([top, bottom, reference].map(n => [n.key, n]));
    controller.drawNode = vi.fn();
    controller.drawFrame({ save() {}, restore() {} }, [[moving, moving, moving, 1, 1]]);
    expect(controller.drawNode.mock.calls.map(call => [call[1].key, call[6]])).toEqual([
      [reference.key, 'shadow'], [reference.key, 'icon'],
      [bottom.key, 'shadow'], [moving.key, 'shadow'], [top.key, 'shadow'],
      [bottom.key, 'icon'], [moving.key, 'icon'], [top.key, 'icon'],
    ]);
  });
  it('preserves the held-scene allowance while enforcing the selected limit on playing overlap groups', () => {
    const controller = new NativeClusterMotionController({ getMap: () => undefined, reducedMotion: () => false,
      enabled: () => true, duration: () => 300, limit: () => 50 }) as any;
    const moving = { key: 'p:moving' };
    controller.presentNodes = new Map(Array.from({ length: 50 }, (_, i) => [`p:${i}`, { key: `p:${i}` }]));
    controller.preparing = true; controller.maskScope = { keys: new Set([moving.key]), retain: false };
    controller.frameWidth = 500; controller.frameHeight = 500;
    controller.markBounds = () => [[10, 10, 40, 40]];
    controller.applyMask = vi.fn(); controller.cancel = vi.fn();
    expect(controller.prepareComposite([[moving, moving, moving, 1, 1]])).toBe(true);
    expect(controller.composited.size).toBe(50);
    controller.motion = {};
    expect(controller.prepareComposite([[moving, moving, moving, 1, 1]])).toBe(false);
    expect(controller.cancel).toHaveBeenCalledWith(false, 'density-limit');
  });
  it('installs paint once and changes only its own bounded feature state during gestures', async () => {
    const paint = new Map<string, unknown>();
    const map = {
      getLayer: (id: string) => id === 'clusters', getSource: () => ({}), addLayer: vi.fn(),
      getPaintProperty: (layer: string, property: string) => paint.get(`${layer}/${property}`),
      setPaintProperty: vi.fn((layer: string, property: string, value: unknown) => { paint.set(`${layer}/${property}`, value); }),
      setFeatureState: vi.fn(), removeFeatureState: vi.fn(), redraw: vi.fn(), triggerRepaint: vi.fn(), on: vi.fn(), off: vi.fn(), isSourceLoaded: () => true,
    };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1000 }) as any;
    controller.configureLayers(); controller.configureLayers();
    expect(map.setPaintProperty).toHaveBeenCalledTimes(2);
    controller.presentNodes = new Map([
      ['c:0', { key: 'c:0', id: 0 }], ['p:child', { key: 'p:child', id: 'child' }],
    ]);
    controller.footprint = [-1, -1, 1, 1];
    controller.presentNodes.get('p:child').coordinates = [0, 0];
    controller.mask(new Set(['c:0']), true);
    expect(map.setFeatureState).toHaveBeenLastCalledWith({ source: 'locations', id: 'child' }, { [CLUSTER_MOTION_HIDDEN_STATE]: true });
    controller.mask(new Set(['c:0']), false);
    expect(map.setFeatureState).toHaveBeenLastCalledWith({ source: 'locations', id: 0 }, { [CLUSTER_MOTION_HIDDEN_STATE]: true });
    controller.applyMask(); controller.applyMask();
    expect(map.redraw).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(map.redraw).not.toHaveBeenCalled();
    controller.onRender('before'); controller.onRender('after');
    expect(map.redraw).not.toHaveBeenCalled();
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
    const clear = vi.spyOn(controller, 'clear');
    controller.invalidate();
    expect(clear).toHaveBeenCalled(); expect(controller.hidden.size).toBe(0); expect(controller.maskScope).toBeUndefined();
    expect(map.removeFeatureState).toHaveBeenCalledWith({ source: 'locations', id: 'child' }, CLUSTER_MOTION_HIDDEN_STATE);
    expect(map.removeFeatureState).toHaveBeenCalledWith({ source: 'locations', id: 0 }, CLUSTER_MOTION_HIDDEN_STATE);
    expect(map.setPaintProperty).toHaveBeenCalledTimes(2);
    paint.clear(); paint.set('clusters/icon-opacity', .7);
    controller.configureLayers(); controller.configureLayers();
    expect(paint.get('clusters/icon-opacity')).toEqual(clusterMotionOpacity(.7));
    expect(map.setPaintProperty).toHaveBeenCalledTimes(4);
  });
  it('owns one prepaint hook per style and removes it on disposal', () => {
    const layers = new Set(['clusters']);
    const map = { ...paintMap(), getLayer: (id: string) => layers.has(id),
      addLayer: vi.fn((layer: { id: string }) => layers.add(layer.id)),
      removeLayer: vi.fn((id: string) => layers.delete(id)), getPaintProperty: () => 1, setPaintProperty: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 });
    controller.configureLayers(); controller.configureLayers();
    expect(map.addLayer).toHaveBeenCalledOnce();
    expect(map.addLayer).toHaveBeenCalledWith(expect.objectContaining({ type: 'custom', prerender: expect.any(Function) }), 'clusters');
    controller.dispose();
    expect(map.removeLayer).toHaveBeenCalledWith('uec-cluster-motion-state');
  });
  it('holds native masks for temporarily unplaced participants through the last overlay frame', () => {
    const map = { ...paintMap(), setFeatureState: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    const parent = { key: 'c:parent', id: 0 }, child = { key: 'p:child', id: 'child' };
    controller.motion = { parents: [parent], pairs: [{ parent, child }], appearing: [] };
    controller.mask(new Set([parent.key, child.key]), false);
    expect(controller.hidden).toEqual(new Map([[parent.key, parent.id], [child.key, child.id]]));
    controller.checkpointPending = true;
    controller.mask(new Set([parent.key]), true);
    expect(controller.hidden.size).toBe(0);
    expect(map.removeFeatureState).toHaveBeenCalledTimes(2);
  });
  it('waits for native placement when a worker installs new buckets between frames', async () => {
    let insideInputTask = true;
    let placed = false;
    const prepare = vi.fn(() => {
      if (insideInputTask) throw new Error('Attempting to run(), but is already running.');
      if (!placed) throw new Error('Length of new data is 101, which does not match current length of 0');
    });
    const map = paintMap(prepare);
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.repaint(); controller.repaint(); controller.repaint();
    expect(map.redraw).not.toHaveBeenCalled();
    insideInputTask = false;
    await Promise.resolve();
    expect(map.redraw).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
    placed = true;
    controller.onRender('before');
    expect(prepare).toHaveBeenCalledOnce(); expect(map.redraw).not.toHaveBeenCalled();
  });
  it('keeps the overlay until restored native pixels have actually repainted', async () => {
    const order: string[] = [];
    const map = paintMap(vi.fn(() => order.push('prepare attributes')));
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.hidden.set('c:1', 1);
    controller.clear = vi.fn(() => order.push('clear overlay'));
    controller.unmask(true);
    expect(order).toEqual([]);
    await Promise.resolve();
    expect(order).toEqual([]);
    controller.onRender('before');
    expect(order).toEqual(['prepare attributes']);
    order.push('native paint'); controller.onRender('after');
    expect(order).toEqual(['prepare attributes', 'native paint', 'clear overlay']);
  });
  it('prepares changes before native paint and never treats a timer as placement', async () => {
    const prepare = vi.fn(), map = paintMap(prepare);
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.advanceRender = vi.fn(() => controller.repaint());
    controller.onRender('timer');
    expect(map.triggerRepaint).toHaveBeenCalledOnce();
    expect(controller.advanceRender).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(prepare).not.toHaveBeenCalled();
    controller.onRender('before');
    expect(prepare).toHaveBeenCalledOnce(); expect(map.redraw).not.toHaveBeenCalled();
  });
  it('waits for the next native paint when a late render listener requests a handoff', () => {
    const done = vi.fn();
    const map = paintMap();
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.onRender('before');
    controller.repaint();
    controller.repaint(done); controller.onRender('after');
    expect(done).not.toHaveBeenCalled();
    controller.onRender('before'); controller.onRender('after');
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('repaints before dropping a held scene even when its hidden marks left the native query', async () => {
    const order: string[] = [];
    const map = paintMap(vi.fn(() => order.push('prepare attributes')));
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.heldDrawn = true; controller.clear = () => order.push('clear overlay');
    controller.unmask(true);
    expect(order).toEqual([]);
    await Promise.resolve();
    expect(order).toEqual([]);
    controller.onRender('before'); order.push('native paint'); controller.onRender('after');
    expect(order).toEqual(['prepare attributes', 'native paint', 'clear overlay']);
  });
  it('keeps completed merge pixels between animation RAF and the replacement native paint', () => {
    const order: string[] = [];
    const map = { ...paintMap(vi.fn(() => order.push('prepare attributes'))), getCenter: () => ({ lng: 0 }) };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200, cooldown: () => 0 }) as any;
    let painted = false;
    const context = { setTransform: vi.fn(), save: vi.fn(), restore: vi.fn(), clearRect: () => { painted = false; } };
    controller.canvas = { width: 320, height: 200, getContext: () => context, getBoundingClientRect: () => ({ width: 320, height: 200 }), removeAttribute: vi.fn(), setAttribute: vi.fn() };
    const parent = { key: 'c:parent', id: 1, coordinates: [0, 0], properties: {}, layer: 'clusters' };
    const destination = new Map([[parent.key, parent]]);
    const motion = { direction: 'merge', parents: [parent], pairs: [], appearing: [], participantKeys: new Set([parent.key]), startedAt: performance.now() - 211 };
    controller.before = destination; controller.presentNodes = destination;
    controller.motion = motion; controller.queued = true;
    controller.drawNode = () => { painted = true; };
    controller.mask = vi.fn();
    controller.advanceRender = () => controller.draw();
    controller.draw(); // RAF completes the cue while native pixels are still masked.
    expect(painted).toBe(true); expect(controller.motion).toBe(motion);
    controller.onRender('after'); // An old render must not release the checkpoint.
    expect(painted).toBe(true);
    controller.onRender('before');
    expect(painted).toBe(true); expect(order).toEqual(['prepare attributes']);
    order.push('native paint'); controller.onRender('after');
    expect(controller.motion).toBeUndefined(); expect(painted).toBe(false);
    expect(controller.canvas.setAttribute).toHaveBeenCalledWith('data-phase', 'holding');
  });
  it('retains the original held scene through rapid camera retargets without rebuilding it', () => {
    let zoom = 6;
    const map = { getBounds: () => ({ getWest: () => -1, getEast: () => 1, getSouth: () => -1, getNorth: () => 1 }), getZoom: () => zoom, isZooming: () => true, getSource: () => undefined };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1000 }) as any;
    const scene = new Map([['c:1', { key: 'c:1', coordinates: [0, 0], properties: { cluster_id: 1 }, layer: 'clusters' }]]);
    controller.capture = vi.fn(() => scene); controller.image = () => ({}); controller.mask = vi.fn(); controller.draw = vi.fn();
    controller.onZoomStart();
    zoom = 7.5; controller.onMoveStart(); controller.onZoomStart();
    expect(controller.before).toBe(scene); expect(controller.zoom).toBe(6); expect(controller.lastCameraZoom).toBe(7.5);
    expect(controller.capture).toHaveBeenCalledTimes(1); expect(controller.mask).toHaveBeenCalledTimes(1);
  });
  it('cancels immediately when motion is disabled during a held gesture', () => {
    const controller = new NativeClusterMotionController({ getMap: () => ({} as any), reducedMotion: () => true, enabled: () => true, duration: () => 210, limit: () => 1000 }) as any;
    controller.armed = true;
    const cancel = vi.spyOn(controller, 'cancel');
    controller.onRender('before');
    expect(cancel).toHaveBeenCalledWith(false, 'disabled'); expect(controller.armed).toBe(false);
  });
  it('does not disarm a merge on the tiny first eased camera step', () => {
    const map = { getZoom: () => 5.995, isZooming: () => true, getSource: () => ({}) };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1000 }) as any;
    controller.before = new Map([['c:1', { key: 'c:1', id: 1 }]]);
    controller.capture = () => controller.before;
    controller.draw = vi.fn(); controller.armed = true; controller.zoom = 6; controller.lastCameraZoom = 6;
    const reveal = vi.spyOn(controller, 'revealSnapshot');
    controller.onRender('before');
    expect(controller.armed).toBe(true);
    expect(reveal).not.toHaveBeenCalled();
  });
  it('retains the scene while source tiles settle and bounds that wait independently of pairing', () => {
    vi.useFakeTimers();
    try {
      const map = { getZoom: () => 8, isZooming: () => false, isMoving: () => false, isSourceLoaded: () => false, getSource: () => ({}) };
      const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200, idleDelay: () => 0 }) as any;
      controller.before = new Map([['c:1', { key: 'c:1', id: 1 }]]);
      controller.capture = () => controller.before;
      controller.applyMask = vi.fn(); controller.draw = vi.fn();
      controller.armed = true; controller.zoom = 6; controller.lastCameraZoom = 8;
      const cancel = vi.spyOn(controller, 'cancel');
      controller.onRender('before');
      vi.advanceTimersByTime(1500);
      expect(controller.armed).toBe(true); expect(cancel).not.toHaveBeenCalled();
      vi.advanceTimersByTime(500);
      expect(cancel).toHaveBeenCalledWith(false, 'source-timeout');
    } finally { vi.useRealTimers(); }
  });
  it('continues the existing visible cue when another zoom starts during playback', () => {
    const controller = new NativeClusterMotionController({ getMap: () => ({ getZoom: () => 10, getBounds: () => ({ getWest: () => -1, getEast: () => 1, getSouth: () => -1, getNorth: () => 1 }) } as any), reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1000 }) as any;
    const motion = { direction: 'split', pairs: [], parents: [], startedAt: 123 };
    const destination = new Map([['p:child', { key: 'p:child' }]]);
    controller.motion = motion; controller.after = destination; controller.targetZoom = 10;
    controller.mask = vi.fn(); controller.capture = vi.fn();
    controller.onMoveStart();
    expect(controller.motion).toBe(motion);
    controller.onZoomStart();
    expect(controller.motion).toBe(motion); expect(controller.motion.startedAt).toBe(123);
    expect(controller.before).toBe(destination); expect(controller.zoom).toBe(10); expect(controller.queued).toBe(true);
    expect(controller.capture).not.toHaveBeenCalled();
  });
});

describe('native cluster transition identities and artwork', () => {
  it('matches rendered features to native children without turning facility ids into cluster ids', () => {
    expect(clusterMotionKey({ cluster_id: 0, key: 'facility' })).toBe('c:0');
    expect(clusterMotionKey({ key: 'facility', id: 'other' })).toBe('p:facility');
    expect(clusterMotionKey({ facility_id: 'facility' })).toBe('p:facility');
    expect(clusterMotionKey({})).toBeNull();
  });
  it('uses represented record counts for the existing cluster palette', () => {
    expect(clusterMotionImage({ cluster_id: 1, representedCount: 1001, point_count: 2 })).toBe('cluster-very-high');
    expect(clusterMotionImage({ cluster_id: 1, representedCount: 100 })).toBe('cluster-high');
    expect(clusterMotionImage({ cluster_id: 1, representedCount: 10 })).toBe('cluster-mid');
    expect(clusterMotionImage({ cluster_id: 1, representedCount: 2 })).toBe('cluster-low');
  });
  it('preserves the native multi-category priority and serialized rendered properties', () => {
    expect(clusterMotionImage({ category_keys: ['processing_and_preparation', 'slaughter'], category_key: 'research' })).toBe('v1-pin-red');
    expect(clusterMotionImage({ category_keys: '["research_and_animal_use"]', category_key: 'slaughter' })).toBe('v1-pin-violet');
    expect(clusterMotionImage({ category_keys: 'bad-json', category_key: 'farm' })).toBe('v1-pin-yellow');
    expect(clusterMotionImage({ category_key: 'general_food_business' })).toBe('v1-pin-orange');
  });
  it('retains category artwork across coarse and ordinary approximate references', () => {
    expect(clusterMotionImage({ precision: 'city', category_key: 'slaughter' })).toBe('v1-pin-red');
    expect(clusterMotionImage({ precision: 'approximate', category_key: 'slaughter' })).toBe('v1-pin-red');
    expect(clusterMotionImage({ precision: 'city', category_key: 'processing' })).toBe('v1-pin-graphite');
    expect(clusterMotionImage({ category_keys: ['processing_and_preparation'] })).toBe('v1-pin-graphite');
    expect(clusterMotionImage({})).toBe('v1-pin-grey');
  });
});

describe('newly exposed regions', () => {
  it('bounds held branches during a long moving gesture without releasing the original scene', () => {
    const map = { getZoom: () => 5, isZooming: () => true, getSource: () => ({}) };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
      enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
    const node = (key: string) => ({ key, id: key, coordinates: [0, 0], properties: {}, ancestors: [] });
    const original = node('c:original');
    controller.before = new Map([[original.key, original]]);
    controller.capture = () => new Map(Array.from({ length: 2000 }, (_, index) => {
      const item = node(`p:${index}`); return [item.key, item];
    }));
    controller.armed = true; controller.zoom = 6; controller.lastCameraZoom = 6;
    controller.applyMask = vi.fn(); controller.draw = vi.fn();
    controller.onRender('before'); controller.onRender('before');
    expect(controller.before.size).toBe(2000);
    expect(controller.before.get(original.key)).toBe(original);
    expect(controller.armed).toBe(true); expect(controller.motion).toBeUndefined();
  });
  it('keeps late births visible inside the previous viewport and masks only native relatives', () => {
    const map = { getSource: () => ({}), setFeatureState: vi.fn(), removeFeatureState: vi.fn(), triggerRepaint: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    const node = (key: string, ancestors: string[]) => ({ key, id: key, coordinates: [-120, 35], ancestors });
    controller.before = new Map([['c:child', node('c:child', ['c:parent', 'c:grandparent'])]]);
    controller.footprint = [-130, 20, -60, 50];
    controller.presentNodes = new Map([
      ['c:birth', node('c:birth', [])], ['c:parent', node('c:parent', ['c:grandparent'])], ['c:grandparent', node('c:grandparent', [])],
    ]);
    controller.mask(new Set(controller.before.keys()), true);
    expect([...controller.hidden.keys()]).toEqual(['c:parent', 'c:grandparent']);
    controller.before = new Map([['c:parent', node('c:parent', ['c:grandparent'])]]);
    controller.presentNodes = new Map([['c:descendant', node('c:descendant', ['c:parent', 'c:grandparent'])], ['c:birth', node('c:birth', [])]]);
    controller.mask(new Set(controller.before.keys()), true);
    expect([...controller.hidden.keys()]).toEqual(['c:descendant']);
  });
  it.each([1, -1])('takes an exact three-level checkpoint while zooming (direction %s)', async direction => {
    let zoom = 8 + direction * 3;
    const map = { getZoom: () => zoom, isZooming: () => true, isMoving: () => true, getSource: () => ({}), triggerRepaint: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
      enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
    const parent = { key: 'c:parent', id: 1, coordinates: [0, 0], properties: { cluster_id: 1 }, ancestors: [] };
    const child = { key: 'c:child', id: 2, coordinates: [0, 0], properties: { cluster_id: 2 }, ancestors: ['c:parent'] };
    const before = direction > 0 ? parent : child, after = direction > 0 ? child : parent;
    controller.before = new Map([[before.key, before]]); controller.refreshHeldAncestors(); controller.capture = () => new Map([[after.key, after]]);
    controller.readScene = vi.fn(async () => new Map([[after.key, after]]));
    controller.draw = vi.fn(); controller.mask = vi.fn(); controller.applyMask = vi.fn();
    controller.armed = true; controller.zoom = 8; controller.lastCameraZoom = 8;
    controller.onRender('before'); expect(controller.readScene).not.toHaveBeenCalled();
    zoom += direction * .1; controller.onRender('before');
    await vi.waitFor(() => expect(controller.motion).toBeDefined());
    expect(controller.readScene).toHaveBeenCalledWith(8 + direction * 3);
    expect(controller.zoom).toBe(8 + direction * 3); expect(controller.armed).toBe(true); expect(controller.queued).toBe(true);
    expect(controller.motion.direction).toBe(direction > 0 ? 'split' : 'merge');
    controller.cancel(true);
  });
  it('ignores a checkpoint reply after a zoom reversal without exposing the held scene', async () => {
    let zoom = 12;
    const map = { getZoom: () => zoom, isZooming: () => true, isMoving: () => true, getSource: () => ({}), triggerRepaint: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
      enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
    const parent = { key: 'c:parent', id: 1, coordinates: [0, 0], properties: { cluster_id: 1 }, ancestors: [] };
    const child = { key: 'p:child', id: 'child', coordinates: [0, 0], properties: {}, ancestors: [parent.key] };
    controller.before = new Map([[parent.key, parent]]); controller.capture = () => new Map([[child.key, child]]);
    let reply!: (value: unknown) => void;
    controller.readScene = vi.fn(() => new Promise(resolve => { reply = resolve; }));
    controller.draw = vi.fn(); controller.mask = vi.fn(); controller.applyMask = vi.fn();
    controller.armed = true; controller.zoom = 8; controller.lastCameraZoom = 8;
    controller.onRender('before'); controller.onZoomStart(); expect(controller.pending).toBe(true);
    zoom = 9; controller.onRender('before');
    reply(new Map([[child.key, child]])); await Promise.resolve(); await Promise.resolve();
    expect(controller.motion).toBeUndefined(); expect(controller.before.get(parent.key)).toBe(parent); expect(controller.armed).toBe(true);
    controller.cancel(true);
  });
  it.each([true, false])('reads the active display hierarchy for a viewport change while panning (%s)', async expanding => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(200);
    try {
      const map = { getZoom: () => 6, isZooming: () => false, isMoving: () => true, isSourceLoaded: () => true,
        getSource: () => ({}), triggerRepaint: vi.fn() };
      const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
        enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
      const parent = { key: 'c:parent', id: 1, coordinates: [0, 0], properties: { cluster_id: 1 }, ancestors: [] };
      const child = { key: 'p:child', id: 'child', coordinates: [0, 0], properties: {}, ancestors: [parent.key] };
      controller.before = new Map([[expanding ? parent.key : child.key, expanding ? parent : child]]);
      controller.capture = () => new Map([[expanding ? child.key : parent.key, expanding ? child : parent]]);
      controller.onZoomStart = () => { controller.armed = true; controller.zoom = 6; };
      controller.draw = vi.fn(); controller.mask = vi.fn(); controller.applyMask = vi.fn();
      controller.readScene = vi.fn(async () => controller.capture());
      controller.heldAncestors = new Set([parent.key]);
      controller.onDisplayChange(expanding); controller.settledAt = 0;
      controller.onRender('before'); controller.onRender('before');
      await Promise.resolve(); await Promise.resolve();
      expect(controller.readScene).toHaveBeenCalledWith(6);
      expect(controller.motion.direction).toBe(expanding ? 'split' : 'merge');
    } finally { clock.mockRestore(); }
  });
  it('keeps the zoom quiet timer and a pending scene read alive through continued panning', async () => {
    let now = 0, zoom = 9;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const map = { getZoom: () => zoom, isZooming: () => false, isMoving: () => true, isSourceLoaded: () => false,
        getSource: () => ({}), triggerRepaint: vi.fn() };
      const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
        enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
      const parent = { key: 'c:parent', id: 1, coordinates: [0, 0], properties: { cluster_id: 1 }, ancestors: [] };
      const child = { key: 'p:child', id: 'child', coordinates: [0, 0], properties: {}, ancestors: [parent.key] };
      controller.before = new Map([[parent.key, parent]]); controller.capture = () => new Map([[child.key, child]]);
      let reply!: (value: unknown) => void;
      controller.readScene = vi.fn(() => new Promise(resolve => { reply = resolve; }));
      controller.draw = vi.fn(); controller.mask = vi.fn(); controller.applyMask = vi.fn();
      controller.armed = true; controller.zoom = 8; controller.lastCameraZoom = 9;
      controller.onRender('before'); now = 50; zoom = 9.01; controller.onRender('before');
      now = 100; zoom = 9; controller.onMoveStart(); controller.onRender('before');
      expect(controller.readScene).not.toHaveBeenCalled();
      now = 150; controller.onRender('before'); expect(controller.readScene).toHaveBeenCalledWith(9);
      const generation = controller.generation;
      controller.onMoveStart(); controller.onRender('before'); expect(controller.generation).toBe(generation);
      reply(new Map([[child.key, child]]));
      await Promise.resolve(); await Promise.resolve();
      expect(controller.motion?.direction).toBe('split');
      controller.cancel(true);
    } finally { clock.mockRestore(); }
  });
  it('keeps the original zoom scene while viewport density is pending, without restarting its quiet clock', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(200);
    try {
      const map = { getZoom: () => 6, isZooming: () => false, isMoving: () => true, isSourceLoaded: () => true,
        getSource: () => ({}), triggerRepaint: vi.fn() };
      const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
        enabled: () => true, duration: () => 300, limit: () => 1200 }) as any;
      const parent = { key: 'c:parent', id: 1, coordinates: [0, 0], properties: { cluster_id: 1 }, ancestors: [] };
      const child = { key: 'p:child', id: 'child', coordinates: [0, 0], properties: {}, ancestors: [parent.key] };
      controller.before = new Map([[parent.key, parent]]); controller.capture = () => new Map([[child.key, child]]);
      controller.armed = true; controller.zoom = 5; controller.lastCameraZoom = 6; controller.settledAt = 0;
      controller.draw = vi.fn(); controller.mask = vi.fn(); controller.applyMask = vi.fn();
      controller.readScene = vi.fn(async () => controller.capture());
      const restart = vi.spyOn(controller, 'onZoomStart');
      controller.onDisplayPending(true); controller.onRender('before');
      expect(controller.readScene).not.toHaveBeenCalled();
      controller.onDisplayChange(true);
      expect(restart).not.toHaveBeenCalled(); expect(controller.zoom).toBe(5); expect(controller.settledAt).toBe(0);
      controller.onDisplayPending(false); controller.onRender('before');
      await Promise.resolve(); await Promise.resolve();
      expect(controller.motion.direction).toBe('split');
    } finally { clock.mockRestore(); }
  });
  it('coalesces rapid direction changes into one settled batch and discards stale pairing', async () => {
    let now = 0, zoom = 5.2, moving = true;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const map = { getZoom: () => zoom, isZooming: () => moving, isMoving: () => moving,
        isSourceLoaded: () => true, getSource: () => ({}), triggerRepaint: vi.fn() };
      const onState = vi.fn();
      const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false,
        enabled: () => true, duration: () => 210, limit: () => 1200, onState }) as any;
      const child = { key: 'p:child', id: 1, coordinates: [0, 0], properties: {}, ancestors: ['c:parent'] };
      const parent = { key: 'c:parent', id: 2, coordinates: [0, 0], properties: {}, ancestors: [] };
      controller.before = new Map([[child.key, child]]); controller.refreshHeldAncestors(); controller.capture = () => new Map([[parent.key, parent]]);
      controller.draw = vi.fn(); controller.applyMask = vi.fn(); controller.mask = vi.fn();
      let reply!: (pairs: unknown[]) => void;
      controller.findPairs = vi.fn(() => new Promise(resolve => { reply = resolve; }));
      controller.armed = true; controller.zoom = 6; controller.lastCameraZoom = 6;
      controller.onRender('before'); zoom = 5.5; controller.onRender('before'); zoom = 4.8; controller.onRender('before');
      expect(controller.findPairs).not.toHaveBeenCalled(); expect(controller.before.has(child.key)).toBe(true);
      moving = false; now = 100; controller.onRender('before'); now = 249; controller.onRender('before');
      expect(controller.findPairs).not.toHaveBeenCalled();
      now = 250; controller.onRender('before'); controller.onRender('before');
      expect(controller.findPairs).toHaveBeenCalledTimes(1);
      moving = true; controller.onZoomStart(); reply([{ parent, child }]); await Promise.resolve();
      expect(controller.motion).toBeUndefined(); expect(controller.armed).toBe(true);
      moving = false; now = 500; controller.onRender('before'); now = 650; controller.onRender('before'); controller.onRender('before');
      reply([{ parent, child }]); await Promise.resolve();
      expect(controller.findPairs).toHaveBeenCalledTimes(2); expect(controller.motion.pairs).toEqual([{ parent, child }]);
      expect(onState.mock.calls.flat()).not.toContain('interrupted'); controller.cancel(true);
    } finally { clock.mockRestore(); }
  });
  it('adopts new branches during a playing cue and pairs their next merge outside the original viewport', async () => {
    const node = (key: string, lon: number) => ({ key, id: key, coordinates: [lon, 35], properties: {}, layer: 'clusters' });
    const original = node('c:old', -120), arrival = node('c:arrival', -75), parent = node('c:parent', -74);
    let scene = new Map([[arrival.key, arrival]]), zoom = 5.5, moving = true;
    const map = { getZoom: () => zoom, isZooming: () => moving, isMoving: () => moving, isSourceLoaded: () => true, getSource: () => ({}), triggerRepaint: vi.fn(),
      getBounds: () => ({ getWest: () => -130, getSouth: () => 20, getEast: () => -60, getNorth: () => 50 }),
      setFeatureState: vi.fn(), removeFeatureState: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.before = new Map([[original.key, original]]); controller.footprint = [-125, 30, -115, 42];
    controller.capture = () => scene; controller.draw = vi.fn();
    controller.armed = true; controller.zoom = 6; controller.lastCameraZoom = 6;
    controller.maskScope = { keys: new Set([original.key]), retain: true };
    controller.motion = { pairs: [], parents: [], appearing: [], participantKeys: new Set(), direction: 'merge' }; controller.queued = true;
    controller.onRender('before');
    expect(controller.before.get(arrival.key)).toBe(arrival);
    expect(controller.hidden.has(arrival.key)).toBe(false);
    // The unrelated cue finishes; the freshly revealed branch changes level.
    controller.motion = undefined; controller.queued = false;
    scene = new Map([[parent.key, parent]]); zoom = 4.9;
    controller.findPairs = vi.fn(async (_parents, children) => {
      expect(children.get(arrival.key)).toBe(arrival);
      return [{ parent, child: arrival }];
    });
    moving = false; controller.settledAt = performance.now() - 200;
    controller.onRender('before'); controller.onRender('before'); await Promise.resolve();
    expect(controller.hidden.has(parent.key)).toBe(true);
    expect(controller.motion.pairs).toEqual([{ parent, child: arrival }]);
    expect(controller.after.get(parent.key)).toBe(parent);
    expect(controller.before.get(original.key)).toBe(original);
  });
  it('never blanket-hides marks outside the original viewport', () => {
    const map = { getSource: () => ({}), setFeatureState: vi.fn(), removeFeatureState: vi.fn(), redraw: vi.fn(), on: vi.fn(), off: vi.fn(), triggerRepaint: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200 }) as any;
    controller.footprint = [-125, 30, -115, 42];
    controller.presentNodes = new Map([
      ['c:1', { key: 'c:1', id: 1, coordinates: [-120, 35] }],
      ['c:2', { key: 'c:2', id: 2, coordinates: [-75, 40] }],
    ]);
    for (const merging of [false, true]) {
      controller.liveMerge = merging;
      controller.mask(new Set(['c:old']), true);
      expect([...controller.hidden.keys()]).toEqual(['c:1']);
    }
    controller.mask(new Set(), false);
    expect(controller.hidden.size).toBe(0);
  });
  it('holds an unpaired arrival during another cue without painting fading arrivals twice', () => {
    const map = { getCenter: () => ({ lng: 0 }), getLayersOrder: () => [], triggerRepaint: vi.fn() };
    const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true, duration: () => 210, limit: () => 1200, cooldown: () => 0 }) as any;
    const context = { setTransform: vi.fn(), save: vi.fn(), restore: vi.fn(), clearRect: vi.fn() };
    controller.canvas = { width: 320, height: 200, getContext: () => context, getBoundingClientRect: () => ({ width: 320, height: 200 }), setAttribute: vi.fn() };
    const held = { key: 'c:held', properties: {}, layer: 'clusters' }, fading = { key: 'c:fading', properties: {}, layer: 'clusters' };
    controller.before = new Map([[held.key, held], [fading.key, fading]]);
    controller.armed = true; controller.queued = true;
    controller.motion = { direction: 'merge', pairs: [], parents: [], appearing: [fading], participantKeys: new Set([fading.key]), startedAt: performance.now() - 211 };
    controller.mask = vi.fn(); controller.drawNode = vi.fn();
    controller.draw();
    expect(controller.drawNode.mock.calls.filter(call => call[6] === 'icon').map(call => call[1].key)).toEqual(['c:fading', 'c:held']);
  });

  it('starts the configurable cooldown after a settled cue hands pins back to the map', () => {
    let now = 300;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      let zoom = 8;
      const map = { getCenter: () => ({ lng: 0 }), getLayersOrder: () => [], getZoom: () => zoom, isZooming: () => true, isMoving: () => true, getSource: () => undefined,
        getBounds: () => ({ getWest: () => -1, getEast: () => 1, getSouth: () => -1, getNorth: () => 1 }) };
      const onState = vi.fn();
      let cooldown = 800;
      const controller = new NativeClusterMotionController({ getMap: () => map as any, reducedMotion: () => false, enabled: () => true,
        duration: () => 300, limit: () => 1200, cooldown: () => cooldown, onState }) as any;
      const context = { setTransform: vi.fn(), save: vi.fn(), restore: vi.fn(), clearRect: vi.fn() };
      controller.canvas = { width: 320, height: 200, getContext: () => context, getBoundingClientRect: () => ({ width: 320, height: 200 }), setAttribute: vi.fn(), removeAttribute: vi.fn() };
      controller.motion = { direction: 'merge', pairs: [], parents: [], appearing: [], participantKeys: new Set(), startedAt: 0 };
      controller.unmask = vi.fn(() => { controller.motion = undefined; });
      controller.draw();
      expect(controller.unmask).toHaveBeenCalledWith(true);
      expect(controller.lastCompletedAt).toBe(300);
      controller.capture = vi.fn(() => new Map([['c:1', { key: 'c:1', properties: { cluster_id: 1 } }]]));
      controller.image = vi.fn(() => ({}));
      now = 1099;
      controller.onZoomStart();
      zoom = 8.2;
      controller.onRender('before');
      expect(onState).toHaveBeenLastCalledWith('holding');
      expect(controller.armed).toBe(true);
      cooldown = 500;
      controller.onZoomStart();
      expect(controller.armed).toBe(true);
    } finally { clock.mockRestore(); }
  });
});
