import type { Map } from 'maplibre-gl';

/** Serialized by Playwright and evaluated in the preview. */
export function visibleBasemap() {
  const map = (window as Window & { __UEC_LOCAL_PREVIEW_MAP__?: Map }).__UEC_LOCAL_PREVIEW_MAP__;
  const style = map?.getStyle();
  const slots = ['base', 'alternate-base'].filter(id => style?.sources[id]?.type === 'raster');
  const shown = slots.filter(id => map?.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  const visible = shown.filter(id => map?.getPaintProperty(id, 'raster-opacity') !== 0);
  const active = visible[0];
  const source = active && style?.sources[active];
  return {
    active,
    tiles: source && source.type === 'raster' ? source.tiles ?? [] : [],
    loaded: Boolean(active && map?.isSourceLoaded(active)),
    visibleLayers: visible.length,
    pending: shown.length > visible.length,
  };
}
