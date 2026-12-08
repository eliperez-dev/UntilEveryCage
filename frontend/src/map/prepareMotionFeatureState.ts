import type { Map as MapLibreMap } from 'maplibre-gl';

/** Run only in the custom layer's prerender, after native symbol placement.
 * Flush participating facility sources before their symbols draw.
 * Never render the scene again or advance camera/source-selection tasks.
 * Version-locked by check-cluster-cache-engine.mjs.
 */
export function prepareMotionFeatureState(map: MapLibreMap, sources: readonly string[] = ['locations']): void {
  const native = map as unknown as {
    style?: { tileManagers?: Record<string, { prepare(context: unknown): void }> };
    painter?: { context: unknown };
  };
  if (native.painter) for (const id of sources) native.style?.tileManagers?.[id]?.prepare(native.painter.context);
}
