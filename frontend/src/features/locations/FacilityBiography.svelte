<script lang="ts">
  import type { facilityBiography } from './facilityBiography';

  let { biography }: { biography: ReturnType<typeof facilityBiography> } = $props();
</script>

<div class="classification-summary facility-biography">
  <p class="summary short-bio" data-classification-explanation>{biography.shortBio}</p>
  {#if biography.narrative || biography.practice}
    <p class="industry-context" data-facility-context>{biography.narrative}{biography.narrative && biography.practice ? ' ' : ''}{biography.practice}</p>
  {/if}
  {#if biography.details}<p class="record-facts" data-facility-facts>{biography.details}</p>{/if}
</div>

<style>
  .facility-biography { margin: .3rem 0 .75rem; }
  p { margin: 0 0 .65rem; line-height: 1.6; overflow-wrap: anywhere; }
</style>
