<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { AuthorRole } from '../../api/CommunityRepository';
  import ContributionAvatar from './ContributionAvatar.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import { language, tr } from '../language';

  let { username = '', authorRole = 'community', title, body }: {
    username?: string;
    authorRole?: AuthorRole;
    title?: Snippet;
    body: Snippet;
  } = $props();

  const author = $derived(username.trim());
</script>

<div class="post-composer-surface paper-surface">
  {#if title}<div class="post-title">{@render title()}</div>{/if}
  <div class="byline">
    <ContributionAvatar publicName={author || null} compact />
    <strong><bdi>{author || tr('Anonymous', $language)}</bdi></strong>
    {#if authorRole === 'moderator'}<ModeratorBadge />{/if}
  </div>
  <div class="post-entry">{@render body()}</div>
</div>

<style>
  .post-composer-surface {
    display: grid;
    gap: .55rem;
    min-width: 0;
    padding: clamp(.7rem, 2.4vw, 1.15rem);
    border: 1px solid var(--line);
    border-radius: .38rem;
  }
  .post-title { min-width: 0; }
  .byline {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: .18rem .48rem;
    min-width: 0;
    color: var(--ink-secondary);
    font-size: .83rem;
    overflow-wrap: anywhere;
  }
  .byline strong { font-weight: 620; }
  .post-entry { min-width: 0; padding-top: .5rem; border-top: 1px solid var(--line); }
</style>
