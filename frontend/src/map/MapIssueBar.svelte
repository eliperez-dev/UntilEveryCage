<script lang="ts">
  import { language, tr } from '../app/language';
  import { ISSUE_LABELS, type MapNotice } from './status';
  import './statusBar.css';
  let { notice, raised, fading }: { notice: MapNotice; raised: boolean; fading: boolean } = $props();
  const label = $derived(tr(notice.issue ? ISSUE_LABELS[notice.issue] : notice.message ?? '', $language));
  const fullMessage = $derived(tr(notice.message ?? label, $language));
</script>

<div class="map-status-bar map-issue-bar" class:raised class:fading class:error={notice.severity === 'error'}
  data-map-status={notice.severity} aria-hidden={fading ? true : undefined}>
  <span class="indicator" aria-hidden="true">
    <svg viewBox="0 0 20 20">
      {#if notice.severity === 'error'}<circle cx="10" cy="10" r="8"/><path d="m7 7 6 6m0-6-6 6"/>
      {:else}<path d="m10 2 8 15H2Z"/><path d="M10 7v4m0 3v.1"/>{/if}
    </svg>
  </span>
  <span class="message" role="status" aria-live="polite" aria-atomic="true" aria-label={fullMessage} title={fullMessage}>{label}</span>
  {#if notice.retry}<button type="button" disabled={fading} onclick={notice.retry}>{tr('Retry', $language)}</button>{/if}
</div>
