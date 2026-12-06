<script lang="ts">
  import type { AuthorRole } from '../../api/CommunityRepository';
  import ForumPost from './ForumPost.svelte';
  import PostLinks from './PostLinks.svelte';
  import { language,tr } from '../language';
  let { username='', title='', body='',links=[],country='',authorRole='community' }: { username?:string; title?:string; body?:string;links?:readonly string[];country?:string;authorRole?:AuthorRole }=$props();
  const author=$derived(username.trim()||tr('Anonymous',$language));
</script>
<section class="draft-preview" aria-label={tr('Draft preview',$language)}>
  <div class="preview-heading"><h3>{tr('Draft preview',$language)}</h3><span>{tr('Not published',$language)}</span></div>
  <h4 class:placeholder={!title.trim()}>{title.trim()||tr('Your thread title',$language)}</h4>
  {#if /^[A-Z]{2}$/.test(country)}<p>{new Intl.DisplayNames([$language],{type:'region'}).of(country)??country}</p>{/if}
  <ForumPost {author} {authorRole} named={!!username.trim()} label={tr('Draft',$language)}><p class="post-body" class:placeholder={!body.trim()}>{body.trim()||tr('Your post text will appear here as you write.',$language)}</p><PostLinks {links} /></ForumPost>
</section>
<style>
  .draft-preview { min-width:0; margin:.3rem 0 .5rem; padding-top:1rem; border-top:1px solid var(--line); }.preview-heading { display:flex; justify-content:space-between; gap:.5rem; flex-wrap:wrap; align-items:baseline; }h3 { margin:0; font-size:.75rem; font-weight:600; }.preview-heading>span { color:var(--ink-muted); font-size:.6875rem; }h4 { margin:.75rem 0; font-size:1.125rem; line-height:1.4; font-weight:600; overflow-wrap:anywhere; }.post-body { margin:1.1rem 0 .25rem; white-space:pre-wrap; overflow-wrap:anywhere; font-size:.875rem; line-height:1.75; }.placeholder { color:var(--ink-muted); font-weight:400; }
</style>
