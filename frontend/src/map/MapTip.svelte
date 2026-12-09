<script lang="ts">
  import { language, tr } from '../app/language';
  import OverlayCloseIcon from '../app/OverlayCloseIcon.svelte';
  import RecordActionIcon from '../features/search/RecordActionIcon.svelte';
  import MapControlIcon from './MapControlIcon.svelte';
  import { mapTips, type MapTipId } from './mapTips';

  let { tip, ondismiss }: { tip: MapTipId; ondismiss(event: MouseEvent): void } = $props();
</script>

<aside class="map-tip" class:paper={tip === 'full-record'} aria-label={tr('Map tip', $language)} data-map-tip={tip}>
  <span class="tip-message" id={`map-tip-${tip}`}>
    <span class="tip-icon" aria-hidden="true">
      {#if tip === 'filters' || tip === 'legend'}
        <MapControlIcon kind={tip} />
      {:else}
        <RecordActionIcon kind={tip === 'pin' || tip === 'result-location' ? 'pin' : 'preview'} />
      {/if}
    </span>{tr(mapTips[tip], $language)}
  </span>
  <button type="button" aria-label={tr('Dismiss tip', $language)} aria-describedby={`map-tip-${tip}`} onclick={ondismiss}>
    <OverlayCloseIcon />
  </button>
</aside>

<style>
  .map-tip { display: flex; align-items: center; gap: .45rem; box-sizing: border-box; min-width: 0;
    max-width: 100%; padding-inline-start: .65rem; border: 1px solid var(--line-strong);
    border-radius: var(--map-overlay-radius, .65rem); background: var(--panel);
    color: var(--ink); font: .8125rem/1.3 var(--ui-font); pointer-events: auto; }
  .tip-message { flex: 1; min-width: 0; padding-block: .3rem; overflow-wrap: anywhere; }
  .tip-icon { display: inline-flex; vertical-align: -.24em; margin-inline-end: .32em; }
  .map-tip button { display: grid; place-items: center; flex: none; width: 44px; min-height: 44px;
    margin-inline-start: auto; padding: 0; border: 0; border-radius: inherit; background: transparent;
    color: inherit; cursor: pointer; }
  .map-tip button:hover { background: var(--panel-hover); }
  .map-tip button:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; }
  .paper { margin-top: .4rem; border-color: #d8d3c4; background: #efede4; color: #262421; }
  .paper button:hover { background: #e4e0d4; }
  .paper button:focus-visible { outline-color: #262421; }
</style>
