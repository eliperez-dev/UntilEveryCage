<script lang="ts">
  import type {ReviewRow} from '../../api/CommunityRepository';
  import {language,tr} from '../language';
  import {countryName} from '../countryOptions';
  import ForumPost from './ForumPost.svelte';
  let {row}:{row:ReviewRow}=$props();
  const sources=$derived([...new Set([row.source_url,...(row.source_urls??[])].filter((value):value is string=>Boolean(value)))]);
</script>
<section class="submitted-version" aria-label={tr('Submitted version',$language)}>
  <h3>{tr('Submitted version',$language)}</h3>
  <div class="paper-surface submitted-reader">
  <ForumPost authorRole={row.author_role??'community'} author={row.public_username||tr('Anonymous',$language)} named={!!row.public_username} publishedAt={row.created_at} reply={row.kind==='reply'}>
    {#if row.description}<p class="submitted-message">{row.description}</p>{:else}<p class="not-supplied">{tr('No message supplied.',$language)}</p>{/if}
    {#if row.kind!=='reply'&&row.kind!=='report'}<div class="source-material"><strong>{tr('Source links',$language)}</strong>{#if sources.length}<ul>{#each sources as source}<li><a href={source} target="_blank" rel="noreferrer">{source}</a></li>{/each}</ul>{:else}<p class="not-supplied">{tr('No source links supplied.',$language)}</p>{/if}{#if row.kind!=='general'}<p class="observed"><strong>{tr('Observation date',$language)}</strong><span>{row.observed_on||tr('Not supplied',$language)}</span></p>{/if}</div>{/if}
    {#if row.label||row.country_code||row.locality||row.claimed_activity||row.location_text||row.claimed_latitude!==undefined||row.claimed_precision||row.location_input_method||row.duplicate_record_id}<dl class="submitted-fields" aria-label={tr('Facility and location details',$language)}>{#if row.label}<div><dt>{tr('Facility name',$language)}</dt><dd>{row.label}</dd></div>{/if}{#if row.country_code||row.locality}<div><dt>{tr('Location',$language)}</dt><dd>{[row.country_code?countryName(row.country_code):'',row.locality].filter(Boolean).join(' · ')}</dd></div>{/if}{#if row.claimed_activity}<div><dt>{tr('Primary activity',$language)}</dt><dd>{row.claimed_activity.replaceAll('_',' ')}</dd></div>{/if}{#if row.location_text}<div><dt>{tr('Location note',$language)}</dt><dd>{row.location_text}</dd></div>{/if}{#if row.claimed_latitude!==undefined}<div><dt>{tr('Suggested coordinates · not verified',$language)}</dt><dd>{row.claimed_latitude}, {row.claimed_longitude}</dd></div>{/if}{#if row.claimed_precision}<div><dt>{tr('Location detail',$language)}</dt><dd>{row.claimed_precision}</dd></div>{/if}{#if row.location_input_method}<div><dt>{tr('Location entered using',$language)}</dt><dd>{row.location_input_method==='manual_pin'?'map pin':row.location_input_method==='text'?'typed coordinates or text':'other'}</dd></div>{/if}{#if row.duplicate_record_id}<div><dt>{tr('Possible duplicate',$language)}</dt><dd><a href={`#/records/${row.duplicate_record_id}`} target="_blank" rel="noreferrer">{tr('Open possible duplicate record',$language)} ↗</a></dd></div>{/if}</dl>{/if}
    {#if row.expected_behavior}<p><strong>{tr('Expected behavior',$language)}</strong><br />{row.expected_behavior}</p>{/if}{#if row.reproduction_steps}<p class="submitted-message"><strong>{tr('Steps to reproduce',$language)}</strong><br />{row.reproduction_steps}</p>{/if}{#if row.page_url}<p><a href={row.page_url} target="_blank" rel="noreferrer">{tr('Reported page',$language)} ↗</a></p>{/if}
    {#if row.private_note}<aside class="private-note"><strong>{tr('Private supporting note · moderators only',$language)}</strong><p>{row.private_note}</p></aside>{/if}
  </ForumPost>
  </div>
</section>
<style>
  .submitted-version { min-width: 0; }
  h3 { margin: 0 0 .5rem; font-size: .98rem; font-weight: 660; }
  .submitted-reader { padding: clamp(.72rem, 2.5vw, 1.2rem); border: 1px solid var(--line); border-radius: .38rem; }
  .submitted-reader :global(.forum-post) {
    grid-template-columns: minmax(0,1fr) auto;
    margin: 0;
    border: 0;
    background: transparent;
  }
  .submitted-reader :global(.post-author) {
    display: flex;
    flex-flow: row wrap;
    align-items: center;
    min-width: 0;
    gap: .24rem .5rem;
    padding: 0 .6rem .5rem 0;
    border: 0;
    --contribution-avatar-size: 2rem;
  }
  .submitted-reader :global(.contributor-label) { display: none; }
  .submitted-reader :global(.post-content) { display: contents; }
  .submitted-reader :global(.post-content > header) {
    justify-content: flex-end;
    padding: 0 0 .5rem;
    border: 0;
    font-size: .79rem;
    font-variant-numeric: tabular-nums;
  }
  .submitted-reader :global(.post-content > :not(header)) { grid-column: 1 / -1; }
  .submitted-message { margin: .35rem 0 .7rem; white-space: pre-wrap; overflow-wrap: anywhere; font-size: .94rem; line-height: 1.65; }
  .source-material, .submitted-fields { margin: .54rem 0; padding-top: .68rem; border-top: 1px solid var(--line); font-size: .82rem; }
  .source-material > strong, .observed strong, .private-note strong { font-weight: 630; }
  ul { padding-inline-start: 1.12rem; margin: .3rem 0 .58rem; }
  li { padding-block: .14rem; }
  a { color: var(--link); text-underline-offset: .2em; overflow-wrap: anywhere; }
  a:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .not-supplied { margin: .32rem 0 .6rem; color: var(--ink-muted); font-size: .8rem; }
  .observed { display: flex; gap: .3rem .62rem; align-items: baseline; flex-wrap: wrap; margin: .42rem 0 0; }
  .observed span, .submitted-fields dt { color: var(--ink-muted); }
  .submitted-fields { display: grid; gap: .46rem; }
  .submitted-fields > div { display: grid; grid-template-columns: minmax(7rem, 9rem) minmax(0,1fr); gap: .6rem; }
  .submitted-fields dd { margin: 0; overflow-wrap: anywhere; }
  .private-note {
    border-inline-start: 2px solid var(--line-strong);
    padding: .62rem .72rem;
    background: var(--page-sunken);
    margin: .65rem 0 0;
    font-size: .82rem;
  }
  .private-note p { margin: .32rem 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }

  @media (max-width: 38rem) {
    .submitted-reader :global(.forum-post) { grid-template-columns: minmax(0,1fr); }
    .submitted-reader :global(.post-content > header) { justify-content: flex-start; }
    .submitted-fields > div { grid-template-columns: minmax(0,1fr); gap: .15rem; }
  }
</style>
