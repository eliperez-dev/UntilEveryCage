<script lang="ts">
  import ModeratorBadge from './ModeratorBadge.svelte';
  import type { AuthorRole } from '../../api/CommunityRepository';
  import { nameInitials } from './nameInitials';
  import type { Snippet } from 'svelte';
  import { language, tr } from '../language';
  let { author, named = false, authorRole = 'community', publishedAt, label = '', id, reply = false, ariaLabel, children }: { author:string; named?:boolean; authorRole?:AuthorRole; publishedAt?:string; label?:string; id?:string; reply?:boolean; ariaLabel?:string; children:Snippet } = $props();
  const initial = $derived(nameInitials(named ? author : '', $language));
</script>
<article aria-label={ariaLabel} class="forum-post" class:is-reply={reply} {id}>
  <aside class="post-author"><span class="avatar" class:multi-initial={initial.length > 1} aria-hidden="true">{initial}</span><strong>{author}</strong>{#if authorRole==='moderator'}<ModeratorBadge />{:else}<span>{tr('Community contributor',$language)}</span>{/if}</aside>
  <div class="post-content"><header><strong class="mobile-author">{author}</strong>{#if authorRole==='moderator'}<span class="mobile-badge"><ModeratorBadge /></span>{/if}{#if publishedAt}<time datetime={publishedAt}>{new Intl.DateTimeFormat($language,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(publishedAt))}</time>{/if}{#if label}<span class="post-label">{label}</span>{/if}</header>{@render children()}</div>
</article>
<style>
  .avatar.multi-initial { font-size:.75rem; letter-spacing:-.02em; }
  .forum-post { display:grid; grid-template-columns:9rem minmax(0,1fr); border:1px solid var(--line-strong); background:var(--panel); margin-bottom:.75rem; min-width:0; }
  .avatar { width:2.6rem; height:2.6rem; display:flex; align-items:center; justify-content:center; border:1px solid var(--line-strong); background:var(--panel-hover); color:var(--ink-secondary); font-size:1rem; font-weight:600; }
  .post-author { padding:1.25rem 1rem; border-right:1px solid var(--line); display:flex; flex-direction:column; align-items:flex-start; gap:.65rem; overflow-wrap:anywhere; }.post-author strong { font-size:.8125rem; }.post-author>span:last-child { font-size:.6875rem; color:var(--ink-muted); }
  .post-content { min-width:0; padding:1.25rem 1.5rem; }header { display:flex; align-items:center; flex-wrap:wrap; gap:.75rem; color:var(--ink-muted); font-size:.6875rem; padding-bottom:.85rem; border-bottom:1px solid var(--line); }.mobile-author,.mobile-badge { display:none; }.post-label { margin-left:auto; color:var(--ink-secondary); }
  @media(max-width:48rem) { .forum-post { grid-template-columns:1fr; }.post-author { display:none; }.mobile-badge { display:inline-flex; }.mobile-author { display:inline; color:var(--ink); margin-right:auto; font-size:.8125rem; }.post-content { padding:1rem; } }
</style>
