<script lang="ts">
  import { onMount } from 'svelte';
  import { communityCapabilities, createCommunityRepository, CommunityError, type Receipt, type ContributionDraft } from '../../api/CommunityRepository';
  import ForumPost from './ForumPost.svelte';
  import { trackingHref } from './contributionForm';
  import { language, tr } from '../language';
  let { parentId, returnMapHref = '#/map', moderatorName, submitOverride, onbusychange }: { parentId:string; returnMapHref?:string;moderatorName?:string;submitOverride?(payload:ContributionDraft):Promise<void>;onbusychange?(busy:boolean):void } = $props();
  let username=$state(''), message=$state(''), email=$state(''), permission=$state(false), closed=$state(false), busy=$state(false), error=$state('');
  let enabled=$state<boolean|null>(null), emailUpdates=$state(false), receipt=$state<Receipt|null>(null), copied=$state(false), copyFailed=$state(false);
  let errors=$state<Record<string,string>>({});
  const repository=createCommunityRepository();
  $effect(()=>{if(moderatorName)username=moderatorName;});
  async function capabilities() { const value=await communityCapabilities(fetch,true); enabled=value.enabled && value.repliesEnabled === true; emailUpdates=value.emailUpdatesEnabled===true; }
  onMount(()=>{void capabilities();});
  async function send(event:SubmitEvent) {
    event.preventDefault();if(busy)return;errors={};error='';
    if(!message.trim())errors.message='This is a required field.';
    if(!permission)errors.permission='Confirm you have permission to share this information.';
    if([...username].length>40)errors.username='Use up to 40 characters for your public username.';
    if(email.trim()&&!/^[^\s@]+@[^\s@]+$/.test(email.trim()))errors.email='Enter a valid email address or leave it blank.';
    if(Object.keys(errors).length)return;
    busy=true;onbusychange?.(true);
    try { const payload:ContributionDraft={kind:'reply',parent_contribution_id:parentId,description:message.trim(),publication_consent:true,consent:true,...(username.trim()?{public_username:username.trim()}:{}),...(email.trim()?{contact_email:email.trim(),...(emailUpdates?{email_updates:true as const}:{})}:{})};if(submitOverride)await submitOverride(payload);else receipt=await repository.submit(payload); }
    catch(cause){if(cause instanceof CommunityError&&cause.category==='closed')closed=true;error=cause instanceof CommunityError?cause.message:'Your reply could not be sent. Try again.';}
    finally{busy=false;onbusychange?.(false);}
  }
  async function copy(){if(!receipt)return;copied=false;copyFailed=false;try{await navigator.clipboard.writeText(new URL(trackingHref(receipt,returnMapHref),location.href).href);copied=true;}catch{copyFailed=true;}}
</script>
<section class="reply-composer" aria-labelledby="reply-heading">
  {#if receipt}
    <div class="reply-confirmation" role="status"><h2>{tr('Reply sent for review',$language)}</h2><p>{tr('Your reply will appear here after moderator approval.',$language)}</p><div class="receipt-actions"><a href={trackingHref(receipt,returnMapHref)}>{tr('Track reply',$language)}</a><button type="button" onclick={copy}>{tr(copied?'Copied':'Copy tracking link',$language)}</button></div><p class="help">{tr('Save this link. You cannot access your submission again without it.',$language)}</p>{#if copyFailed}<p role="alert">{tr('The link could not be copied. Open Track submission and copy the address instead.',$language)}</p>{/if}</div>
  {:else}
    <header><h2 id="reply-heading">{tr(closed?'Thread closed':'Join the conversation',$language)}</h2><p>{tr(closed?'Your reply was not sent. You can copy your text below.':'Replies appear after moderator approval.',$language)}</p></header>
    {#if enabled === null}<p class="help" role="status">{tr('Loading form…',$language)}</p>
    {:else if !enabled}<p class="help">{tr('Replies are unavailable right now.',$language)} <button type="button" class="text-button" onclick={()=>void capabilities()}>{tr('Retry',$language)}</button></p>
    {:else}<form onsubmit={send} novalidate>
      <label>{tr('Your reply',$language)} *<textarea name="reply_text" rows="5" maxlength="2000" bind:value={message} required aria-invalid={errors.message?'true':undefined} aria-describedby={errors.message?'reply-message-error':undefined}></textarea></label>{#if errors.message}<p class="error" id="reply-message-error" role="alert">{tr(errors.message,$language)}</p>{/if}
      {#if moderatorName}<ForumPost author={moderatorName} named authorRole="moderator" label={tr('Draft reply',$language)} reply><p class="draft-reply">{message.trim()||tr('Your reply will appear here as you write.',$language)}</p></ForumPost>{/if}
      <div class="identity-row"><div><label>{tr('Public username',$language)}<input name="reply_username" readonly={!!moderatorName} maxlength="40" autocomplete="nickname" bind:value={username} aria-invalid={errors.username?'true':undefined} aria-describedby="reply-username-help" /></label><p class="help" id="reply-username-help">{tr(moderatorName?'Your configured moderator name will be shown with this reply.':'Leave blank to post as Anonymous.',$language)}</p></div><div><label>{tr('Email for follow-up',$language)}<input name="reply_email" type="email" maxlength="254" autocomplete="email" bind:value={email} aria-invalid={errors.email?'true':undefined} aria-describedby="reply-email-help" /></label><p class="help" id="reply-email-help">{tr('Your email stays private and is kept for up to 180 days for submission status updates and private moderator follow-ups. No spam or promotions. You can stop these emails at any time using the link in an email.',$language)}</p></div></div>
      {#if errors.username || errors.email}<p class="error" role="alert">{tr(errors.username||errors.email||'',$language)}</p>{/if}
      <label class="permission"><input type="checkbox" bind:checked={permission} required aria-invalid={errors.permission?'true':undefined} /><span>{tr('I have permission to share this information.',$language)} *</span></label>{#if errors.permission}<p class="error" role="alert">{tr(errors.permission,$language)}</p>{/if}
      {#if error}<p class="error" role="alert">{tr(error,$language)}</p>{/if}
      <div class="submit-row"><span class="help">{tr('Your username and approved reply will be public.',$language)}</span><button class="primary" type="submit" disabled={busy||closed}>{tr(busy?'Sending…':moderatorName?'Review moderator reply':'Submit reply',$language)}</button></div>
    </form>{/if}
  {/if}
</section>
<style>
  .draft-reply {margin:1rem 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.875rem;line-height:1.7;}
  .reply-composer { --reply-error:var(--form-error); margin-top:1.75rem; border:1px solid var(--line-strong); background:var(--panel); padding:1.25rem 1.5rem; }

  header { margin-bottom:1rem; }h2 { font-size:1rem; margin:0 0 .35rem; }header p,.reply-confirmation>p { margin:.35rem 0; color:var(--ink-muted); font-size:.75rem; }
  form { display:grid; gap:.7rem; }label { display:grid; gap:.35rem; font-size:.75rem; }input,textarea { width:100%; min-width:0; min-height:2.5rem; padding:.5rem .65rem; border:1px solid var(--line-strong); background:var(--page); color:var(--ink); font:inherit; border-radius:0; }textarea { resize:vertical; font-size:.875rem; line-height:1.6; }.identity-row { display:grid; grid-template-columns:1fr 1fr; gap:1rem; }
  .help { font-size:.6875rem; color:var(--ink-muted); font-weight:400; }.permission { display:flex; align-items:center; gap:.5rem; min-height:2.75rem; color:var(--reply-error); }.permission input { width:1rem; height:1rem; min-height:1rem; accent-color:var(--reply-error); }
  .error { margin:0; color:var(--reply-error)!important; font-size:.75rem; }[aria-invalid=true] { border-color:var(--reply-error); outline:1px solid var(--reply-error); }
  .submit-row,.receipt-actions { display:flex; gap:1rem; flex-wrap:wrap; align-items:center; justify-content:space-between; }button,a { min-height:2.75rem; padding:.5rem .8rem; border:1px solid var(--line-strong); color:var(--ink); background:transparent; font:inherit; font-size:.75rem; cursor:pointer; }a { display:inline-flex; align-items:center; text-decoration:none; }.primary { background:var(--ink); color:var(--page); border-color:var(--ink); }.primary:disabled { opacity:.6; cursor:wait; }.text-button { border:0; padding:0 .3rem; text-decoration:underline; }.receipt-actions { margin:.85rem 0; justify-content:flex-start; }
  :is(input,textarea,button,a):focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
  @media(max-width:48rem) { .reply-composer { padding:1rem; }.identity-row { grid-template-columns:1fr; }input,textarea { font-size:1rem; min-height:2.75rem; }.submit-row { align-items:stretch; flex-direction:column; }.primary { width:100%; } }
</style>
