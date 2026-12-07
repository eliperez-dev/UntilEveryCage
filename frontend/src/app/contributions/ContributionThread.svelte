<script lang="ts">
  import { tick } from 'svelte';
  import { createReviewedContributionsRepository, type PublishedContribution } from '../../api/ReviewedContributionsRepository';
  import PublishedContributionCard from './PublishedContribution.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import ReplyComposer from './ReplyComposer.svelte';
  import { language,tr } from '../language';
  let { contribution,returnMapHref='#/map' }:{contribution:PublishedContribution;returnMapHref?:string}=$props();
  const repository=createReviewedContributionsRepository();
  let replies=$state<PublishedContribution[]>([]),next=$state<string|null>(null),busy=$state(false),error=$state(''),retry=$state(0),generation=0;
  let replyForId=$state<string|null>(null),composerHost=$state<HTMLDivElement>();
  async function openReply(){replyForId=contribution.contribution_id;await tick();composerHost?.focus();composerHost?.scrollIntoView({block:'nearest'});}
  $effect(()=>{
    const id=contribution.contribution_id;void retry;const request=++generation,controller=new AbortController();
    replies=[];next=null;busy=true;error='';
    void repository.replies(id,{signal:controller.signal}).then(page=>{if(request===generation&&!controller.signal.aborted){replies=page.contributions;next=page.next_cursor;}}).catch(()=>{if(request===generation&&!controller.signal.aborted)error='Replies could not be loaded.';}).finally(()=>{if(request===generation&&!controller.signal.aborted)busy=false;});
    return()=>{controller.abort();++generation;};
  });
  async function more(){if(!next||busy)return;const request=generation;busy=true;error='';try{const page=await repository.replies(contribution.contribution_id,{after:next});if(request===generation){const known=new Set(replies.map(reply=>reply.contribution_id));replies=[...replies,...page.contributions.filter(reply=>!known.has(reply.contribution_id))];next=page.next_cursor;}}catch{if(request===generation)error='Replies could not be loaded.';}finally{if(request===generation)busy=false;}}
</script>
<header class="thread-heading"><div class="thread-category">{tr(contribution.kind==='facility'?'New facility':contribution.kind==='general'?'General post':'Evidence',$language)}{#if contribution.country_code} · {new Intl.DisplayNames([$language],{type:'region'}).of(contribution.country_code) ?? contribution.country_code}{/if}</div><h1>{contribution.title}</h1><p>{tr('Started by',$language)} <strong>{contribution.public_username || tr('Anonymous',$language)}</strong> {#if contribution.author_role==='moderator'}<ModeratorBadge />{/if} <span>· {contribution.reply_count} {tr('Replies',$language)}</span></p></header>
<PublishedContributionCard {contribution} full />
<section class="thread-replies" aria-labelledby="thread-replies-title"><header><h2 id="thread-replies-title">{tr('Replies',$language)}</h2><span>{tr('Oldest first',$language)}</span></header>
  {#each replies as reply (reply.contribution_id)}<PublishedContributionCard contribution={reply} full />{/each}
  {#if busy}<p class="thread-state" role="status">{tr('Loading replies…',$language)}</p>{/if}
  {#if error}<p class="thread-state" role="alert">{tr(error,$language)} <button type="button" onclick={()=>{if(next&&replies.length)void more();else retry+=1;}}>{tr('Retry',$language)}</button></p>{:else if !busy&&!replies.length}<p class="thread-state">{tr('No replies yet. Be the first to contribute.',$language)}</p>{/if}
  {#if next&&!error}<button type="button" class="load-more" disabled={busy} onclick={()=>void more()}>{tr('Load more replies',$language)}</button>{/if}
</section>
{#if contribution.replies_closed}<p class="thread-closed" role="status">{tr('This thread is closed to new replies. Existing replies remain visible.',$language)}</p>{:else}<div class="thread-actions"><button type="button" aria-expanded={replyForId===contribution.contribution_id} aria-controls="thread-reply-composer" onclick={()=>void openReply()}>{tr('Reply',$language)}</button></div>
{#if replyForId===contribution.contribution_id}<div id="thread-reply-composer" bind:this={composerHost} tabindex="-1">{#key contribution.contribution_id}<ReplyComposer parentId={contribution.contribution_id} {returnMapHref} />{/key}</div>{/if}
{/if}
<style>
  .thread-closed { margin:1rem 0; padding:.8rem 0; border-top:1px solid var(--line); color:var(--ink-muted); font-size:.8125rem; }
  .thread-actions { display:flex; justify-content:flex-end; margin-top:1rem; }.thread-actions button { background:var(--ink); color:var(--page); border-color:var(--ink); }
  .thread-heading { margin:1rem 0 1.5rem; }.thread-category { font-size:.6875rem; color:var(--ink-muted); }h1 { font-size:clamp(1.35rem,3vw,1.85rem); line-height:1.35; margin:.5rem 0; font-weight:600; overflow-wrap:anywhere; }.thread-heading p { margin:.5rem 0; color:var(--ink-muted); font-size:.75rem; }.thread-heading strong { color:var(--ink-secondary); font-weight:500; }.thread-heading p>span { margin-left:.4rem; }
  .thread-replies { margin-top:1.75rem; }.thread-replies>header { display:flex; align-items:center; justify-content:space-between; margin-bottom:.85rem; }h2 { font-size:1rem; margin:0; }.thread-replies>header>span { font-size:.6875rem; color:var(--ink-muted); }.thread-state { padding:1rem 0; color:var(--ink-muted); font-size:.8125rem; }button { min-height:2.75rem; border:1px solid var(--line-strong); color:var(--ink); background:var(--panel); padding:.5rem .75rem; font:inherit; font-size:.75rem; cursor:pointer; }.load-more { margin:.5rem 0; }button:focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
</style>
