<script lang="ts">
  import { nameInitials } from './nameInitials';
  import { contributionHref, contributionFacilityHref, type PublishedContribution } from '../../api/ReviewedContributionsRepository';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import ForumPost from './ForumPost.svelte';
  import PostLinks from './PostLinks.svelte';
  import ReportContribution from './ReportContribution.svelte';
  import { language, tr } from '../language';
  let { contribution, full = false }: { contribution: PublishedContribution; full?: boolean } = $props();
  const author = $derived(contribution.public_username || tr('Anonymous', $language));
  const initial = $derived(nameInitials(contribution.public_username, $language));
  const facilityHref = $derived(contributionFacilityHref(contribution));
  const topicHref = $derived(contributionHref(contribution.parent_contribution_id || contribution.contribution_id));
  const date = (value: string) => new Intl.DateTimeFormat($language, { dateStyle:'medium', timeZone:'UTC' }).format(new Date(value));
</script>
{#if full}
  <ForumPost {author} authorRole={contribution.author_role??'community'} named={!!contribution.public_username} publishedAt={contribution.published_at} label={contribution.kind === 'reply' ? '' : tr('Original post',$language)} id={`post-${contribution.contribution_id}`} reply={contribution.kind === 'reply'}>
      <p class="post-body">{contribution.body}</p>
      {#if contribution.kind==='general'}<PostLinks links={contribution.source_urls} />{/if}
      {#if contribution.kind !== 'reply'}
        {#if facilityHref}<p class="related"><span>{tr('Related facility',$language)}</span> <a href={facilityHref}>{contribution.facility_name || tr('Name not provided',$language)}</a></p>{:else if contribution.facility_name}<p class="related">{contribution.facility_name}{#if contribution.locality || contribution.country_code} · {[contribution.locality,contribution.country_code].filter(Boolean).join(', ')}{/if}</p>{/if}
      {/if}
      <ReportContribution contributionId={contribution.contribution_id} reply={contribution.kind==='reply'} />
  </ForumPost>
{:else}
  <article class="topic-row">
    <span class="avatar" class:multi-initial={initial.length > 1} aria-hidden="true">{initial}</span>
    <div class="topic-main"><div class="topic-meta"><span class="topic-type">{tr(contribution.kind === 'facility' ? 'New facility' : contribution.kind === 'general' ? 'General post' : 'Evidence',$language)}</span>{#if contribution.country_code}<span>{new Intl.DisplayNames([$language],{type:'region'}).of(contribution.country_code) ?? contribution.country_code}</span>{/if}</div>
      <h2><a href={topicHref}>{contribution.title}</a></h2>
      <p class="topic-excerpt">{contribution.body}</p>
      <p class="topic-byline">{tr('Posted by',$language)} <strong>{author}</strong> {#if contribution.author_role==='moderator'}<ModeratorBadge />{/if}</p>
    </div>
    <a class="reply-count" href={topicHref}><strong>{contribution.reply_count}</strong><span>{tr('Replies',$language)}</span></a>
    <time class="topic-date" datetime={contribution.published_at}>{date(contribution.published_at)}</time>
  </article>
{/if}
<style>
  .avatar.multi-initial { font-size:.75rem; letter-spacing:-.02em; }
  a { color:var(--ink); text-underline-offset:.2em; overflow-wrap:anywhere; }
  .avatar { width:2.6rem; height:2.6rem; display:flex; align-items:center; justify-content:center; border:1px solid var(--line-strong); background:var(--panel-hover); color:var(--ink-secondary); font-size:1rem; font-weight:600; flex:none; }
  .topic-row { display:grid; grid-template-columns:2.6rem minmax(0,1fr) 4rem 7rem; gap:1rem; align-items:center; padding:1.2rem 1.25rem; border-bottom:1px solid var(--line); min-width:0; }
  .topic-row:hover { background:var(--panel-hover); }
  .topic-main { min-width:0; }.topic-meta { display:flex; flex-wrap:wrap; gap:.6rem; align-items:center; color:var(--ink-muted); font-size:.6875rem; }
  .topic-type { color:var(--ink-secondary); }.topic-meta>span+span::before { content:'·'; margin-right:.6rem; color:var(--ink-muted); }
  h2 { margin:.25rem 0; font-size:.9375rem; line-height:1.4; font-weight:600; }h2 a { text-decoration:none; }h2 a:hover { text-decoration:underline; }
  .topic-excerpt { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:1; line-clamp:1; overflow:hidden; margin:.2rem 0 .4rem; color:var(--ink-muted); font-size:.75rem; line-height:1.5; overflow-wrap:anywhere; }
  .topic-byline { margin:0; font-size:.6875rem; color:var(--ink-muted); }.topic-byline strong { font-weight:500; color:var(--ink-secondary); }
  .reply-count { display:grid; justify-items:center; gap:.15rem; text-decoration:none; font-size:.6875rem; color:var(--ink-muted); }.reply-count strong { font-size:1rem; font-weight:500; color:var(--ink); }
  .topic-date { text-align:right; font-size:.6875rem; color:var(--ink-muted); }
  .post-body { margin:1.1rem 0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:.875rem; line-height:1.85; }.related { margin:1rem 0 0; font-size:.75rem; color:var(--ink-secondary); }.related>span { color:var(--ink-muted); margin-right:.4rem; }
  a:focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
  @media(max-width:48rem) { .topic-row { grid-template-columns:2rem minmax(0,1fr) 2.75rem; padding:1rem .85rem; gap:.75rem; }.topic-row>.avatar { width:2rem; height:2rem; align-self:start; margin-top:.2rem; font-size:.85rem; }.topic-date { grid-column:2; text-align:left; margin-top:-.5rem; }.reply-count { grid-column:3; grid-row:1; }.post-body { font-size:.875rem; line-height:1.75; }.topic-excerpt { -webkit-line-clamp:2; line-clamp:2; } }
</style>
