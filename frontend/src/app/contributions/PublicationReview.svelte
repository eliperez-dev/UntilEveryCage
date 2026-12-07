<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { createReviewedContributionsRepository, validatePublication, type PublicationDraft } from '../../api/ReviewedContributionsRepository';
  import { CommunityError, isReviewConflict, type ReviewRow } from '../../api/CommunityRepository';
  import { language, tr } from '../language';
  import { countryOptions } from '../countryOptions';
  import ContributionAvatar from './ContributionAvatar.svelte';
  import type { OperatorReviewDraft } from './operatorReviewDraft';
  import ForumPost from './ForumPost.svelte';
  import PostLinks from './PostLinks.svelte';
  let { row, token, edit = $bindable(), onpublished, onreload, onbusychange }: { row:ReviewRow; token:string; edit:OperatorReviewDraft; onpublished():void; onreload():void; onbusychange?(busy:boolean):void } = $props();
  let busy=$state(false);
  let previewHeading=$state<HTMLHeadingElement>(),previewButton=$state<HTMLButtonElement>();
  const blocked=$derived(busy||edit.conflict||!edit.currentVersionLoaded||edit.currentVersionLoading||!!edit.currentVersionError);
  let versionController:AbortController|undefined;
  $effect(()=>{if(row.review_token!==edit.baseToken){edit.conflict=true;edit.attempt=null;}});
  async function loadCurrentVersion(){
    if(edit.conflict)return;
    edit.currentVersionLoading=true;edit.currentVersionError='';
    const controller=new AbortController();versionController?.abort();versionController=controller;
    try{
      const context=await repository.publication(token,row.submission_id,controller.signal);if(controller.signal.aborted)return;
      if(context.review_token!==edit.baseToken||context.review_token!==row.review_token){edit.conflict=true;return;}
      const post=context.publication;
      if((edit.wasPublished&&!post)||(post?.version??null)!==row.publication_version||row.published_contribution_id&&post?.contribution_id!==row.published_contribution_id)throw new Error('Missing approved projection');
      if(!edit.currentVersionLoaded){
        if(post){edit.title=post.title;edit.body=post.body;edit.username=post.public_username??'';edit.sources=post.source_urls.join('\n');edit.observed=post.observed_on??'';edit.facilityName=post.facility_name??'';edit.country=post.country_code??'';edit.locality=post.locality??'';edit.wasPublished=true;}
        edit.publicPostingApproved=false;edit.preview=false;edit.attempt=null;
      }
      edit.currentVersionLoaded=true;
    }catch{if(!controller.signal.aborted)edit.currentVersionError='The approved publication context could not be loaded. Approval is unavailable until it loads.';}
    finally{if(versionController===controller)edit.currentVersionLoading=false;}
  }
  onMount(()=>{void loadCurrentVersion();return()=>versionController?.abort();});
  const repository=createReviewedContributionsRepository();
  const draft=():PublicationDraft=>({title:row.kind==='reply'?'Reply':edit.title.trim(),body:edit.body.trim(),...(edit.username.trim()?{public_username:edit.username.trim()}:{}),source_urls:row.kind==='reply'?[]:[...new Set(edit.sources.split(/\r?\n/).map(value=>value.trim()).filter(Boolean))],
    ...(edit.observed&&row.kind!=='reply'&&row.kind!=='general'?{observed_on:edit.observed}:{}),review_outcome:row.kind==='general'?'not_applicable':row.kind==='reply'?'inconclusive':edit.outcome,review_summary:edit.summary.trim(),
    ...(row.kind==='general'&&edit.country?{country_code:edit.country}:{}),...(row.kind==='facility'?{facility_name:edit.facilityName.trim(),...(edit.country?{country_code:edit.country}:{}),...(edit.locality.trim()?{locality:edit.locality.trim()}:{} )}:{})});
  async function publish(event:SubmitEvent){event.preventDefault();if(!edit.preview||!edit.privacyChecked||!edit.publicPostingApproved||blocked||edit.currentVersionError)return;busy=true;onbusychange?.(true);edit.error='';
    try{
      edit.attempt??={...draft(),request_id:crypto.randomUUID(),expected_review_token:edit.baseToken,privacy_checked:true,public_posting_approved:true};
      await repository.publish(token,row.submission_id,edit.attempt);onpublished();
    }catch(cause){
      if(isReviewConflict(cause)){edit.conflict=true;edit.error=cause instanceof CommunityError?cause.message:'';}
      else edit.error='Approval could not be confirmed. Your preview is still here. Retry sends the exact same approval request without creating a second version. Refresh the queue to check the latest state.';
    }finally{busy=false;onbusychange?.(false);}
  }
  const publicProblem=$derived(!edit.body.trim()?'A public message is required. Use Edit public version to add it.':row.kind!=='reply'&&!edit.title.trim()?'A public title is required. Use Edit public version to add it.':row.kind==='facility'&&!edit.facilityName.trim()?'A public facility name is required. Use Edit public version to add it.':'');
  function changed(){edit.preview=false;edit.attempt=null;edit.error='';}
  function wordingChanged(){changed();edit.publicPostingApproved=false;}
  function openEditor(){edit.editorOpen=true;edit.preview=false;}
  async function showPreview(){if(blocked||edit.currentVersionError)return;edit.error='';if(publicProblem){edit.error=publicProblem;return;}if(!edit.summary.trim()){edit.error='Add a review note before previewing.';return;}if(!edit.privacyChecked){edit.error='Complete the privacy check before previewing this post.';return;}if(!edit.publicPostingApproved){edit.error='Confirm public posting approval before previewing this post.';return;}try{validatePublication(draft());edit.preview=true;await tick();previewHeading?.focus();}catch{edit.error='Complete the title, message and review note, and check any source links.';}}
  async function backToReview(){edit.preview=false;await tick();previewButton?.focus();}
</script>
<section class="publication-review" aria-label={tr('Approval workflow',$language)}>
  {#if edit.currentVersionLoading}<p role="status">{tr('Loading approved publication context…',$language)}</p>{/if}{#if edit.currentVersionError}<p class="error" role="alert">{tr(edit.currentVersionError,$language)} <button type="button" onclick={()=>void loadCurrentVersion()}>{tr('Retry publication context',$language)}</button></p>{/if}
  {#if edit.conflict}<div class="error" role="alert"><p>{tr(edit.error||'This submission changed since this draft was reviewed.',$language)}</p><p>{tr('Your draft is retained, but preview and approval are blocked. Reloading the latest review discards this draft and its checks.',$language)}</p><button type="button" disabled={busy} onclick={onreload}>{tr('Reload latest review',$language)}</button></div>{/if}
  <form onsubmit={publish} oninput={changed}>
    <div class="review-form-steps" hidden={edit.preview}>
  {#if !edit.editorOpen}<div class="edit-entry"><button type="button" disabled={busy||!edit.currentVersionLoaded||edit.currentVersionLoading||!!edit.currentVersionError} onclick={openEditor}>{tr('Edit public version',$language)}</button></div>{/if}
    {#if edit.editorOpen}<section class="public-version" aria-label={tr('Public version',$language)} oninput={wordingChanged}><header class="editor-heading"><h3>{tr('Public version',$language)}</h3><button type="button" disabled={busy} onclick={()=>edit.editorOpen=false}>{tr('Done editing',$language)}</button></header>
    <fieldset class="post-editor" disabled={busy}>
      <legend class="sr-only">{tr('Public version',$language)}</legend>
      <aside class="editor-author"><ContributionAvatar publicName={edit.username} compact /><label>{tr('Public username',$language)}<input aria-label={tr('Public username',$language)} maxlength="40" bind:value={edit.username} /></label><small>{tr('Leave blank to post as Anonymous.',$language)}</small></aside>
      <div class="editor-message">
        {#if row.kind!=='reply'}<label>{tr('Public title',$language)} *<input required maxlength="160" bind:value={edit.title} /></label>{/if}
        <label>{tr('Public message',$language)} *<textarea required maxlength={row.kind==='reply'?2000:8000} rows={row.kind==='reply'?3:4} bind:value={edit.body}></textarea></label>
        {#if row.kind==='facility'}<div class="field-row"><label>{tr('Public facility name',$language)} *<input required maxlength="160" bind:value={edit.facilityName} /></label><label>{tr('Country',$language)}<select aria-label={tr('Country',$language)} bind:value={edit.country}><option value="">{tr('Unknown / not sure',$language)}</option>{#each countryOptions as option}<option value={option.code}>{new Intl.DisplayNames([$language],{type:'region'}).of(option.code)??option.name}</option>{/each}</select></label></div><label>{tr('Locality',$language)}<input maxlength="160" bind:value={edit.locality} /></label>{/if}
      </div>
    </fieldset>
    {#if row.kind==='general'&&edit.editorOpen}<label>{tr('Country',$language)}<select bind:value={edit.country} disabled={busy}><option value="">{tr('All countries',$language)}</option>{#each countryOptions as option}<option value={option.code}>{option.name}</option>{/each}</select></label>{/if}
    {#if row.kind!=='reply'&&(row.kind!=='general'||edit.editorOpen)}<div class="supporting-grid"><label>{tr('Source links (one per line)',$language)}<textarea rows="2" bind:value={edit.sources} disabled={busy}></textarea></label>{#if row.kind!=='general'}<label>{tr('Observation date',$language)}<input type="date" bind:value={edit.observed} disabled={busy} /></label>{/if}</div>{/if}
    </section>{/if}
    {#if publicProblem&&!blocked}<p class="public-problem" role="note">{tr(publicProblem,$language)}</p>{/if}
    <section class="review-record" aria-label={tr(['reply','general'].includes(row.kind)?'Content review':'Evidence review',$language)}><h3 class="section-label">{tr(['reply','general'].includes(row.kind)?'Content review':'Evidence review',$language)}</h3><div class="review-fields" class:reply-fields={row.kind==='reply'} class:general-fields={row.kind==='general'} oninput={wordingChanged}>{#if !['reply','general'].includes(row.kind)}<label>{tr('What does the evidence show?',$language)}<select bind:value={edit.outcome} disabled={busy}><option value="inconclusive">{tr('Not confirmed',$language)}</option><option value="corroborated">{tr('Supported',$language)}</option><option value="disputed">{tr('Conflicting evidence',$language)}</option></select><small>{tr('Publication approval does not confirm the claim.',$language)}</small></label>{/if}<label>{tr('Review note',$language)} *<textarea required maxlength="2000" rows="2" bind:value={edit.summary} disabled={busy}></textarea><small>{tr('What you checked and any uncertainty. No private details.',$language)}</small></label></div>    <label class="privacy-check"><input type="checkbox" bind:checked={edit.privacyChecked} disabled={busy} /><span><strong>{tr('I checked this submission for privacy and harmful content.',$language)}</strong><small>{tr('Check the name, text and links for personal details, threats or abuse.',$language)}</small></span></label>
    <label class="posting-approval"><input type="checkbox" bind:checked={edit.publicPostingApproved} required disabled={busy} /><span>{tr('I approve this submission for public posting.',$language)} *</span></label>
</section>
    <div class="preview-action"><span>{tr('This publishes to Community, not the facility database.',$language)}</span><button type="button" bind:this={previewButton} disabled={blocked||!edit.privacyChecked||!edit.publicPostingApproved} onclick={()=>void showPreview()}>{tr(row.kind==='reply'?'Preview reply':'Preview post',$language)}</button></div>
    </div>
    {#if edit.wasPublished}<p class="revision-note">{tr('The retained approved version is used for this review. Approval saves the privacy check and new version together. A failed approval does not hide a currently public post.',$language)}</p>{/if}
    {#if edit.preview}<div class="public-preview"><div class="paper-surface preview-reader"><h3 class="preview-heading" bind:this={previewHeading} tabindex="-1">{tr('Public preview',$language)}</h3><ForumPost compact authorRole={row.author_role??'community'} author={edit.username.trim()||tr('Anonymous',$language)} named={!!edit.username.trim()} ariaLabel={tr('Public contribution preview',$language)} reply={row.kind==='reply'}>{#if row.kind!=='reply'}<h3 class="preview-title">{edit.title.trim()}</h3>{/if}<p class="public-body">{edit.body.trim()}</p>{#if row.kind==='general'}<PostLinks links={edit.sources.split(/\r?\n/)} />{#if edit.country}<p class="preview-location">{new Intl.DisplayNames([$language],{type:'region'}).of(edit.country)??edit.country}</p>{/if}{/if}{#if row.kind==='facility'}<p class="preview-location">{[edit.facilityName.trim(),edit.locality.trim(),edit.country].filter(Boolean).join(' · ')}</p>{/if}</ForumPost></div><div class="publish-action"><button type="button" disabled={busy} onclick={()=>void backToReview()}>{tr('Back to review',$language)}</button><button class="publish" type="submit" disabled={blocked||!edit.privacyChecked||!edit.publicPostingApproved}>{tr(busy?'Publishing…':row.kind==='reply'?'Approve and publish reply':'Approve and publish contribution',$language)}</button></div></div>{/if}
    {#if edit.error&&!edit.conflict}<p role="alert" class="error">{tr(edit.error,$language)}</p>{/if}
  </form>
</section>
<style>
  .publication-review { margin-top: 1rem; padding-top: .85rem; border-top: 1px solid var(--line); }
  .edit-entry { margin-bottom: .75rem; }
  .editor-heading, .preview-action, .publish-action { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .8rem; }
  .editor-heading, .preview-action { justify-content: space-between; }
  .publish-action { justify-content: flex-end; }
  .editor-heading { padding-bottom: .57rem; border-bottom: 1px solid var(--line); }
  .public-version, .review-record {
    display: grid;
    gap: .78rem;
    padding: clamp(.75rem, 2.3vw, 1rem);
    border: 1px solid var(--line);
    border-radius: .38rem;
    background: var(--page);
  }

  h3 { margin: 0; font-size: .99rem; font-weight: 650; }
  form { display: grid; gap: .7rem; }
  label { display: grid; gap: .3rem; min-width: 0; font-size: .82rem; color: var(--ink-secondary); }
  small { display: block; color: var(--ink-muted); font-size: .75rem; line-height: 1.5; }
  :is(input,textarea,select,button) {
    min-width: 0;
    min-height: 2.75rem;
    border: 1px solid var(--line-strong);
    border-radius: .34rem;
    padding: .5rem .65rem;
    background: var(--panel);
    color: var(--ink);
    font: inherit;
    font-size: .85rem;
    max-width: 100%;
  }
  :is(input,textarea,select) { width: 100%; }
  textarea { resize: vertical; line-height: 1.6; }
  button { width: fit-content; font-weight: 620; cursor: pointer; }
  button:hover { background: var(--panel-hover); }
  button:disabled { opacity: .55; cursor: default; }
  .publish { background: var(--ink); color: var(--page); border-color: var(--ink); }
  .publish:hover { background: var(--ink-secondary); }

  .post-editor { display: grid; gap: .7rem; margin: 0; padding: 0; min-width: 0; border: 0; }
  .editor-author { display: grid; grid-template-columns: 1.65rem minmax(0, 23rem); align-items: end; gap: .3rem .55rem; min-width: 0; }
  .editor-author > :global(.avatar) { align-self: center; }
  .editor-author small { grid-column: 2; }
  .editor-message { display: grid; gap: .7rem; min-width: 0; }
  .field-row, .review-fields, .supporting-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .75rem; min-width: 0; }
  .review-fields.reply-fields, .review-fields.general-fields { grid-template-columns: minmax(0,1fr); }
  .supporting-grid { grid-template-columns: minmax(0,1.65fr) minmax(0,1fr); }
  .supporting-grid > label:only-child { grid-column: 1 / -1; }
  .review-fields { grid-template-columns: minmax(0,1fr) minmax(0,1.65fr); align-items: start; }

  .privacy-check, .posting-approval { display: flex; align-items: flex-start; gap: .6rem; padding: .54rem 0 .2rem; min-height: 2.75rem; border-top: 1px solid var(--line); }
  :is(.privacy-check,.posting-approval) input { width: 1rem; height: 1rem; min-height: 1rem; flex: none; padding: 0; margin: .16rem 0 0; accent-color: var(--ink); }
  .privacy-check strong, .posting-approval span { color: var(--ink); font-weight: 550; }
  .privacy-check small { margin-top: .15rem; }
  .revision-note, .preview-location, .preview-action > span { margin: 0; color: var(--ink-muted); font-size: .79rem; }
  .public-preview { display: grid; gap: .65rem; min-width: 0; }
  .preview-reader { padding: clamp(.8rem, 2.8vw, 1.45rem); border: 1px solid var(--line); border-radius: .38rem; }
  .preview-reader :global(.forum-post.compact) { padding: 0; border: 0; }
  .preview-reader :global(.compact-header) { padding-bottom: .55rem; border-bottom: 1px solid var(--line); }
  .preview-title { margin: .48rem 0 .2rem; font-size: clamp(1.1rem, 2.7vw, 1.4rem); overflow-wrap: anywhere; }
  .public-body { margin: .5rem 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: .92rem; line-height: 1.65; }
  .public-problem, .error { margin: 0; padding: .55rem .7rem; border-inline-start: 2px solid currentColor; color: var(--form-error); font-size: .81rem; }
  .error p { margin: .25rem 0; }
  :is(input,textarea,select,button):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }

  @media (max-width: 48rem) {
    :is(input,textarea,select) { font-size: 1rem; }
    :is(.field-row,.review-fields,.supporting-grid) { grid-template-columns: minmax(0,1fr); }
    .preview-action > button, .publish-action > button { flex: 1 1 11rem; }
  }

  .review-form-steps { display: grid; gap: .7rem; min-width: 0; }
  .review-form-steps[hidden] { display: none !important; }
  .preview-heading { margin: 0 0 .7rem; font-size: 1.05rem; }
  .preview-heading:focus { outline: none; }
  .preview-action button { background: var(--ink); color: var(--page); border-color: var(--ink); }
  .preview-action button:hover { background: var(--ink-secondary); }

</style>
