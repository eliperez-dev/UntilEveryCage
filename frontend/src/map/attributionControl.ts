import type { Map } from 'maplibre-gl';

/** Keep MapLibre's accessible credit toggle, but start closed at every size. */
export function createCollapsedAttributionControl({ AttributionControl }: Pick<typeof import('maplibre-gl'), 'AttributionControl'>) {
  return new class extends AttributionControl {
    constructor() { super({ compact: true }); }
    override onAdd(map: Map) {
      const element = super.onAdd(map);
      // Mark compact before source metadata arrives so it cannot auto-expand.
      element.classList.add('maplibregl-compact');
      element.classList.remove('maplibregl-compact-show');
      element.removeAttribute('open');
      return element;
    }
  }();
}
