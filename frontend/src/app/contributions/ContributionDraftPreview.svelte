<script lang="ts">
  import type { AuthorRole } from '../../api/CommunityRepository';
  import ForumPost from './ForumPost.svelte';
  import PostLinks from './PostLinks.svelte';
  import { language,tr } from '../language';
  let { username='', title='', body='',links=[],country='',authorRole='community',paper=false }: { username?:string; title?:string; body?:string;links?:readonly string[];country?:string;authorRole?:AuthorRole;paper?:boolean }=$props();
  const author=$derived(username.trim()||tr('Anonymous',$language));
</script>
<section class="draft-preview" class:paper-surface={paper} class:paper-preview={paper} aria-label={tr('Draft preview',$language)}>
  <div class="preview-heading"><h3>{tr('Draft preview',$language)}</h3><span>{tr('Not published',$language)}</span></div>
  <h4 class:placeholder={!title.trim()}>{title.trim()||tr('Your thread title',$language)}</h4>
  {#if /^[A-Z]{2}$/.test(country)}<p>{new Intl.DisplayNames([$language],{type:'region'}).of(country)??country}</p>{/if}
  <ForumPost {author} {authorRole} named={!!username.trim()} compact={paper} label={paper ? '' : tr('Draft',$language)}><p class="post-body" class:placeholder={!body.trim()}>{body.trim()||tr('Your post text will appear here as you write.',$language)}</p><PostLinks {links} /></ForumPost>
</section>
<style>
  .draft-preview { min-width:0; margin:.3rem 0 .5rem; padding-top:1rem; border-top:1px solid var(--line); }.preview-heading { display:flex; justify-content:space-between; gap:.5rem; flex-wrap:wrap; align-items:baseline; }h3 { margin:0; font-size:.75rem; font-weight:600; }.preview-heading>span { color:var(--ink-muted); font-size:.6875rem; }h4 { margin:.75rem 0; font-size:1.125rem; line-height:1.4; font-weight:600; overflow-wrap:anywhere; }.post-body { margin:1.1rem 0 .25rem; white-space:pre-wrap; overflow-wrap:anywhere; font-size:.875rem; line-height:1.75; }.placeholder { color:var(--ink-muted); font-weight:400; }
  .paper-preview {
    margin: 0;
    padding: .72rem .8rem;
    border: 0;
    border-radius: .38rem;
    background: var(--page);
  }
  .paper-preview .preview-heading {
    padding-bottom: .42rem;
    border-bottom: 1px solid var(--line);
  }
  .paper-preview h4 { margin: .52rem 0 .18rem; font-size: 1.05rem; line-height: 1.28; font-weight: 670; }
  .paper-preview > p { margin: 0; color: var(--ink-muted); font-size: .79rem; }
  .paper-preview :global(.forum-post.compact) { padding: .32rem 0 0; border-bottom: 0; }
  .paper-preview .post-body { margin: .18rem 0 0; font-size: .86rem; line-height: 1.55; }
  .paper-preview h4.placeholder { font-weight: 500; }
</style>
