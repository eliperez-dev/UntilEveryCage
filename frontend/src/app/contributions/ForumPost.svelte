<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { AuthorRole } from '../../api/CommunityRepository';
  import { language, tr } from '../language';
  import ContributionAvatar from './ContributionAvatar.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';

  let {
    author, named = false, authorRole = 'community', publishedAt, label = '', id,
    reply = false, ariaLabel, children, postId, compact = false,
  }: {
    author: string;
    named?: boolean;
    authorRole?: AuthorRole;
    publishedAt?: string;
    label?: string;
    id?: string;
    reply?: boolean;
    ariaLabel?: string;
    children: Snippet;
    postId?: string;
    compact?: boolean;
  } = $props();

  const publishedDate = $derived(publishedAt
    ? new Intl.DateTimeFormat($language, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(publishedAt))
    : '');
</script>

<article aria-label={ariaLabel} class="forum-post" class:is-reply={reply} class:compact {id}>
  {#if compact}
    <header class="compact-header">
      <ContributionAvatar publicName={named ? author : null} {postId} compact />
      <strong><bdi>{author}</bdi></strong>
      {#if authorRole === 'moderator'}<ModeratorBadge />{/if}
      {#if publishedAt}<time datetime={publishedAt}>{publishedDate}</time>{/if}
      {#if label}<span class="post-label">{label}</span>{/if}
    </header>
    <div class="post-content">{@render children()}</div>
  {:else}
    <aside class="post-author">
      <ContributionAvatar publicName={named ? author : null} {postId} />
      <strong><bdi>{author}</bdi></strong>
      {#if authorRole === 'moderator'}
        <ModeratorBadge />
      {:else}
        <span class="contributor-label">{tr('Community contributor', $language)}</span>
      {/if}
    </aside>
    <div class="post-content">
      {#if publishedAt || label}
        <header>
          {#if publishedAt}<time datetime={publishedAt}>{publishedDate}</time>{/if}
          {#if label}<span class="post-label">{label}</span>{/if}
        </header>
      {/if}
      {@render children()}
    </div>
  {/if}
</article>

<style>
  .forum-post {
    display: grid;
    grid-template-columns: 9rem minmax(0, 1fr);
    border: 1px solid var(--line-strong);
    background: var(--panel);
    margin-bottom: .75rem;
    min-width: 0;
  }

  .post-author {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: .65rem;
    padding: 1.25rem 1rem;
    border-right: 1px solid var(--line);
    overflow-wrap: anywhere;
  }

  .post-author strong { font-size: .8125rem; }

  .contributor-label { font-size: .6875rem; color: var(--ink-muted); }

  .post-content { min-width: 0; padding: 1.25rem 1.5rem; }

  header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: .75rem;
    padding-bottom: .85rem;
    border-bottom: 1px solid var(--line);
    color: var(--ink-muted);
    font-size: .6875rem;
  }

  .post-label { margin-inline-start: auto; color: var(--ink-secondary); }

  .forum-post.compact {
    display: block;
    margin: 0;
    padding: .7rem 0;
    border: 0;
    border-bottom: 1px solid var(--line);
    background: transparent;
  }

  .compact-header {
    gap: .24rem .5rem;
    padding: 0;
    border: 0;
    font-size: .77rem;
  }

  .compact-header strong {
    color: var(--ink);
    font-weight: 620;
    overflow-wrap: anywhere;
  }

  .compact .post-content { padding: .28rem 0 0; }

  @media (max-width: 48rem) {
    .forum-post { grid-template-columns: 1fr; }
    .post-author {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      padding: .82rem 1rem 0;
      border-right: 0;
      --contribution-avatar-size: 2rem;
    }
    .contributor-label { display: none; }
    .post-content { padding: 1rem; }
  }
</style>
