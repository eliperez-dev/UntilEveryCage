<script lang="ts">
  import { contributionHref, contributionFacilityHref, type PublishedContribution } from '../../api/ReviewedContributionsRepository';
  import { language, tr } from '../language';
  let { contribution, full = false }: { contribution: PublishedContribution; full?: boolean } = $props();
  const outcome = $derived(({ corroborated: 'Corroborated', inconclusive: 'Inconclusive', disputed: 'Disputed' })[contribution.review_outcome]);
  const date = (value: string) => new Intl.DateTimeFormat($language, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
</script>
<article class:full>
  <p class="context">{tr('Community-submitted', $language)} · {tr('Approved for publication', $language)}</p>
  {#if full}<h1>{contribution.title}</h1>{:else}<h2><a href={contributionHref(contribution.contribution_id)}>{contribution.title}</a></h2>{/if}
  <a class="facility" href={contributionFacilityHref(contribution)}>{contribution.facility_name || tr('Name not provided', $language)}{#if contribution.locality || contribution.country_code}<span> · {[contribution.locality, contribution.country_code].filter(Boolean).join(', ')}</span>{/if}</a>
  <p class="dates">{tr('Published', $language)} <time datetime={contribution.published_at}>{date(contribution.published_at)}</time>{#if contribution.observed_on} · {tr('Observed', $language)} <time datetime={contribution.observed_on}>{date(contribution.observed_on)}</time>{/if}</p>
  <p class="body">{full ? contribution.body : contribution.body.length > 280 ? `${contribution.body.slice(0, 280)}…` : contribution.body}</p>
  <p class="review-state">{tr('Project review', $language)}: {tr(outcome, $language)}</p>
  {#if full}
    <section aria-label={tr('Review details', $language)}><h2>{tr('Moderator review', $language)}</h2><p class="body">{contribution.review_summary}</p><p class="dates">{tr('Reviewed', $language)} <time datetime={contribution.reviewed_at}>{date(contribution.reviewed_at)}</time> · {tr('Project reviewer', $language)} · {tr('Version', $language)} {contribution.version}</p><p class="note">{tr('Approval applies to this contribution. Changes to the facility database are reviewed separately.', $language)}</p></section>
    {#if contribution.source_urls.length}<section aria-label={tr('Sources', $language)}><h2>{tr('Sources', $language)}</h2><ul>{#each contribution.source_urls as source}<li><a href={source} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">{source}</a></li>{/each}</ul></section>{/if}
  {/if}
</article>
<style>
  article { min-width:0; padding:1.2rem 0; border-top:1px solid var(--line); }
  article.full { border:0; padding-top:.75rem; }
  .context,.dates,.note { color:var(--ink-muted); font-size:.8rem; line-height:1.6; }
  .context { margin:0 0 .35rem; }
  h1 { margin:.35rem 0 .75rem; font-size:clamp(1.5rem,4vw,2rem); line-height:1.25; }
  h2 { margin:.35rem 0 .6rem; font-size:1.1rem; line-height:1.4; font-weight:600; }
  a { color:var(--ink); text-underline-offset:.2em; overflow-wrap:anywhere; }
  h2 a { text-decoration:none; } h2 a:hover { text-decoration:underline; }
  .facility { font-size:.85rem; } .facility span { color:var(--ink-muted); }
  .body { white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.7; }
  .review-state { font-size:.8rem; font-weight:500; }
  section { margin-top:1.5rem; padding-top:.75rem; border-top:1px solid var(--line); }
  ul { padding-left:1.2rem; } li { padding:.3rem 0; }
  a:focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
</style>
