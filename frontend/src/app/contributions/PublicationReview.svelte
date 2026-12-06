<script lang="ts">
  import { untrack } from 'svelte';
  import { createReviewedContributionsRepository, validatePublication, type PublicationDraft, type ReviewOutcome } from '../../api/ReviewedContributionsRepository';
  import type { ReviewRow } from '../../api/CommunityRepository';
  import { language, tr } from '../language';
  let { row, token, onpublished }: { row: ReviewRow; token: string; onpublished(): void } = $props();
  let title = $state(untrack(() => row.title ?? '')), body = $state(untrack(() => row.description ?? ''));
  let sources = $state(untrack(() => [...new Set([row.source_url, ...(row.source_urls ?? [])].filter((value): value is string => Boolean(value)))].join('\n')));
  let observed = $state(untrack(() => row.observed_on ?? '')), outcome = $state<ReviewOutcome>('inconclusive'), summary = $state('');
  let preview = $state(false), busy = $state(false), error = $state('');
  const repository = createReviewedContributionsRepository();
  const draft = (): PublicationDraft => ({ title: title.trim(), body: body.trim(), source_urls: [...new Set(sources.split(/\r?\n/).map(s => s.trim()).filter(Boolean))],
    ...(observed ? { observed_on: observed } : {}), review_outcome: outcome, review_summary: summary.trim() });
  async function publish(event: SubmitEvent) {
    event.preventDefault(); if (!preview || busy) return; busy = true; error = '';
    try { await repository.publish(token, row.submission_id, draft()); onpublished(); }
    catch { error = 'Publication failed. Check the review details, permission and facility eligibility, then try again.'; }
    finally { busy = false; }
  }
  function showPreview() {
    error = '';
    try { validatePublication(draft()); preview = true; }
    catch { error = 'Complete the public text and review summary, and use up to eight valid source links.'; }
  }
</script>
<details class="publication-review"><summary>{tr('Prepare public contribution', $language)}</summary>
  <p class="note">{tr('Approve the exact public version below. Private notes and contact details are never copied into it.', $language)}</p>
  <form onsubmit={publish} oninput={() => preview = false}>
    <label>{tr('Public title', $language)}<input required maxlength="160" bind:value={title} /></label>
    <label>{tr('Public explanation', $language)}<textarea required maxlength="8000" rows="5" bind:value={body}></textarea></label>
    <label>{tr('Source links (one per line)', $language)}<textarea rows="3" bind:value={sources}></textarea></label>
    <label>{tr('Observation date (optional)', $language)}<input type="date" bind:value={observed} /></label>
    <label>{tr('Factual review outcome', $language)}<select bind:value={outcome}><option value="corroborated">{tr('Corroborated', $language)}</option><option value="inconclusive">{tr('Inconclusive', $language)}</option><option value="disputed">{tr('Disputed', $language)}</option></select></label>
    <label>{tr('Public review summary', $language)}<textarea required maxlength="2000" rows="3" bind:value={summary}></textarea></label>
    <button type="button" disabled={busy || !title.trim() || !body.trim() || !summary.trim()} onclick={showPreview}>{tr('Preview public contribution', $language)}</button>
    {#if preview}
      <article class="public-preview" aria-label={tr('Public contribution preview', $language)}>
        <p class="note">{tr('Community-submitted', $language)} · {tr('Approved for publication', $language)}</p><h3>{title.trim()}</h3>
        <p>{tr('Facility', $language)}: <a href={`#/records/${row.target_record_id}`}>{row.target_record_id}</a></p>
        {#if observed}<p>{tr('Observed', $language)}: {observed}</p>{/if}
        <p class="public-body">{body.trim()}</p><h4>{tr('Moderator review', $language)}</h4><p>{tr(({corroborated:'Corroborated',inconclusive:'Inconclusive',disputed:'Disputed'})[outcome], $language)}</p><p class="public-body">{summary.trim()}</p>
        <ul>{#each draft().source_urls as source}<li>{source}</li>{/each}</ul>
      </article>
      <button class="publish" type="submit" disabled={busy}>{tr(busy ? 'Publishing…' : 'Approve and publish contribution', $language)}</button>
    {/if}
    {#if error}<p role="alert">{tr(error, $language)}</p>{/if}
  </form>
</details>
<style>
  details { margin-top:1rem; padding-top:.5rem; border-top:1px solid var(--line); } summary { cursor:pointer; padding:.5rem 0; min-height:2.75rem; }
  form,label { display:grid; gap:.45rem; } form { gap:.85rem; } label { font-size:.85rem; }
  input,textarea,select,button { min-width:0; width:100%; min-height:2.75rem; padding:.6rem .75rem; border:1px solid var(--line-strong); background:var(--panel); color:var(--ink); font:inherit; }
  textarea { resize:vertical; } button { cursor:pointer; width:fit-content; } button:disabled { opacity:.6; cursor:wait; }
  .publish { background:var(--ink); color:var(--page); } .note { font-size:.8rem; color:var(--ink-muted); }
  .public-preview { padding:1rem; border:1px solid var(--line-strong); } .public-body { white-space:pre-wrap; overflow-wrap:anywhere; } li { overflow-wrap:anywhere; }
  :is(input,textarea,select,button,summary):focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
</style>
