<script lang="ts">
  import { onMount } from 'svelte';
  import type { Receipt } from '../../api/CommunityRepository';
  import { language, tr } from '../language';
  import { trackingHref } from './contributionForm';

  let { receipt, returnMapHref = '#/map', bug = false, onanother }: {
    receipt: Receipt;
    returnMapHref?: string;
    bug?: boolean;
    onanother?(): void;
  } = $props();

  let copyState = $state<'idle' | 'copied' | 'failed'>('idle');
  let heading: HTMLHeadingElement;
  const href = $derived(trackingHref(receipt, returnMapHref));

  onMount(() => heading?.focus());

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(new URL(href, window.location.href).href);
      copyState = 'copied';
    } catch {
      copyState = 'failed';
    }
  }
</script>

<section class="contribution-receipt" aria-labelledby="receipt-heading">
  <h1 id="receipt-heading" bind:this={heading} tabindex="-1">{tr('Contribution received', $language)}</h1>
  <p class="intro">
    {#if bug}<strong>{tr('Report saved.', $language)}</strong>{/if}
    {tr('Thank you. Your submission is waiting for review.', $language)}
  </p>
  {#if receipt.thread_updates_pending}<p class="save-link" role="status">{tr('Confirm by email to follow this post until you unsubscribe.', $language)}</p>{/if}
  <div class="tracking paper-surface">
    <p class="reference">{tr('Reference', $language)} <span>{receipt.submission_id}</span></p>
    <div class="actions">
      <a class="primary" href={href}>
        {tr(bug ? 'Track report' : 'Track submission', $language)} <span aria-hidden="true">→</span>
      </a>
      <button type="button" class:copied={copyState === 'copied'} onclick={copy}>{tr(copyState === 'copied' ? 'Copied' : 'Copy tracking link', $language)}</button>
    </div>
    <p class="save-link">{tr('Save this link. You cannot access your submission again without it.', $language)}</p>
    {#if copyState === 'failed'}
      <p class="copy-error" role="alert">{tr('The link could not be copied. Open Track submission and copy the address instead.', $language)}</p>
    {:else if copyState === 'copied'}
      <span class="sr-only" role="status">{tr('Copied', $language)}</span>
    {/if}
  </div>
  {#if onanother}
    <button type="button" class="text-action" onclick={onanother}>{tr('Make another contribution', $language)}</button>
  {/if}
</section>

<style>
  .contribution-receipt { color: var(--ink); }
  h1 {
    margin: 0;
    font-size: clamp(1.9rem, 4vw, 2.6rem);
    font-weight: 690;
    line-height: 1.12;
    letter-spacing: -.04em;
    overflow-wrap: anywhere;
  }
  .intro { margin: .5rem 0 .85rem; color: var(--ink-secondary); }
  .intro strong { color: var(--ink); font-weight: 650; }
  .tracking { padding: clamp(.8rem, 3vw, 1.2rem); border-radius: .38rem; }
  .reference { margin: 0 0 .65rem; color: var(--ink-muted); font-size: .8rem; }
  .reference span { display: block; margin-top: .16rem; color: var(--ink); overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: .48rem; }
  .actions a, .actions button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: .4rem;
    min-height: 2.75rem;
    padding: .5rem .75rem;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-weight: 650;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
  }
  .actions .primary { border-color: var(--ink); background: var(--ink); color: var(--page); }
  .actions .primary:hover { opacity: .9; }
  .actions button:hover { background: var(--panel-hover); }
  .save-link, .copy-error { margin: .58rem 0 0; font-size: .85rem; }
  .save-link { color: var(--ink-secondary); }
  .text-action {
    min-height: 2.75rem;
    margin-top: .35rem;
    padding: .4rem 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: .2em;
  }
  .text-action:hover { color: var(--ink-secondary); }
  :is(h1, a, button):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  @media (max-width: 36rem) { .actions { display: grid; grid-template-columns: minmax(0, 1fr); } }
</style>
