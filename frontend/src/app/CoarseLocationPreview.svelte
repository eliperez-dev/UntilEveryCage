<script lang="ts">
  import { language, tr } from './language';
  import { createCollapsedAttributionControl } from '../map/attributionControl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import type { Map as MapLibreMap } from 'maplibre-gl';
  import workerUrl from '../map/persistentMapWorker.ts?worker&url';
  import { CATEGORY_PRIMARY_BY_SOURCE_KEY } from '../features/locations/categoryPresentation';
  import { locationPreviewMode, locationPreviewPinFile, locationPreviewZoom } from '../features/locations/locationPreview';
  import { addCoarseAreaLayers, coarseAreaBounds, type CoarseBoundary } from '../features/locations/coarseArea';

  let { latitude, longitude, precision, category, href, onclick, satellite = false, boundary }: { latitude: number; longitude: number; precision: string; category: string; href?: string; onclick?: (event: MouseEvent) => void; satellite?: boolean; boundary?: CoarseBoundary } = $props();
  let host = $state<HTMLDivElement>();
  let error = $state(false);
  let pinLoaded = $state(false);
  let exact = $derived(locationPreviewMode(precision) === 'satellite');
  let showSatellite = $derived(!boundary && (satellite || exact));

  $effect(() => {
    const container = host;
    const lat = latitude;
    const lon = longitude;
    const precisionValue = precision;
    const categoryValue = category;
    const imagery = showSatellite ? 'satellite' : 'vector';
    const area = boundary;
    if (!container || !Number.isFinite(lat) || !Number.isFinite(lon)) return;

    let disposed = false;
    let map: MapLibreMap | undefined;
    let attributionObserver: ResizeObserver | undefined;
    error = false;
    pinLoaded = false;
    void (async () => {
      try {
        const [maplibregl, styles] = await Promise.all([import('maplibre-gl'), import('../map/baseMapStyle')]);
        if (disposed) return;
        maplibregl.setWorkerUrl(workerUrl);
        const instance = new maplibregl.Map({
          container,
          style: styles.createBaseStyle(imagery, { includeTransport: false }) as never,
          center: [lon, lat],
          zoom: locationPreviewZoom(precisionValue),
          attributionControl: false,
          interactive: false,
        });
        instance.addControl(createCollapsedAttributionControl(maplibregl), 'bottom-right');
        map = instance;
        const fitArea = () => {
          if (!area || disposed) return;
          const attribution = container.querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
          const attributionHeight = attribution ? container.getBoundingClientRect().bottom - attribution.top : 0;
          container.parentElement?.style.setProperty('--preview-attribution-height', `${attributionHeight}px`);
          instance.fitBounds(coarseAreaBounds(area), { padding: { top: 24, left: 24, right: 24, bottom: Math.max(24, attributionHeight + 12) }, maxZoom: 12, duration: 0 });
        };
        instance.on('resize', fitArea);
        instance.on('error', event => {
          if (/worker failed to load/i.test(event.error.message)) {
            pinLoaded = false;
            error = true;
          }
        });
        instance.once('style.load', () => {
          if (disposed) return;
          if (area) {
            instance.addSource('record-locality-area', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: area } });
            addCoarseAreaLayers(instance, 'record-locality-area');
            fitArea();
            const attribution = container.querySelector('.maplibregl-ctrl-attrib');
            if (attribution) { attributionObserver = new ResizeObserver(fitArea); attributionObserver.observe(attribution); }
          }
          instance.addSource('record-location', {
            type: 'geojson',
            data: { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} },
          });
          void instance.loadImage(`${import.meta.env.BASE_URL}v1-pins/${locationPreviewPinFile(categoryValue, CATEGORY_PRIMARY_BY_SOURCE_KEY)}`).then(({ data }) => {
            if (disposed) return;
            instance.addImage('record-location-pin', data);
            instance.addLayer({
              id: 'record-location-pin', type: 'symbol', source: 'record-location',
              layout: { 'icon-image': 'record-location-pin', 'icon-anchor': 'bottom', 'icon-size': 0.56 },
            });
            if (!disposed && !error && instance.getLayer('record-location-pin')) pinLoaded = true;
          }).catch(() => { if (!disposed) error = true; });
        });
      } catch {
        if (!disposed) error = true;
      }
    })();
    return () => { disposed = true; attributionObserver?.disconnect(); map?.remove(); };
  });
</script>

<section class="location-preview" class:linked={href} aria-label={tr(showSatellite ? 'Satellite location preview' : 'Approximate road map preview', $language)}>
  <div class="map" bind:this={host} data-pin-loaded={pinLoaded}></div>
  {#if href}<a class="preview-link" {href} {onclick}><span>{tr('Open in Map', $language)} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M8 6h10v10" /></svg></span></a>{/if}
  {#if error}<p class="map-error" role="status">{tr("Location map unavailable.", $language)}</p>{/if}
  {#if !exact}<p class="approx">{tr("Approximate location", $language)}</p>{/if}
</section>

<style>
  .location-preview{position:relative;height:13rem;margin:1rem 0;border:1px solid #414843;background:#202421}.map{width:100%;height:100%}.approx,.map-error{position:absolute;left:.5rem;top:.5rem;margin:0;padding:.25rem .45rem;background:#171a18;color:#f1efe8;font:.75rem var(--ui-font)}.map-error{top:auto;bottom:.5rem}
  .linked { height: 12rem; border-color: var(--line); }
  .preview-link { position: absolute; inset: 0; display: flex; align-items: flex-start; justify-content: flex-end; padding: .5rem; color: var(--ink); text-decoration: none; }
  .preview-link > span { display: inline-flex; align-items: center; min-height: 2.75rem; gap: .4rem; padding: .35rem .65rem; background: var(--panel); border: 1px solid var(--line); border-radius: .25rem; font: 500 .8125rem/1.4 var(--ui-font); }
  .preview-link svg { width: .875rem; height: .875rem; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .preview-link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .preview-link:hover > span { background: var(--panel-hover); }
  .linked :global(.maplibregl-ctrl-bottom-right) { z-index: 2; }
  .linked .approx, .linked .map-error { pointer-events: none; }
  .linked .approx { top: .5rem; bottom: auto; max-width: calc(100% - 3rem); }
  .linked .map-error { top: .5rem; bottom: auto; max-width: 53%; }
</style>
