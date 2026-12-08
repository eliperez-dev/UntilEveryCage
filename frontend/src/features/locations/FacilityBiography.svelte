<script lang="ts">
  import { language, tr } from '../../app/language';
  import type { facilityBiography } from './facilityBiography';

  let { biography }: { biography: ReturnType<typeof facilityBiography> } = $props();
</script>

<div class="classification-summary facility-biography">
  <p class="summary short-bio" data-classification-explanation>{biography.shortBio}</p>
  {#if biography.narrative || biography.practice}
    <p class="industry-context" data-facility-context>{biography.narrative}{biography.narrative && biography.practice ? ' ' : ''}{biography.practice}</p>
  {/if}
  {#if biography.details}<p class="record-facts" data-facility-facts>{biography.details}</p>{/if}
  {#if biography.references.length}
    <div class="bio-sources" aria-label={tr('Biography sources', $language)}>
      <span>{tr('Sources', $language)}:</span>
      {#each biography.references as reference (reference.href)}
        <a href={reference.href} target={reference.href.startsWith('https:') ? '_blank' : undefined} rel={reference.href.startsWith('https:') ? 'noopener noreferrer' : undefined}>{tr(reference.label, $language)}</a>
      {/each}
    </div>
  {/if}
</div>

<style>
  .facility-biography { margin: .3rem 0 .75rem; }
  p { margin: 0 0 .65rem; line-height: 1.6; overflow-wrap: anywhere; }
  .bio-sources { display: flex; flex-wrap: wrap; align-items: baseline; gap: .2rem .75rem; font-size: .8125rem; line-height: 1.5; color: var(--ink-secondary); }
  a { display: inline-flex; align-items: center; min-height: 2.75rem; color: var(--link); text-underline-offset: .2em; }
  a:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  @media print { .bio-sources a { min-height: 0; } }
</style>
