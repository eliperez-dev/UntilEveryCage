<script lang="ts">
  import { fade } from 'svelte/transition';
  import { language, tr } from '../app/language';
  import { ISSUE_LABELS, TASK_LABELS, mapProgressPercent, type MapNotice } from './status';
  let { notice }: { notice: MapNotice | null } = $props();
  const loading = $derived(notice?.severity === 'loading');
  const label = $derived(loading ? tr(TASK_LABELS[notice?.task ?? notice?.tasks?.[0] ?? 'map'], $language)
    : tr(notice?.issue ? ISSUE_LABELS[notice.issue] : notice?.message ?? '', $language));
  // A single emphasis marker preserves complete translated phrases without HTML.
  const parts = $derived(/^(.*?)\*\*([^*]+)\*\*(.*?)$/.exec(label));
  const fullMessage = $derived(loading ? label.replace(/\*\*/g, '') : tr(notice?.message ?? label, $language));
</script>

{#if notice}
  <div class="map-startup compact-startup map-status-pill" class:warning={notice.severity === 'warning'} class:error={notice.severity === 'error'}
    data-map-status={notice.severity} out:fade={{duration: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 140}}>
    <span class="indicator" aria-hidden="true">
      {#if loading}{mapProgressPercent(notice.progress)}%
      {:else if notice.severity === 'warning'}
        <svg viewBox="0 0 20 20"><path d="m10 2 8 15H2Z"/><path d="M10 7v4m0 3v.1"/></svg>
      {:else}
        <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/><path d="m7 7 6 6m0-6-6 6"/></svg>
      {/if}
    </span>
    <span class="message" role="status" aria-live="polite" aria-atomic="true" aria-label={fullMessage} title={fullMessage}>
      {#if loading && parts}{parts[1]}<strong>{parts[2]}</strong>{parts[3]}{:else}{label}{/if}
    </span>
    {#if notice.retry}<button type="button" onclick={notice.retry}>{tr('Retry', $language)}</button>{/if}
  </div>
{/if}

<style>
  .map-status-pill { position:absolute; bottom:1rem; left:50%; transform:translateX(-50%); z-index:16; display:grid; grid-template-columns:calc(3ch + 1em) minmax(0,1fr) auto; align-items:center; column-gap:.5rem; width:18rem; max-width:calc(100% - 2rem); box-sizing:border-box; padding:.3rem .6rem; border:1px solid #ffffff24; border-radius:.55rem; background:#141918f2; color:#f4f2ed; box-shadow:0 2px 8px #0003; font:400 .75rem/1.35 system-ui,sans-serif; pointer-events:none; white-space:nowrap; }
  .indicator { text-align:right; font-variant-numeric:tabular-nums; line-height:1; }
  svg { display:block; margin-left:auto; width:.9rem; height:.9rem; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
  .warning { border-color:#e3b45c80; } .warning svg { color:#e3b45c; }
  .error { border-color:#f08c8580; } .error svg { color:#f08c85; }
  .message { min-width:0; overflow:hidden; text-overflow:ellipsis; pointer-events:auto; }
  strong { font-weight:700; }
  button { min-height:2rem; padding:0 .4rem; border:1px solid currentColor; border-radius:.35rem; color:inherit; background:transparent; font:inherit; pointer-events:auto; cursor:pointer; }
  button:focus-visible { outline:2px solid currentColor; outline-offset:3px; }
</style>
