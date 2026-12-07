<script lang="ts">
  import {onMount} from 'svelte';
  import { createReviewedContributionsRepository, validatePublication, type PublicationDraft } from '../../api/ReviewedContributionsRepository';
  import { CommunityError, isReviewConflict, type ReviewRow } from '../../api/CommunityRepository';
  import { language, tr } from '../language';
  import { countryOptions } from '../countryOptions';
  import { nameInitials } from './nameInitials';
  import type { OperatorReviewDraft } from './operatorReviewDraft';
  import ForumPost from './ForumPost.svelte';
  import PostLinks from './PostLinks.svelte';
  let { row, token, edit = $bindable(), onpublished, onreload, onbusychange }: { row:ReviewRow; token:string; edit:OperatorReviewDraft; onpublished():void; onreload():void; onbusychange?(busy:boolean):void } = $props();
  let busy=$state(false);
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
  const initials=$derived(nameInitials(edit.username,$language));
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
  function showPreview(){if(blocked||edit.currentVersionError)return;edit.error='';if(publicProblem){edit.error=publicProblem;return;}if(!edit.summary.trim()){edit.error='Add a review note before previewing.';return;}if(!edit.privacyChecked){edit.error='Complete the privacy check before previewing this post.';return;}if(!edit.publicPostingApproved){edit.error='Confirm public posting approval before previewing this post.';return;}try{validatePublication(draft());edit.preview=true;}catch{edit.error='Complete the title, message and review note, and check any source links.';}}
</script>
<section class="publication-review" class:reply-review={row.kind==='reply'} aria-label={tr('Approval workflow',$language)}>
  {#if edit.currentVersionLoading}<p role="status">{tr('Loading approved publication context…',$language)}</p>{/if}{#if edit.currentVersionError}<p class="error" role="alert">{tr(edit.currentVersionError,$language)} <button type="button" onclick={()=>void loadCurrentVersion()}>{tr('Retry publication context',$language)}</button></p>{/if}
  {#if edit.conflict}<div class="error" role="alert"><p>{tr(edit.error||'This submission changed since this draft was reviewed.',$language)}</p><p>{tr('Your draft is retained, but preview and approval are blocked. Reloading the latest review discards this draft and its checks.',$language)}</p><button type="button" disabled={busy} onclick={onreload}>{tr('Reload latest review',$language)}</button></div>{/if}
  <div class="edit-entry"><span>{tr('The submitted version stays unchanged.',$language)}</span>{#if !edit.editorOpen}<button type="button" disabled={busy||!edit.currentVersionLoaded||edit.currentVersionLoading||!!edit.currentVersionError} onclick={openEditor}>{tr('Edit public version',$language)}</button>{/if}</div>
  <form onsubmit={publish} oninput={changed}>
    {#if edit.editorOpen}<section class="public-version" aria-label={tr('Public version',$language)} oninput={wordingChanged}><header class="editor-heading"><h3>{tr('Public version',$language)}</h3><button type="button" disabled={busy} onclick={()=>edit.editorOpen=false}>{tr('Done editing',$language)}</button></header>
    <fieldset class="post-editor" disabled={busy}>
      <legend class="visually-hidden">{tr('Public version',$language)}</legend>
      <aside class="editor-author"><span class="avatar" class:multi-initial={initials.length>1} aria-hidden="true">{initials}</span><label>{tr('Public username',$language)}<input aria-label={tr('Public username',$language)} maxlength="40" bind:value={edit.username} /></label><small>{tr('Leave blank to post as Anonymous.',$language)}</small></aside>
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
    <section class="review-record" aria-label={tr(['reply','general'].includes(row.kind)?'Content review':'Evidence review',$language)}><h3 class="section-label">{tr(['reply','general'].includes(row.kind)?'Content review':'Evidence review',$language)}</h3><div class="review-fields" class:reply-fields={row.kind==='reply'} oninput={wordingChanged}>{#if !['reply','general'].includes(row.kind)}<label>{tr('What does the evidence show?',$language)}<select bind:value={edit.outcome} disabled={busy}><option value="inconclusive">{tr('Not confirmed',$language)}</option><option value="corroborated">{tr('Supported',$language)}</option><option value="disputed">{tr('Conflicting evidence',$language)}</option></select><small>{tr('Publication approval does not confirm the claim.',$language)}</small></label>{/if}<label>{tr('Review note',$language)} *<textarea required maxlength="2000" rows="2" bind:value={edit.summary} disabled={busy}></textarea><small>{tr('What you checked and any uncertainty. No private details.',$language)}</small></label></div>    <label class="privacy-check"><input type="checkbox" bind:checked={edit.privacyChecked} disabled={busy} /><span><strong>{tr('I checked this submission for privacy and harmful content.',$language)}</strong><small>{tr('Check the name, text and links for personal details, threats or abuse.',$language)}</small></span></label>
    <label class="posting-approval"><input type="checkbox" bind:checked={edit.publicPostingApproved} required disabled={busy} /><span>{tr('I approve this submission for public posting.',$language)} *</span></label>
</section>
    {#if edit.wasPublished}<p class="revision-note">{tr('The retained approved version is used for this review. Approval saves the privacy check and new version together. A failed approval does not hide a currently public post.',$language)}</p>{/if}
    <div class="preview-action"><span>{tr('This publishes to Community, not the facility database.',$language)}</span><button type="button" disabled={blocked||!edit.privacyChecked||!edit.publicPostingApproved} onclick={showPreview}>{tr(row.kind==='reply'?'Preview reply':'Preview post',$language)}</button></div>
    {#if edit.preview}<div class="public-preview"><ForumPost authorRole={row.author_role??'community'} author={edit.username.trim()||tr('Anonymous',$language)} named={!!edit.username.trim()} ariaLabel={tr('Public contribution preview',$language)} label={tr('Public preview',$language)} reply={row.kind==='reply'}>{#if row.kind!=='reply'}<h3 class="preview-title">{edit.title.trim()}</h3>{/if}<p class="public-body">{edit.body.trim()}</p>{#if row.kind==='general'}<PostLinks links={edit.sources.split(/\r?\n/)} />{#if edit.country}<p class="preview-location">{new Intl.DisplayNames([$language],{type:'region'}).of(edit.country)??edit.country}</p>{/if}{/if}{#if row.kind==='facility'}<p class="preview-location">{[edit.facilityName.trim(),edit.locality.trim(),edit.country].filter(Boolean).join(' · ')}</p>{/if}</ForumPost><div class="publish-action"><button type="button" disabled={busy} onclick={()=>edit.preview=false}>{tr('Back to review',$language)}</button><button class="publish" type="submit" disabled={blocked||!edit.privacyChecked||!edit.publicPostingApproved}>{tr(busy?'Publishing…':row.kind==='reply'?'Approve and publish reply':'Approve and publish contribution',$language)}</button></div></div>{/if}
    {#if edit.error&&!edit.conflict}<p role="alert" class="error">{tr(edit.error,$language)}</p>{/if}
  </form>
</section>
<style>
  .edit-entry,.editor-heading { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:.7rem; }.edit-entry>span { color:var(--ink-muted); font-size:.6875rem; }.public-version { border:1px solid var(--line-strong); padding:1rem; display:grid; gap:.75rem; }.editor-heading { margin-bottom:.2rem; }.public-problem { color:var(--form-error,#b42318); font-size:.75rem; margin:0; }.review-fields.reply-fields { grid-template-columns:1fr; }.review-record>.privacy-check { margin-top:.8rem; }.review-record>.posting-approval { margin-top:.4rem; }

  .visually-hidden { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
  .publication-review { margin-top:1rem; padding-top:1rem; border-top:1px solid var(--line); }h3 { margin:0; font-size:.875rem; }form { display:grid; gap:.8rem; }label { display:grid; gap:.3rem; font-size:.75rem; min-width:0; }small { display:block; color:var(--ink-muted); font-size:.6875rem; line-height:1.5; }input,textarea,select,button { width:100%; min-width:0; min-height:2.75rem; border:1px solid var(--line-strong); padding:.5rem .65rem; background:var(--panel); color:var(--ink); font:inherit; font-size:.8125rem; border-radius:0; }textarea { resize:vertical; line-height:1.6; }
  .section-label { font-size:.75rem; margin:0; font-weight:600; }.posting-approval { display:flex; align-items:center; gap:.6rem; min-height:2.75rem; }.posting-approval input { width:1rem; height:1rem; min-height:1rem; margin:0; accent-color:var(--ink); }.privacy-check { display:flex; align-items:flex-start; gap:.6rem; padding:.1rem 0 .5rem; }.privacy-check input { width:1rem; height:1rem; min-height:1rem; margin:.15rem 0 0; flex:none; accent-color:var(--ink); }.privacy-check strong { font-weight:500; }.privacy-check small { margin-top:.2rem; }.post-editor { display:grid; grid-template-columns:11rem minmax(0,1fr); margin:0; padding:0; min-width:0; border:1px solid var(--line-strong); }.editor-author { padding:1rem; display:grid; align-content:start; gap:.6rem; border-right:1px solid var(--line); min-width:0; }.avatar { width:2.6rem; height:2.6rem; display:flex; align-items:center; justify-content:center; background:var(--panel-hover); border:1px solid var(--line-strong); font-size:1rem; font-weight:600; }.avatar.multi-initial { font-size:.75rem; letter-spacing:-.02em; }.editor-message { display:grid; gap:.7rem; padding:1rem; min-width:0; }.field-row { display:grid; grid-template-columns:1fr 1fr; gap:.7rem; }
  .supporting-grid { display:grid; grid-template-columns:2fr 1fr; gap:.8rem; margin:.4rem 0; }.review-record { border-top:1px solid var(--line-strong); padding-top:1rem; margin-top:.25rem; }.review-record>h3 { margin-bottom:.7rem; }.review-fields { display:grid; grid-template-columns:1fr 1.5fr; gap:.8rem; }.revision-note,.preview-location { font-size:.75rem; color:var(--ink-muted); margin:0; }.preview-action,.publish-action { display:flex; align-items:center; justify-content:space-between; gap:1rem; }.preview-action>span { font-size:.6875rem; color:var(--ink-muted); }.publish-action { justify-content:flex-end; }button { width:fit-content; cursor:pointer; }button:hover { background:var(--panel-hover); }button:disabled { opacity:.5; cursor:default; }.publish { background:var(--ink); color:var(--page); border-color:var(--ink); }.publish:hover { background:var(--ink-secondary); }.preview-title { margin:.6rem 0; font-size:1rem; overflow-wrap:anywhere; }.public-body { margin:.75rem 0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:.875rem; line-height:1.8; }.error { color:var(--form-error,#b42318); border-left:2px solid currentColor; padding:.6rem .75rem; margin:0; font-size:.75rem; }
  :is(input,textarea,select,button):focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
  @media(max-width:48rem) { input,textarea,select { font-size:1rem; }.post-editor { grid-template-columns:1fr; }.editor-author { grid-template-columns:2.6rem minmax(0,1fr); gap:.4rem .7rem; padding:.8rem; border-right:0; border-bottom:1px solid var(--line); }.editor-author>.avatar { align-self:center; }.editor-author>small { grid-column:2; }.editor-message { padding:.8rem; }.field-row,.review-fields,.supporting-grid { grid-template-columns:1fr; }.preview-action { flex-wrap:wrap; gap:.6rem; }.preview-action>button,.publish-action>button { width:100%; } }
</style>
