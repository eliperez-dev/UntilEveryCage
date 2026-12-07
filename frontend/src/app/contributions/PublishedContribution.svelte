<script lang="ts">
  import { contributionHref, contributionFacilityHref, type PublishedContribution } from '../../api/ReviewedContributionsRepository';
  import { language, tr } from '../language';
  import { safeMapHref } from '../routeState';
  import ContributionAvatar from './ContributionAvatar.svelte';
  import ForumPost from './ForumPost.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import PostLinks from './PostLinks.svelte';
  import ReportContribution from './ReportContribution.svelte';

  let { contribution, full = false, topicIndex = false, returnMapHref = '' }: {
    contribution: PublishedContribution;
    full?: boolean;
    topicIndex?: boolean;
    returnMapHref?: string;
  } = $props();

  const author = $derived(contribution.public_username || tr('Anonymous', $language));
  const facilityHref = $derived(contributionFacilityHref(contribution));
  const topicHref = $derived(contributionHref(contribution.parent_contribution_id || contribution.contribution_id));
  const indexHref = $derived.by(() => {
    const map = safeMapHref(returnMapHref);
    return map && map !== '#/map' ? topicHref + '?' + new URLSearchParams({ map }).toString() : topicHref;
  });
  const postedDate = $derived(new Intl.DateTimeFormat($language, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(contribution.published_at)));
  const kind = $derived(tr(contribution.kind === 'facility' ? 'New facility' : contribution.kind === 'general' ? 'General post' : 'Evidence', $language));
  const country = $derived(contribution.country_code
    ? new Intl.DisplayNames([$language], { type: 'region' }).of(contribution.country_code) ?? contribution.country_code
    : '');
  const replyCount = $derived(new Intl.NumberFormat($language).format(contribution.reply_count));
</script>

{#if full}
  <ForumPost
    {author}
    authorRole={contribution.author_role ?? 'community'}
    named={!!contribution.public_username}
    publishedAt={contribution.published_at}
    label={contribution.kind === 'reply' ? '' : tr('Original post', $language)}
    id={'post-' + contribution.contribution_id}
    postId={contribution.contribution_id}
    reply={contribution.kind === 'reply'}
    compact={topicIndex}
  >
    <p class="post-body" class:compact-body={topicIndex}>{contribution.body}</p>
    {#if contribution.kind === 'general'}<PostLinks links={contribution.source_urls} />{/if}
    {#if contribution.kind !== 'reply'}
      {#if facilityHref}
        <p class="related"><span>{tr('Related facility', $language)}</span> <a href={facilityHref}>{contribution.facility_name || tr('Name not provided', $language)}</a></p>
      {:else if contribution.facility_name}
        <p class="related">{contribution.facility_name}{#if contribution.locality || contribution.country_code} · {[contribution.locality, contribution.country_code].filter(Boolean).join(', ')}{/if}</p>
      {/if}
    {/if}
    <ReportContribution contributionId={contribution.contribution_id} reply={contribution.kind === 'reply'} />
  </ForumPost>
{:else if topicIndex}
  <article class="topic-row index-row">
    <h2 class="index-title"><a id={'topic-' + contribution.contribution_id} href={indexHref}>{contribution.title}</a></h2>
    <ContributionAvatar publicName={contribution.public_username} postId={contribution.contribution_id} compact />
    <p class="topic-byline index-byline">
      <bdi>{author}</bdi>
      {#if contribution.author_role === 'moderator'}<ModeratorBadge />{/if}
    </p>
    <p class="topic-excerpt index-excerpt">{contribution.body}</p>
    <p class="index-meta">
      <span>{kind}</span>{#if country}<span>{country}</span>{/if}
      <time datetime={contribution.published_at}>{postedDate}</time>
    </p>
    <span class="index-replies">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a7.8 7.8 0 0 1-8 8H4l1.7-3.8A7.8 7.8 0 0 1 4 11a8 8 0 0 1 16 0Z" /></svg>
      <span>{replyCount} <span class="index-reply-label">{tr('Replies', $language)}</span></span>
    </span>
    <svg class="index-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12m-5-5 5 5-5 5" /></svg>
  </article>
{:else}
  <article class="topic-row facility-row">
    <ContributionAvatar publicName={contribution.public_username} postId={contribution.contribution_id} />
    <div class="topic-main">
      <div class="topic-meta"><span class="topic-type">{kind}</span>{#if country}<span>{country}</span>{/if}</div>
      <h2><a href={topicHref}>{contribution.title}</a></h2>
      <p class="topic-excerpt">{contribution.body}</p>
      <p class="topic-byline">{tr('Posted by', $language)} <strong><bdi>{author}</bdi></strong> {#if contribution.author_role === 'moderator'}<ModeratorBadge />{/if}</p>
    </div>
    <a class="reply-count" href={topicHref}><strong>{replyCount}</strong><span>{tr('Replies', $language)}</span></a>
    <time class="topic-date" datetime={contribution.published_at}>{postedDate}</time>
  </article>
{/if}

<style>
  a { color: var(--ink); text-underline-offset: .2em; overflow-wrap: anywhere; }
  a:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .topic-row { display: grid; align-items: center; border-bottom: 1px solid var(--line); min-width: 0; }
  .topic-row:hover { background: var(--panel-hover); }
  .topic-excerpt {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    overflow: hidden;
    color: var(--ink-muted);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .index-row {
    position: relative;
    grid-template:
      "title title replies arrow" auto
      "avatar author replies arrow" auto
      "excerpt excerpt replies arrow" auto
      "meta meta replies arrow" auto
      / 1.65rem minmax(0, 1fr) auto 1.06rem;
    gap: .28rem .6rem;
    padding: .87rem 1rem;
    background: var(--page);
  }

  .index-row:focus-within { background: var(--panel-hover); }
  .index-row:last-child { border-bottom: 0; }
  .index-title { grid-area: title; min-width: 0; margin: 0; font-size: 1.05rem; font-weight: 680; line-height: 1.28; }
  .index-title a { text-decoration: none; }
  .index-title a:hover { text-decoration: underline; }
  .index-title a::after { content: ''; position: absolute; inset: 0; }
  .index-title a:focus-visible { outline: none; }
  .index-row:has(.index-title a:focus-visible) { outline: 2px solid var(--focus); outline-offset: -2px; }

  .index-byline {
    grid-area: author;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .18rem .45rem;
    margin: 0;
    color: var(--ink-secondary);
    font-size: .79rem;
    font-weight: 550;
    overflow-wrap: anywhere;
  }
  .index-excerpt { grid-area: excerpt; margin: 0; font-size: .85rem; }
  .index-meta {
    grid-area: meta;
    display: flex;
    gap: .2rem .5rem;
    flex-wrap: wrap;
    margin: 0;
    color: var(--ink-muted);
    font-size: .74rem;
    overflow-wrap: anywhere;
  }
  .index-meta > :first-child { font-weight: 620; color: var(--ink-secondary); }
  .index-meta > * + * { border-inline-start: 1px solid var(--line-strong); padding-inline-start: .5rem; }
  .index-replies {
    grid-area: replies;
    display: inline-flex;
    align-items: center;
    gap: .35rem;
    justify-self: end;
    margin-inline-start: .6rem;
    color: var(--ink-muted);
    font-size: .79rem;
    white-space: nowrap;
  }
  .index-replies svg, .index-arrow {
    flex: none;
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.65;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .index-arrow { grid-area: arrow; justify-self: end; color: var(--ink-muted); }
  .index-meta time, .index-replies { font-variant-numeric: tabular-nums; }

  .facility-row { grid-template-columns: 2.6rem minmax(0,1fr) 4rem 7rem; gap: 1rem; padding: 1.2rem 1.25rem; }
  .topic-main { min-width: 0; }
  .topic-meta { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; color: var(--ink-muted); font-size: .6875rem; }
  .topic-type { color: var(--ink-secondary); }
  .topic-meta > span + span::before { content: '·'; margin-inline-end: .6rem; color: var(--ink-muted); }
  .facility-row h2 { margin: .25rem 0; font-size: .9375rem; line-height: 1.4; font-weight: 600; }
  .facility-row h2 a { text-decoration: none; }
  .facility-row h2 a:hover { text-decoration: underline; }
  .facility-row .topic-excerpt { margin: .2rem 0 .4rem; font-size: .75rem; }
  .facility-row .topic-byline { margin: 0; font-size: .6875rem; color: var(--ink-muted); }
  .facility-row .topic-byline strong { font-weight: 500; color: var(--ink-secondary); }
  .reply-count { display: grid; justify-items: center; gap: .15rem; text-decoration: none; font-size: .6875rem; color: var(--ink-muted); }
  .reply-count strong { font-size: 1rem; font-weight: 500; color: var(--ink); }
  .topic-date { text-align: end; font-size: .6875rem; color: var(--ink-muted); }
  .post-body { margin: 1.1rem 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: .875rem; line-height: 1.85; }
  .post-body.compact-body { margin: 0; font-size: .91rem; line-height: 1.55; }
  .related { margin: 1rem 0 0; font-size: .75rem; color: var(--ink-secondary); }
  .related > span { color: var(--ink-muted); margin-inline-end: .4rem; }

  @media (max-width: 48rem) {
    .facility-row {
      grid-template-columns: 2rem minmax(0,1fr) 2.75rem;
      padding: 1rem .85rem;
      gap: .75rem;
      --contribution-avatar-size: 2rem;
    }
    .topic-date { grid-column: 2; text-align: start; margin-top: -.5rem; }
    .reply-count { grid-column: 3; grid-row: 1; }
    .post-body { line-height: 1.75; }
    .topic-excerpt { -webkit-line-clamp: 2; line-clamp: 2; }
  }

  @media (max-width: 38rem) {
    .index-row {
      grid-template:
        "title title title" auto
        "avatar author author" auto
        "excerpt excerpt excerpt" auto
        "meta meta replies" auto
        / 1.65rem minmax(0, 1fr) auto;
      padding: .8rem .78rem;
      gap: .3rem .45rem;
    }
    .index-replies { margin-inline-start: 0; font-size: .76rem; }
    .index-reply-label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .index-arrow { display: none; }
  }
</style>
