<script lang="ts">
  import { sourceFileType, sourceLinkLabel } from './sourceLinks';
  import { language, tr } from '../../app/language';
  import { classificationSummary, type ClassificationRecord } from './classificationSummary';
  import { classificationExplanation } from './classificationExplanation';
  let { record, presentation = 'all', inlineDetails = false, showReferences = true }: {
    record: ClassificationRecord;
    presentation?: 'all' | 'summary' | 'details';
    inlineDetails?: boolean;
    showReferences?: boolean;
  } = $props();
  const classification = $derived(classificationSummary(record, label => tr(label, $language)));
  const explanation = $derived(classificationExplanation(record, label => tr(label, $language), $language));
  const hasDetails = $derived(inlineDetails || showReferences || classification.categories.length > 1
    || classification.supportingActivities.length > 0 || classification.sourceLabels.length > 0);
</script>

{#snippet facts()}
  <dl>
    {#if inlineDetails || classification.categories.length > 1}<div><dt>{tr(classification.categories.length === 1 ? 'Category' : 'Categories', $language)}</dt><dd>{classification.categories.join(', ')}</dd></div>{/if}
    {#if classification.supportingActivities.length}<div><dt>{tr('Activity classification', $language)}</dt><dd>{classification.supportingActivities.join(', ')}</dd></div>{/if}
    {#if classification.sourceLabels.length}<div><dt>{tr('Source classification', $language)}</dt><dd>{classification.sourceLabels.join(' · ')}</dd></div>{/if}
    {#if showReferences}<div><dt>{tr('Category definitions', $language)}</dt><dd class="references">{#each explanation.references as reference}<a href={reference.href} target={reference.href.startsWith('https:') ? '_blank' : undefined} rel={reference.href.startsWith('https:') ? 'noopener noreferrer' : undefined}>{tr(reference.label, $language)}{#if sourceFileType(reference.href)} · {sourceLinkLabel(reference.href, '', tr('Download source', $language))}{/if}</a>{/each}</dd></div>{/if}
  </dl>
{/snippet}

<div class="classification-summary">
  {#if presentation !== 'details'}
    <p class="summary" data-classification-explanation>{explanation.text}</p>
  {/if}
  {#if presentation !== 'summary' && hasDetails}
    {#if inlineDetails}
      {@render facts()}
    {:else}
      <details>
        <summary>{tr('Classification details', $language)}</summary>
        {@render facts()}
      </details>
    {/if}
  {/if}
</div>

<style>
  .classification-summary { font: inherit; color: inherit; }
  .summary { margin: .3rem 0 .5rem; line-height: 1.55; overflow-wrap: anywhere; }
  .references { display:flex;flex-direction:column;align-items:flex-start; }
  .references a { display:inline-flex;align-items:center;min-height:2.75rem;text-underline-offset:3px; }
  details { margin-top: .2rem; }
  summary { display: list-item; width: fit-content; min-height: 2.75rem; padding: .65rem 0; cursor: pointer; font-size: .75rem; }
  summary:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
  dl { margin: 0 0 .5rem; }
  dl div { display: grid; grid-template-columns: minmax(5rem, 30%) minmax(0, 1fr); gap: .6rem; padding: .3rem 0; }
  dt { color: var(--ui-muted, var(--ink-muted, #aeb0b0)); font: 400 .75rem/1.5 var(--ui-font); }
  dd { margin: 0; font: inherit; line-height: 1.5; overflow-wrap: anywhere; }
  @media (max-width: 25rem) { dl div { grid-template-columns: 1fr; gap: .15rem; } }
</style>
