<script lang="ts">
  import { language, tr } from '../language';
</script>
<span class="moderator-badge" title={tr('Posted through authenticated project moderator access. This identifies the author’s role, not factual verification.', $language)}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2.5 6 2.2 2.2 4.8-4.8" /></svg>{tr('Moderator', $language)}</span>
<style>
  .moderator-badge { display:inline-flex; align-items:center; gap:.25rem; width:fit-content; vertical-align:middle; border:1px solid var(--line-strong); padding:.1rem .35rem; color:var(--ink-secondary); background:var(--panel-hover); font:500 .625rem/1.4 var(--ui-font); white-space:nowrap; }
  svg { width:.75rem; height:.75rem; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
</style>
