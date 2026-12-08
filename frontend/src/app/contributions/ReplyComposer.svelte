<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { communityCapabilities, createCommunityRepository, CommunityError, type Receipt, type ContributionDraft } from '../../api/CommunityRepository';
  import PostComposerSurface from './PostComposerSurface.svelte';
  import { trackingHref } from './contributionForm';
  import { language, tr } from '../language';
  let { parentId, returnMapHref = '#/map', moderatorName, submitOverride, onbusychange }: { parentId:string; returnMapHref?:string;moderatorName?:string;submitOverride?(payload:ContributionDraft):Promise<void>;onbusychange?(busy:boolean):void } = $props();
  let username=$state(''), message=$state(''), email=$state(''), permission=$state(false), closed=$state(false), busy=$state(false), error=$state('');
  let enabled=$state<boolean|null>(null), emailUpdates=$state(false), receipt=$state<Receipt|null>(null), copied=$state(false), copyFailed=$state(false);
  let threadUpdatesEnabled=$state(false), threadUpdates=$state(true);
  let errors=$state<Record<string,string>>({});
  let detailsOpen = $state(false);
  let form = $state<HTMLFormElement>();
  const repository=createCommunityRepository();
  $effect(()=>{if(moderatorName)username=moderatorName;});
  async function capabilities() { const value=await communityCapabilities(fetch,true); enabled=value.enabled && value.repliesEnabled === true; emailUpdates=value.emailUpdatesEnabled===true; threadUpdatesEnabled=value.threadUpdatesEnabled===true; }
  onMount(()=>{void capabilities();});
  async function send(event:SubmitEvent) {
    event.preventDefault();if(busy)return;errors={};error='';
    if(!message.trim())errors.message='This is a required field.';
    if(!permission)errors.permission='Confirm you have permission to share this information.';
    if([...username].length>40)errors.username='Use up to 40 characters for your public username.';
    if(email.trim()&&!/^[^\s@]+@[^\s@]+$/.test(email.trim()))errors.email='Enter a valid email address or leave it blank.';
    if (Object.keys(errors).length) {
      if (errors.username && !moderatorName) detailsOpen = true;
      await tick();
      form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    busy=true;onbusychange?.(true);
    try { const payload:ContributionDraft={kind:'reply',parent_contribution_id:parentId,description:message.trim(),publication_consent:true,consent:true,...(username.trim()?{public_username:username.trim()}:{}),...(email.trim()?{contact_email:email.trim(),...(emailUpdates?{email_updates:true as const,email_consent_version:'until-opt-out-v1' as const}:{}),...(emailUpdates&&threadUpdatesEnabled&&threadUpdates?{thread_updates:true as const,email_locale:$language}:{})}:{})};if(submitOverride)await submitOverride(payload);else receipt=await repository.submit(payload); }
    catch(cause){if(cause instanceof CommunityError&&cause.category==='closed')closed=true;error=cause instanceof CommunityError?cause.message:'Your reply could not be sent. Try again.';}
    finally{busy=false;onbusychange?.(false);}
  }
  async function copy(){if(!receipt)return;copied=false;copyFailed=false;try{await navigator.clipboard.writeText(new URL(trackingHref(receipt,returnMapHref),location.href).href);copied=true;}catch{copyFailed=true;}}
</script>

{#snippet publicUsername()}
  <div class="identity">
    <label>{tr('Public username', $language)}
      <input name="reply_username" readonly={!!moderatorName} maxlength="40" autocomplete="nickname" bind:value={username}
        aria-invalid={errors.username ? 'true' : undefined} aria-describedby={errors.username ? 'reply-username-help reply-username-error' : 'reply-username-help'} />
    </label>
    <p class="help" id="reply-username-help">{tr(moderatorName ? 'Your configured moderator name will be shown with this reply.' : 'Leave blank to post as Anonymous.', $language)}</p>
    {#if errors.username}<p class="error" id="reply-username-error" role="alert">{tr(errors.username, $language)}</p>{/if}
  </div>
{/snippet}

<section class="reply-composer" aria-labelledby="reply-heading">
  {#if receipt}
    <div class="reply-confirmation" role="status">
      <h2 id="reply-heading">{tr('Reply sent for review', $language)}</h2>
      <p>{tr('Your reply will appear here after moderator approval.', $language)}</p>
      {#if receipt.thread_updates_pending}<p class="help">{tr('Confirm by email to follow this post until you unsubscribe.', $language)}</p>{/if}
      <div class="receipt-actions">
        <a class="primary" href={trackingHref(receipt, returnMapHref)}>{tr('Track reply', $language)}</a>
        <button type="button" onclick={copy}>{tr(copied ? 'Copied' : 'Copy tracking link', $language)}</button>
      </div>
      <p class="help">{tr('Save this link. You cannot access your submission again without it.', $language)}</p>
      {#if copyFailed}<p role="alert">{tr('The link could not be copied. Open Track submission and copy the address instead.', $language)}</p>{/if}
    </div>
  {:else}
    <header>
      <h2 id="reply-heading">{tr(closed ? 'Thread closed' : 'Join the conversation', $language)}</h2>
      <p>{tr(closed ? 'Your reply was not sent. You can copy your text below.' : 'Replies appear after moderator approval.', $language)}</p>
    </header>
    {#if enabled === null}
      <p class="help" role="status">{tr('Loading form…', $language)}</p>
    {:else if !enabled}
      <p class="help">{tr('Replies are unavailable right now.', $language)}
        <button type="button" class="text-button" onclick={() => void capabilities()}>{tr('Retry', $language)}</button>
      </p>
    {:else}
      <form bind:this={form} onsubmit={send} novalidate>
        <PostComposerSurface {username} authorRole={moderatorName ? 'moderator' : 'community'}>
          {#snippet body()}
            <label class="reply-body">
              <span>{tr('Your reply', $language)} *</span>
              <textarea name="reply_text" rows="4" maxlength="2000" bind:value={message} required
                aria-invalid={errors.message ? 'true' : undefined} aria-describedby={errors.message ? 'reply-message-error' : undefined}></textarea>
            </label>
            {#if errors.message}<p class="error" id="reply-message-error" role="alert">{tr(errors.message, $language)}</p>{/if}
          {/snippet}
        </PostComposerSurface>

        {#if moderatorName}
          {@render publicUsername()}
        {:else}
          <details class="optional-details" bind:open={detailsOpen}>
            <summary>{tr('Additional details (optional)', $language)}</summary>
            <div class="optional-fields">{@render publicUsername()}</div>
          </details>
        {/if}

        <label class="permission">
          <input type="checkbox" bind:checked={permission} required aria-invalid={errors.permission ? 'true' : undefined}
            aria-describedby={errors.permission ? 'reply-permission-error' : undefined} />
          <span>{tr('I have permission to share this information.', $language)} *</span>
        </label>
        {#if errors.permission}<p class="error" id="reply-permission-error" role="alert">{tr(errors.permission, $language)}</p>{/if}
        <div class="follow-up">
          <label>
            <span>{tr('Email for follow-up', $language)} {tr('(Optional)', $language)}</span>
            <input name="reply_email" type="email" maxlength="254" autocomplete="email" bind:value={email}
              aria-invalid={errors.email ? 'true' : undefined} aria-describedby={errors.email ? 'reply-email-help reply-email-error' : 'reply-email-help'} />
          </label>
          <p class="help" id="reply-email-help">{tr(emailUpdates ? 'Get status updates about this submission and private messages from moderators. Your email stays private and is kept until you unsubscribe. Use the link in any email to stop these updates.' : 'Your email stays private and is kept for up to 180 days.', $language)}</p>
          {#if threadUpdatesEnabled && emailUpdates && email.trim()}
            <label class="permission"><input name="thread_updates" type="checkbox" bind:checked={threadUpdates} /><span>{tr('Subscribe to public replies to this post', $language)}</span></label>
            <p class="help">{tr('Confirm by email to follow this post until you unsubscribe.', $language)}</p>
          {/if}
          {#if errors.email}<p class="error" id="reply-email-error" role="alert">{tr(errors.email, $language)}</p>{/if}
        </div>
        {#if error}<p class="error" role="alert">{tr(error, $language)}</p>{/if}
        <div class="submit-row">
          <span class="help">{tr('Your username and approved reply will be public.', $language)}</span>
          <button class="primary" type="submit" disabled={busy || closed}>{tr(busy ? 'Sending…' : moderatorName ? 'Review moderator reply' : 'Submit reply', $language)}</button>
        </div>
      </form>
    {/if}
  {/if}
</section>

<style>
  .reply-composer {
    --reply-error: var(--form-error);
    margin-top: 1rem;
    padding-top: .7rem;
    border-top: 1px solid var(--line);
  }
  header { margin-bottom: .65rem; }
  h2 { margin: 0 0 .2rem; font-size: 1rem; }
  header p, .reply-confirmation > p, .help { margin: 0; color: var(--ink-muted); font-size: .8rem; }
  form, .identity, .follow-up { display: grid; gap: .55rem; min-width: 0; }
  .identity, .follow-up { gap: .25rem; }
  label { display: grid; gap: .28rem; min-width: 0; font-size: .82rem; font-weight: 580; }
  input, textarea {
    width: 100%;
    min-width: 0;
    min-height: 2.75rem;
    padding: .5rem .6rem;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: var(--page);
    color: var(--ink);
    font: inherit;
  }
  .reply-body { color: var(--ink-muted); }
  .reply-body textarea { resize: vertical; background: var(--panel); font: 400 1rem/1.55 var(--ui-font); }
  .optional-details { border-block: 1px solid var(--line); }
  summary {
    min-height: 2.75rem;
    padding: .63rem .25rem;
    font-size: .86rem;
    font-weight: 650;
    cursor: pointer;
  }
  summary:hover { background: var(--panel-hover); }
  .optional-fields { display: grid; gap: .45rem; padding: .65rem .15rem .82rem; border-top: 1px solid var(--line); }
  .optional-fields .identity { margin-bottom: .25rem; }
  .permission {
    display: flex;
    align-items: center;
    gap: .45rem;
    min-height: 2.75rem;
    color: var(--ink);
  }
  .permission:has([aria-invalid=true]) { color: var(--reply-error); }
  .permission input {
    flex: none;
    width: 1rem;
    height: 1rem;
    min-height: 1rem;
    margin: 0;
    accent-color: var(--ink);
  }
  .error { margin: 0; color: var(--form-error); font-size: .8rem; }
  [aria-invalid=true] { border-color: var(--form-error); outline: 1px solid var(--form-error); }
  .submit-row, .receipt-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .85rem; }
  .submit-row { justify-content: space-between; }
  .receipt-actions { margin: .6rem 0; }
  button, a {
    min-height: 2.75rem;
    padding: .52rem .76rem;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: transparent;
    color: var(--ink);
    font: 620 .82rem/1.35 var(--ui-font);
    cursor: pointer;
  }
  a { display: inline-flex; align-items: center; text-decoration: none; }
  .primary { background: var(--ink); color: var(--page); border-color: var(--ink); }
  .primary:disabled { opacity: .6; cursor: default; }
  .text-button { border: 0; padding-inline: .3rem; text-decoration: underline; }
  :is(input, textarea, button, a, summary):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  @media (max-width: 48rem) {
    input { font-size: 1rem; }
    .submit-row { align-items: stretch; flex-direction: column; }
  }
</style>
