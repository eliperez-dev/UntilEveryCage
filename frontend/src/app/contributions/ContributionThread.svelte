<script lang="ts">
  import { tick } from 'svelte';
  import { contributionFacilityHref, contributionHref, createReviewedContributionsRepository, type PublishedContribution } from '../../api/ReviewedContributionsRepository';
  import { language, tr } from '../language';
  import ContributionAvatar from './ContributionAvatar.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import PostLinks from './PostLinks.svelte';
  import PublishedContributionCard from './PublishedContribution.svelte';
  import ReplyComposer from './ReplyComposer.svelte';
  import ReportContribution from './ReportContribution.svelte';

  let { contribution, returnMapHref = '#/map' }: {
    contribution: PublishedContribution;
    returnMapHref?: string;
  } = $props();

  const repository = createReviewedContributionsRepository();
  const author = $derived(contribution.public_username || tr('Anonymous', $language));
  const country = $derived(contribution.country_code
    ? new Intl.DisplayNames([$language], { type: 'region' }).of(contribution.country_code) ?? contribution.country_code
    : '');
  const kind = $derived(tr(contribution.kind === 'facility' ? 'New facility' : contribution.kind === 'general' ? 'General post' : 'Evidence', $language));
  const postedDate = $derived(new Intl.DateTimeFormat($language, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(contribution.published_at)));
  const facilityHref = $derived(contributionFacilityHref(contribution));
  const showSources = $derived((contribution.kind === 'general' || contribution.kind === 'evidence') && contribution.source_urls.length > 0);
  const showFacility = $derived(contribution.kind !== 'reply' && !!(facilityHref || contribution.facility_name));
  let replies = $state.raw<PublishedContribution[]>([]);
  let next = $state<string | null>(null);
  let busy = $state(false);
  let error = $state(false);
  let retry = $state(0);
  let replyForId = $state<string | null>(null);
  let composerHost = $state<HTMLDivElement>();
  let copyResult = $state<{ id: string; label: 'Link copied' | 'Copy failed' }>();
  let activeController: AbortController | undefined;

  $effect(() => {
    const id = contribution.contribution_id;
    void retry;
    const controller = new AbortController();
    activeController = controller;
    replies = [];
    next = null;
    busy = true;
    error = false;
    void repository.replies(id, { signal: controller.signal })
      .then(page => {
        if (controller.signal.aborted) return;
        replies = page.contributions;
        next = page.next_cursor;
      })
      .catch(() => { if (!controller.signal.aborted) error = true; })
      .finally(() => { if (!controller.signal.aborted) busy = false; });
    return () => controller.abort();
  });

  async function more() {
    const signal = activeController?.signal;
    const after = next;
    if (!after || busy || !signal || signal.aborted) return;
    busy = true;
    error = false;
    try {
      const page = await repository.replies(contribution.contribution_id, { after, signal });
      if (signal.aborted) return;
      const known = new Set(replies.map(reply => reply.contribution_id));
      replies = [...replies, ...page.contributions.filter(reply => !known.has(reply.contribution_id))];
      next = page.next_cursor;
    } catch {
      if (!signal.aborted) error = true;
    } finally {
      if (!signal.aborted) busy = false;
    }
  }

  async function openReply() {
    replyForId = contribution.contribution_id;
    await tick();
    composerHost?.focus();
    composerHost?.scrollIntoView({ block: 'nearest' });
  }

  async function copyLink() {
    const id = contribution.contribution_id;
    let label: 'Link copied' | 'Copy failed';
    try {
      await navigator.clipboard.writeText(new URL(contributionHref(id), window.location.href).href);
      label = 'Link copied';
    } catch {
      label = 'Copy failed';
    }
    if (contribution.contribution_id === id) copyResult = { id, label };
  }
</script>

<div class="paper-surface thread-reader" class:has-materials={showSources || showFacility}>
  <article class="forum-post thread-post" id={'post-' + contribution.contribution_id} aria-label={tr('Original post', $language)}>
    <header class="thread-heading">
      <p class="thread-category"><strong>{kind}</strong>{#if country}<span>{country}</span>{/if}</p>
      <h1>{contribution.title}</h1>
      <div class="heading-details">
        <div class="post-author">
          <ContributionAvatar publicName={contribution.public_username} postId={contribution.contribution_id} />
          <strong><bdi>{author}</bdi></strong>
          {#if contribution.author_role === 'moderator'}<ModeratorBadge />{/if}
          <time datetime={contribution.published_at}>{postedDate}</time>
        </div>
        <div class="share">
          <span class:copied={copyResult?.id === contribution.contribution_id && copyResult.label === 'Link copied'} role="status">{copyResult?.id === contribution.contribution_id ? tr(copyResult.label, $language) : ''}</span>
          <button type="button" class="copy-link" onclick={copyLink}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 14 4-4m-5 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m3-1 1-1a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0" /></svg>
            {tr('Copy link', $language)}
          </button>
        </div>
      </div>
    </header>
    <div class="thread-body">
      <p class="post-body">{contribution.body}</p>
      <ReportContribution contributionId={contribution.contribution_id} />
    </div>
    {#if showSources || showFacility}
      <aside class="thread-materials" aria-labelledby={[showFacility ? 'thread-facility-title' : '', showSources ? 'thread-source-title' : ''].filter(Boolean).join(' ')}>
        {#if showFacility}
          <h2 id="thread-facility-title">{tr('Related facility', $language)}</h2>
          {#if facilityHref}
            <a href={facilityHref}>{contribution.facility_name || tr('Name not provided', $language)}</a>
          {:else}
            <p><strong>{contribution.facility_name}</strong>
              {#if contribution.locality || country}<span>{[contribution.locality, country].filter(Boolean).join(', ')}</span>{/if}
            </p>
          {/if}
        {/if}
        {#if showSources}
          <h2 id="thread-source-title">{tr('Source', $language)}</h2>
          <PostLinks links={contribution.source_urls} />
        {/if}
      </aside>
    {/if}
  </article>

  <section class="thread-replies" aria-labelledby="thread-replies-title">
    <header>
      <h2 id="thread-replies-title">{tr('Replies', $language)}</h2>
      <span>{tr('Oldest first', $language)}</span>
    </header>
    {#each replies as reply (reply.contribution_id)}
      <PublishedContributionCard contribution={reply} full topicIndex />
    {/each}
    {#if busy}<p class="thread-state" role="status">{tr('Loading replies…', $language)}</p>{/if}
    {#if error}
      <p class="thread-state" role="alert">
        {tr('Replies could not be loaded.', $language)}
        <button type="button" onclick={() => { if (next && replies.length) void more(); else retry += 1; }}>{tr('Retry', $language)}</button>
      </p>
    {:else if !busy && !replies.length}
      <p class="thread-state">{tr('No replies yet. Be the first to contribute.', $language)}</p>
    {/if}
    {#if next && !error}
      <button type="button" class="load-more" disabled={busy} onclick={() => void more()}>{tr('Load more replies', $language)}</button>
    {/if}

    {#if contribution.replies_closed}
      <p class="thread-closed" role="status">{tr('This thread is closed to new replies. Existing replies remain visible.', $language)}</p>
    {:else}
      <div class="thread-actions">
        <button type="button" aria-expanded={replyForId === contribution.contribution_id} aria-controls="thread-reply-composer" onclick={() => void openReply()}>{tr('Reply', $language)}</button>
      </div>
      <div id="thread-reply-composer" bind:this={composerHost} tabindex="-1" hidden={replyForId !== contribution.contribution_id}>
        {#if replyForId === contribution.contribution_id}
          {#key contribution.contribution_id}<ReplyComposer parentId={contribution.contribution_id} {returnMapHref} />{/key}
        {/if}
      </div>
    {/if}
  </section>
</div>

<style>
  .thread-reader {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding: clamp(1rem, 3.35vw, 2.4rem);
    border: 1px solid var(--line);
    border-radius: .4rem;
    overflow-wrap: anywhere;
  }

  .thread-post { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; gap: 1rem; }

  .thread-heading { padding-bottom: .85rem; border-bottom: 1px solid var(--line-strong); }

  .thread-category {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: .2rem .55rem;
    margin: 0;
    font-size: .79rem;
    color: var(--ink-muted);
  }

  .thread-category strong { font-weight: 630; color: var(--ink-secondary); }

  .thread-category span { border-inline-start: 1px solid var(--line-strong); padding-inline-start: .55rem; }

  h1 {
    max-width: 42ch;
    margin: .35rem 0 .52rem;
    font-size: clamp(1.68rem, 4vw, 2.5rem);
    font-weight: 690;
    line-height: 1.12;
    letter-spacing: -.037em;
  }

  .heading-details, .share, .post-author { display: flex; align-items: center; flex-wrap: wrap; }

  .heading-details { justify-content: space-between; gap: .28rem .6rem; }

  .post-author { gap: .25rem .55rem; font-size: .82rem; color: var(--ink-muted); --contribution-avatar-size: 2rem; }

  .post-author strong { color: var(--ink); font-weight: 620; }

  time { font-variant-numeric: tabular-nums; }

  .share { gap: .2rem .6rem; color: var(--ink-muted); font-size: .76rem; }

  .copy-link {
    display: inline-flex;
    gap: .4rem;
    align-items: center;
    border-color: transparent;
    background: transparent;
    color: var(--ink-secondary);
  }

  .copy-link svg {
    flex: none;
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.65;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .copy-link:hover { text-decoration: underline; }

  .thread-body { min-width: 0; }

  .post-body {
    max-width: 70ch;
    margin: 0;
    font-size: .96rem;
    line-height: 1.62;
    white-space: pre-wrap;
  }

  .thread-materials {
    min-width: 0;
    padding-top: .75rem;
    border-top: 1px solid var(--line);
    color: var(--ink-secondary);
  }

  .thread-materials h2, .thread-replies h2 { margin: 0; font-size: 1rem; font-weight: 670; color: var(--ink); }
  .thread-materials :is(a, p) + h2 { margin-top: .75rem; }

  .thread-materials a {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding-block: .4rem;
    color: var(--link);
    text-underline-offset: .2em;
  }

  .thread-materials p { margin: .45rem 0 0; }

  .thread-materials p span { display: block; color: var(--ink-muted); font-size: .83rem; }

  .thread-replies { margin-top: 1.2rem; border-top: 1px solid var(--line-strong); min-width: 0; }

  .thread-replies > header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: .45rem;
    padding: .68rem 0;
    border-bottom: 1px solid var(--line);
    color: var(--ink-muted);
    font-size: .8rem;
  }

  .thread-state, .thread-closed { padding: .7rem 0; margin: 0; color: var(--ink-muted); font-size: .84rem; }

  .thread-actions { display: flex; justify-content: flex-end; margin-top: .85rem; }

  button {
    min-height: 2.75rem;
    padding: .5rem .75rem;
    border: 1px solid var(--line-strong);
    border-radius: .35rem;
    color: var(--ink);
    background: var(--panel);
    font: inherit;
    font-size: .82rem;
    cursor: pointer;
  }
  button:disabled { cursor: default; opacity: .65; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .load-more { margin-top: .6rem; }
  .thread-actions button { background: var(--ink); color: var(--page); border-color: var(--ink); }

  @media (min-width: 701px) {
    .thread-reader.has-materials {
      grid-template-columns: minmax(0, 1fr) minmax(10.5rem, 14rem);
      column-gap: clamp(1rem, 3.3vw, 2.8rem);
    }
    .has-materials .thread-post {
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
    }
    .thread-heading { grid-column: 1 / -1; }
    .thread-materials { padding: 0 0 0 1.1rem; border-top: 0; border-inline-start: 1px solid var(--line); }
  }
</style>
