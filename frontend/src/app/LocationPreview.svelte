<script lang="ts">
  import { language, tr } from './language';
  import { CATEGORY_PRIMARY_BY_SOURCE_KEY } from '../features/locations/categoryPresentation';
  import { locationPreviewMode, locationPreviewPinFile, locationPreviewZoom } from '../features/locations/locationPreview';
  import { approximateLocationDiameterPercent, APPROXIMATE_LOCATION_FILL, APPROXIMATE_LOCATION_OUTLINE, isApproximateLocation } from '../map/approximateLocation';
  import { locationTileWindow } from '../map/satelliteTiles';
  import { previewTileReferrerPolicy, type PreviewTileImage } from '../map/previewTileImages';

  let { latitude, longitude, precision, category, href, onclick, satellite = false, thumbnail = false, compactPin = false, preparedTiles }: {
    latitude: number;
    longitude: number;
    precision: string;
    category: string;
    href?: string;
    onclick?: (event: MouseEvent) => void;
    satellite?: boolean;
    thumbnail?: boolean;
    compactPin?: boolean;
    preparedTiles?: readonly PreviewTileImage[] | undefined;
  } = $props();

  const exact = $derived(locationPreviewMode(precision) === 'satellite');
  const approximate = $derived(isApproximateLocation(precision));
  const showSatellite = $derived(!approximate && (satellite || exact));
  const imagery = $derived(locationTileWindow(latitude, longitude, locationPreviewZoom(precision, true), showSatellite ? 'satellite' : 'roads'));
  const areaDiameter = $derived(approximate ? approximateLocationDiameterPercent(latitude, imagery.zoom) * 2 / imagery.columns : 0);
  const pinUrl = $derived(`${import.meta.env.BASE_URL}v1-pins/${locationPreviewPinFile(category, CATEGORY_PRIMARY_BY_SOURCE_KEY)}`);
  let pinLoaded = $state(false);
  let pinFailed = $state(false);
  let failedTiles = $state(0);
  const noTilesAvailable = $derived(preparedTiles ? preparedTiles.every(tile => !tile) : failedTiles >= imagery.tiles.length);
  $effect(() => { void pinUrl; pinLoaded = false; pinFailed = false; });
  $effect(() => { void imagery; failedTiles = 0; });
  function showPreparedTile(node: HTMLSpanElement, image: PreviewTileImage | undefined) {
    function update(next: PreviewTileImage | undefined) { node.replaceChildren(...(next ? [next] : [])); }
    update(image);
    return { update };
  }
</script>

<svelte:element this={thumbnail ? 'figure' : 'section'} class="location-preview" class:linked={href} class:thumbnail class:result-satellite-preview={thumbnail} class:compact-pin={compactPin}
  aria-label={tr(showSatellite ? 'Satellite location preview' : 'Approximate road map preview', $language)}>
  <div class="map" aria-hidden="true" data-pin-loaded={pinLoaded}>
    <span class="satellite-tiles" style:--tile-columns={imagery.columns} style:--tile-x={`${imagery.offsetX}%`} style:--tile-y={`${imagery.offsetY}%`}>
      {#each imagery.tiles as tile, index (tile)}
        {#if preparedTiles}
          <span class="prepared-tile" use:showPreparedTile={preparedTiles[index]}></span>
        {:else}
          <img class="satellite-tile" src={tile} alt="" width="256" height="256" loading="lazy" decoding="async"
            referrerpolicy={previewTileReferrerPolicy(showSatellite)}
            onerror={event => { (event.currentTarget as HTMLImageElement).style.visibility = 'hidden'; failedTiles += 1; }} />
        {/if}
      {/each}
      {#if areaDiameter}
        <span class="satellite-area" style:--area-diameter={`${areaDiameter}%`} style:--area-fill={APPROXIMATE_LOCATION_FILL} style:--area-outline={APPROXIMATE_LOCATION_OUTLINE}></span>
      {/if}
    </span>
    {#key pinUrl}
      <img class="satellite-pin" src={pinUrl} alt="" width="50" height="82" decoding="async" onload={() => { pinLoaded = true; }} onerror={() => { pinFailed = true; }} hidden={pinFailed} />
    {/key}
  </div>
  {#if href}<a class="preview-link" {href} {onclick}><span>{tr('Open in Map', $language)} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M8 6h10v10" /></svg></span></a>{/if}
  <svelte:element this={thumbnail ? 'figcaption' : 'div'} class="attribution">
    {#if showSatellite}Tiles © Esri{:else}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>{/if}
  </svelte:element>
  {#if !thumbnail && (pinFailed || noTilesAvailable)}<p class="map-error" role="status">{tr('Location map unavailable.', $language)}</p>{/if}
  {#if !thumbnail && !exact}<p class="approx">{tr('Approximate location', $language)}</p>{/if}
</svelte:element>

<style>
  .location-preview { position: relative; isolation: isolate; overflow: hidden; height: 13rem; margin: 1rem 0; border: 1px solid var(--line); background: #202421; }
  .linked { height: 12rem; }
  .thumbnail { max-width: 24rem; height: clamp(8.3rem, 27vw, 9.9rem); margin: 0 .72rem .675rem; }
  .map { width: 100%; height: 100%; }
  .satellite-tiles {
    position: absolute; top: 50%; left: 50%; width: max(150%, 18rem); aspect-ratio: 1;
    transform: translate(var(--tile-x), var(--tile-y)); display: grid;
    grid-template: repeat(var(--tile-columns), minmax(0, 1fr)) / repeat(var(--tile-columns), minmax(0, 1fr));
  }
  .thumbnail .satellite-tiles { width: 36rem; }
  .satellite-tile, .prepared-tile > :global(img) { display: block; width: 100%; height: 100%; }
  .satellite-area {
    position: absolute; left: calc(-1 * var(--tile-x)); top: calc(-1 * var(--tile-y));
    width: var(--area-diameter); aspect-ratio: 1; transform: translate(-50%, -50%);
    border: 2px solid var(--area-outline); border-radius: 50%; background: color-mix(in srgb, var(--area-fill) 16%, transparent);
  }
  .satellite-pin { position: absolute; top: 50%; left: 50%; width: 56.25px; height: auto; transform: translate(-50%, -100%); }
  .compact-pin .satellite-pin { width: 28px; }
  .thumbnail .satellite-pin { width: 40px; }
  .thumbnail.compact-pin .satellite-pin { width: 20px; }
  .approx, .map-error, .attribution { position: absolute; z-index: 2; margin: 0; padding: .25rem .45rem; background: #171a18; color: #f1efe8; font: .75rem var(--ui-font); }
  .approx, .map-error { left: .5rem; max-width: 48%; pointer-events: none; }
  .approx { top: .5rem; }
  .map-error { bottom: .5rem; }
  .attribution { font-size: .6875rem; right: .25rem; bottom: .25rem; padding: .1rem .3rem; }
  .attribution a { color: inherit; }
  .preview-link { position: absolute; z-index: 1; inset: 0; display: flex; align-items: flex-start; justify-content: flex-end; padding: .5rem; color: var(--ink); text-decoration: none; }
  .preview-link > span { display: inline-flex; align-items: center; min-height: 2.75rem; gap: .4rem; padding: .35rem .65rem; background: var(--panel); border: 1px solid var(--line); border-radius: .25rem; font: 500 .8125rem/1.4 var(--ui-font); }
  .preview-link svg { width: .875rem; height: .875rem; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .preview-link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .preview-link:hover > span { background: var(--panel-hover); }
</style>
