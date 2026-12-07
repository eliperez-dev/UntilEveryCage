<script lang="ts">
  import { fade } from 'svelte/transition';
  import { language, tr } from '../app/language';
  import { TASK_LABELS, mapProgressPercent, type MapNotice } from './status';
  import './statusBar.css';
  let { notice }: { notice: MapNotice | null } = $props();
  const label = $derived(tr(notice?.label ?? TASK_LABELS[notice?.task ?? notice?.tasks?.[0] ?? 'map'], $language));
  const parts = $derived(/^(.*?)\*\*([^*]+)\*\*(.*?)$/.exec(label));
  const fullMessage = $derived(label.replace(/\*\*/g, ''));
  const qualifier = $derived(notice?.zoom !== undefined
    ? tr('At zoom {zoom}', $language).replace('{zoom}', String(notice.zoom))
    : notice?.step && notice.total ? tr(notice.task === 'pins' || notice.task === 'restore' ? 'Pass {number}/{total}'
      : notice.task === 'dataset' ? 'Check {number}/{total}' : 'Request {number}/{total}', $language)
      .replace('{number}', String(notice.step)).replace('{total}', String(notice.total)) : '');
</script>

{#if notice}
  <div class="map-startup compact-startup map-status-bar map-status-pill" data-map-status="loading"
    data-progress-mode={notice.estimated ? 'estimated' : 'measured'}
    out:fade={{duration: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 140}}>
    <span class="indicator" aria-hidden="true">{notice.percent ?? mapProgressPercent(notice.progress)}%</span>
    <span class="message" role="status" aria-live="polite" aria-atomic="true" aria-label={fullMessage}
      aria-describedby={qualifier ? 'map-status-qualifier' : undefined}
      title={`${fullMessage}${qualifier ? ` · ${qualifier}` : ''}${notice.estimated ? ` · ${tr('Estimated progress', $language)}` : ''}`}>
      {#if parts}{parts[1]}<strong>{parts[2]}</strong>{parts[3]}{:else}{label}{/if}
      {#if qualifier}<small id="map-status-qualifier" class="qualifier" aria-hidden="true"> · {qualifier}</small>{/if}
    </span>
  </div>
{/if}
