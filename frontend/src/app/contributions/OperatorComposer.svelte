<script lang="ts">
  import { onMount } from 'svelte';
  import { CommunityError, communityCapabilities, createCommunityRepository, type ContributionDraft, type ModeratorDraft } from '../../api/CommunityRepository';
  import { createReviewedContributionsRepository, type PublishedContribution } from '../../api/ReviewedContributionsRepository';
  import { emptyIntakeDraft, type IntakeDraft } from './contributionForm';
  import ContributionForm from './ContributionForm.svelte';
  import ReplyComposer from './ReplyComposer.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import { language, tr } from '../language';
  let { token, publicName, oncreated, onbusychange }: { token:string;publicName:string;oncreated(result:ModeratorDraft):Promise<void>;onbusychange?(busy:boolean):void }=$props();
  type PostType='general'|'facility'|'evidence';
  let kind=$state<PostType|'reply'>('general');
  let drafts=$state<Record<PostType,IntakeDraft>>({general:emptyIntakeDraft(),facility:emptyIntakeDraft(),evidence:emptyIntakeDraft()});
  let busy=$state(false),emailUpdates=$state(false),threadInput=$state(''),thread=$state<PublishedContribution|null>(null),threadError=$state(''),finding=$state(false);
  let lookup=0,lookupController:AbortController|undefined;
  let attempt:{body:string;id:string}|null=null;
  const repository=createCommunityRepository(),publications=createReviewedContributionsRepository();
  const choices=[{kind:'general',label:'General post'},{kind:'facility',label:'New facility'},{kind:'evidence',label:'Evidence'},{kind:'reply',label:'Reply to a thread'}] as const;
  onMount(()=>{void communityCapabilities().then(value=>{emailUpdates=value.emailUpdatesEnabled===true;});return()=>{++lookup;lookupController?.abort();};});
  function working(value:boolean){busy=value;onbusychange?.(value);}
  async function submit(payload:ContributionDraft){
    const submission={...payload,public_username:publicName};
    const body=JSON.stringify(submission);
    if(!attempt||attempt.body!==body)attempt={body,id:crypto.randomUUID()};
    const result=await repository.createModeratorDraft(token,attempt.id,submission);
    if(kind!=='reply')drafts[kind]=emptyIntakeDraft();
    else{thread=null;threadInput='';}
    attempt=null;
    await oncreated(result);
  }
  function threadId(value:string):string|null{
    const text=value.trim(),uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if(uuid.test(text))return text;
    try{const url=new URL(text,window.location.origin);const match=url.hash.match(/^#\/community\/contributions\/([0-9a-f-]{36})(?:\?|$)/i);return match&&uuid.test(match[1]!)?match[1]!:null;}catch{return null;}
  }
  async function find(event:SubmitEvent){
    event.preventDefault();if(busy||finding)return;
    threadError='';thread=null;const id=threadId(threadInput);
    if(!id){threadError='Paste a Community thread link or its identifier.';return;}
    lookupController?.abort();const controller=new AbortController();lookupController=controller;const generation=++lookup;
    finding=true;
    try{const result=await publications.detail(id,controller.signal);if(controller.signal.aborted||generation!==lookup)return;
      if(result.kind==='reply'||result.parent_contribution_id)throw new CommunityError('invalid','Choose an original thread, not a reply.');
      if(result.replies_closed)throw new CommunityError('closed','This thread is closed. Reopen it in review before adding a reply.');
      thread=result;
    }catch(cause){if(!controller.signal.aborted&&generation===lookup)threadError=cause instanceof CommunityError?cause.message:'This thread could not be loaded. Try again.';}
    finally{if(generation===lookup)finding=false;}
  }
</script>
<section class="operator-composer" aria-labelledby="moderator-compose-title">
  <header><div><h2 id="moderator-compose-title">{tr('Write a moderator contribution',$language)}</h2><p>{tr('Create a draft, then review and approve the exact version before publishing.',$language)}</p></div><p class="posting-identity" aria-label={tr('Moderator posting identity',$language)}>{tr('Posting as',$language)} <strong>{publicName}</strong> <ModeratorBadge /></p></header>
  <nav class="compose-types" aria-label={tr('Moderator contribution type',$language)}>{#each choices as choice}<button type="button" disabled={busy} aria-pressed={kind===choice.kind} onclick={()=>kind=choice.kind}>{tr(choice.label,$language)}</button>{/each}</nav>
  {#if kind==='reply'}
    <form class="thread-picker" onsubmit={find}><label>{tr('Community thread link or ID',$language)}<input bind:value={threadInput} maxlength="2048" disabled={busy||finding} autocomplete="off" /></label><button type="submit" disabled={busy||finding}>{tr(finding?'Loading thread…':'Load thread',$language)}</button></form>
    {#if threadError}<p role="alert" class="error">{tr(threadError,$language)}</p>{/if}
    {#if thread}<div class="thread-context"><span>{tr('Replying to',$language)}</span><h3>{thread.title}</h3><p>{tr('Started by',$language)} {thread.public_username||tr('Anonymous',$language)}</p><a href={`#/community/contributions/${thread.contribution_id}`} target="_blank" rel="noreferrer">{tr('Open thread',$language)} ↗</a></div>{#key thread.contribution_id}<ReplyComposer parentId={thread.contribution_id} moderatorName={publicName} submitOverride={submit} onbusychange={working} />{/key}{/if}
  {:else}<ContributionForm {kind} bind:draft={drafts[kind]} moderatorName={publicName} submitLabel="Review moderator post" emailUpdatesEnabled={emailUpdates} submitOverride={submit} onbusychange={working} />{/if}
</section>
<style>
  .operator-composer { max-width:52rem; margin:1rem auto 1.5rem; padding:1.25rem; border:1px solid var(--line-strong); background:var(--panel); min-width:0; }
  header { display:grid; gap:.75rem; margin-bottom:1rem; padding-bottom:1rem; border-bottom:1px solid var(--line); }h2 { margin:0 0 .35rem; font-size:1.15rem;line-height:1.4; }header p { margin:0; color:var(--ink-muted); font-size:.75rem; }
  .posting-identity { display:flex; flex-wrap:wrap; align-items:center; gap:.35rem; }.posting-identity strong { color:var(--ink);overflow-wrap:anywhere; }
  .compose-types { display:flex;flex-wrap:wrap;gap:.35rem;margin-bottom:1.25rem; }button,input { min-height:2.75rem;border:1px solid var(--line-strong);color:var(--ink);background:var(--panel);border-radius:0;padding:.5rem .7rem;font:inherit;font-size:.75rem; }button{cursor:pointer;}button[aria-pressed=true]{background:var(--ink);color:var(--page);border-color:var(--ink);}button:disabled{opacity:.5;cursor:default;}
  .thread-picker{display:flex;align-items:end;gap:.6rem;}.thread-picker label{display:grid;gap:.35rem;font-size:.75rem;flex:1;}input{width:100%;min-width:0;}.thread-context{margin-top:1rem;padding:.85rem 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);}.thread-context span,.thread-context p,.thread-context a{font-size:.75rem;color:var(--ink-muted);}.thread-context h3{font-size:1rem;overflow-wrap:anywhere;margin:.4rem 0;}.thread-context p{margin:.35rem 0;}.thread-context a{display:inline-flex;align-items:center;min-height:2.75rem;color:var(--ink);}.error{color:var(--form-error);font-size:.75rem;}
  :is(button,input,a):focus-visible{outline:2px solid var(--focus);outline-offset:3px;}
  @media(max-width:48rem){.operator-composer{padding:1rem;margin-top:.75rem;}.compose-types{display:grid;grid-template-columns:1fr 1fr;}.thread-picker{align-items:stretch;flex-direction:column;}input{font-size:1rem;}}
</style>
