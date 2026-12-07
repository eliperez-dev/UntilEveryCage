<script lang="ts">
  import { fade } from 'svelte/transition';
  import { language, tr } from '../app/language';
  import { TASK_LABELS, type MapNotice } from './status';
  let { notice }: { notice: MapNotice | null } = $props();
  const message = $derived.by(() => {
    if (!notice) return '';
    if (notice.message) return tr(notice.message, $language);
    const tasks = notice.tasks ?? [];
    if (tasks.length === 2 && tasks.includes('tiles') && tasks.includes('locations')) return tr('Loading map tiles and locations…', $language);
    if (tasks.length === 2 && tasks.includes('tiles') && tasks.includes('pins')) return tr('Preparing pins and loading map tiles…', $language);
    return tasks.map(task => tr(TASK_LABELS[task], $language).replace(/…$/, '')).join(' · ') + '…';
  });
</script>

{#if notice}
  <div class="map-startup compact-startup map-status-pill" class:warning={notice.severity === 'warning'} class:error={notice.severity === 'error'}
    data-map-status={notice.severity} out:fade={{duration: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 140}}>
    {#if notice.severity === 'loading'}
      <svg class="activity" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 3a7 7 0 0 1 7 7"/></svg>
    {:else if notice.severity === 'warning'}
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 2 8 15H2Z"/><path d="M10 7v4m0 3v.1"/></svg>
    {:else}
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="m7 7 6 6m0-6-6 6"/></svg>
    {/if}
    <span class="message" role="status" aria-live="polite" aria-atomic="true">{message}</span>
    {#if notice.severity === 'loading' && notice.progress}
      <span class="progress" aria-hidden="true">{tr('{ready}/{total} visible tiles ready', $language).replace('{ready}', String(notice.progress.ready)).replace('{total}', String(notice.progress.total))}</span>
    {/if}
    {#if notice.retry}<button type="button" onclick={notice.retry}>{tr('Retry', $language)}</button>{/if}
  </div>
{/if}

<style>
  .map-status-pill { position:absolute; bottom:1rem; left:50%; transform:translateX(-50%); z-index:16; display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:.4rem .6rem; width:max-content; max-width:calc(100% - 2rem); box-sizing:border-box; padding:.55rem .8rem; border:1px solid #ffffff24; border-radius:.9rem; background:#141918f2; color:#f4f2ed; box-shadow:0 2px 12px #0003; font:400 .78rem/1.35 system-ui,sans-serif; pointer-events:none; }
  svg { width:1rem; height:1rem; flex:none; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
  .activity circle { opacity:.25; } .activity { animation:turn 1s linear infinite; }
  .warning { border-color:#e3b45c80; } .warning svg { color:#e3b45c; }
  .error { border-color:#f08c8580; } .error svg { color:#f08c85; }
  .message { min-width:0; text-align:center; overflow-wrap:anywhere; }
  .progress { color:#bfc8c3; font-variant-numeric:tabular-nums; }
  button { min-height:2.5rem; padding:.15rem .55rem; border:1px solid currentColor; border-radius:.5rem; color:inherit; background:transparent; font:inherit; pointer-events:auto; cursor:pointer; }
  button:focus-visible { outline:2px solid currentColor; outline-offset:3px; }
  @keyframes turn { to { transform:rotate(360deg); } }
  @media (prefers-reduced-motion:reduce) { .activity { animation:none; } }
</style>
