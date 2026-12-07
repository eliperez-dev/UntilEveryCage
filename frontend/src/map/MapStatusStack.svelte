<script lang="ts">
  import { getContext, onMount, onDestroy, untrack } from 'svelte';
  import { MAP_STATUS_CONTEXT, type MapNotice, type MapStatus } from './status';
  import MapStatusPill from './MapStatusPill.svelte';
  import MapIssueBar from './MapIssueBar.svelte';
  let { loading, warning }: { loading: MapNotice | null; warning: MapNotice | null } = $props();
  const loadingActive = $derived(Boolean(loading));
  const tracker = getContext<MapStatus | undefined>(MAP_STATUS_CONTEXT);
  let shown = $state<MapNotice | null>(null), raised = $state(false), fading = $state(false);
  let hide: ReturnType<typeof setTimeout> | undefined;
  // Keep a warning's raised position until its fade ends, even if loading ends first.
  $effect(() => {
    const next = warning, hasLoading = loadingActive;
    untrack(() => {
      if (next) {
        if (hide !== undefined) { clearTimeout(hide); hide = undefined; }
        if (!shown) raised = false;
        shown = next; fading = false;
        if (hasLoading) raised = true;
      } else if (shown && !fading) {
        fading = true;
        const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 140;
        hide = setTimeout(() => { shown = null; raised = false; fading = false; hide = undefined; }, duration);
      }
    });
  });
  onMount(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => tracker?.setReducedMotion(media.matches);
    const visibility = () => tracker?.setVisible(!document.hidden);
    motion(); visibility(); media.addEventListener('change', motion); document.addEventListener('visibilitychange', visibility);
    return () => { media.removeEventListener('change', motion); document.removeEventListener('visibilitychange', visibility); };
  });
  onDestroy(() => { if (hide !== undefined) clearTimeout(hide); });
</script>

<div class="map-status-stack">
  <MapStatusPill notice={loading} />
  {#if shown}<MapIssueBar notice={shown} {raised} {fading} />{/if}
</div>

<style>
  .map-status-stack { position:absolute; bottom:1rem; left:50%; transform:translateX(-50%); z-index:16; width:18rem; max-width:calc(100% - 2rem); height:1.8rem; pointer-events:none; }
</style>
