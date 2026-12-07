<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { CommunityError, communityCapabilities, createCommunityRepository, type ReviewQueue, type ReviewQueueFilter, type ReviewRow, type Disposition, type SubmissionKind, type ModeratorDraft } from '../../api/CommunityRepository';
  import OperatorComposer from './OperatorComposer.svelte';
  import ModeratorBadge from './ModeratorBadge.svelte';
  import PublicationReview from './PublicationReview.svelte';
  import DecisionHistory from './DecisionHistory.svelte';
  import OperationsHealth from './OperationsHealth.svelte';
  import ReportReview from './ReportReview.svelte';
  import ThreadControls from './ThreadControls.svelte';
  import OperatorSubmissionContext from './OperatorSubmissionContext.svelte';
  import {operatorReviewDraft,type OperatorReviewDraft} from './operatorReviewDraft';
  import SubmittedVersion from './SubmittedVersion.svelte';
  import { language,tr } from '../language';
  import { countryName } from '../countryOptions';
  const repository=createCommunityRepository();
  const fixtureEnabled=import.meta.env.VITE_COMMUNITY_ENABLED==='true'||import.meta.env.VITE_COMMUNITY_PILOT==='true';
  let enabled=$state(fixtureEnabled),capabilityLoaded=$state(fixtureEnabled),token=$state(''),queue=$state<ReviewQueue|null>(null),filter=$state<ReviewQueueFilter>('pending');
  let loading=$state(false),working=$state(false),error=$state(''),notice=$state(''),selectedId=$state(''),detailHost=$state<HTMLElement>();
  let queueRevision=$state(0),edits=$state<Record<string,OperatorReviewDraft>>({});
  let moreActions=$state(false),confirmDelete=$state(false),deleteReason=$state<Disposition['reason_code']>('privacy'),emailOpen=$state(false),emailMessage=$state(''),emailRequest='';
  type QueueScope={filter:ReviewQueueFilter;kind:SubmissionKind|'';q:string;sort:'oldest'|'newest'|'privacy_first'};
  type QueueRequest={scope:QueueScope;cursor:string|undefined;index:number;reset:boolean;selectionId?:string;discardId?:string};
  let typeFilter=$state<SubmissionKind|''>(''),searchText=$state(''),sort=$state<'oldest'|'newest'|'privacy_first'>('oldest');
  let applied=$state<QueueScope>({filter:'pending',kind:'',q:'',sort:'oldest'}),cursors=$state<Array<string|undefined>>([undefined]),pageIndex=$state(0),failedRequest=$state<QueueRequest|null>(null);
  let requestGeneration=0,requestController:AbortController|undefined;
  let composerOpened=$state(false),reviewOpened=$state(false);
  let reviewHost=$state<HTMLDivElement>(),queueList=$state<HTMLElement>(),mobileChooser=$state<HTMLSelectElement>(),searchInput=$state<HTMLInputElement>();
  let deleteEntry=$state<HTMLButtonElement>(),deleteConfirmation=$state<HTMLDivElement>();
  let healthOpened=$state(false),historyOpened=$state(false),historyRevision=$state(0);
  const busy=$derived(loading||working);
  const selected=$derived(queue?.submissions.find(row=>row.submission_id===selectedId));
  const states:Record<string,string>={received:'New submission',held:'Saved for later',screened:'Privacy checked · not published',resolved:'Resolved',published:'Published',rejected:'Declined',restricted:'Content deleted · restricted',removed:'Deleted'};
  const kinds:Record<string,string>={general:'General post',facility:'New facility',evidence:'Evidence',reply:'Reply',correction:'Correction',duplicate:'Duplicate',privacy_removal:'Privacy / removal',bug:'Website bug',report:'Community report'};
  const options:ReadonlyArray<{value:ReviewQueueFilter;label:string}>=[{value:'pending',label:'Needs review'},{value:'screened',label:'Privacy checked · not published'},{value:'published',label:'Published'},{value:'resolved',label:'Resolved reports'},{value:'held',label:'Saved for later'},{value:'rejected',label:'Declined'},{value:'restricted',label:'Content deleted · restricted'},{value:'removed',label:'Deleted'},{value:'received',label:'New submissions'}];
  const title=(row:ReviewRow)=>row.title||row.label||(row.kind==='reply'?'Reply':kinds[row.kind]||'Submission');
  const date=(value:string)=>new Intl.DateTimeFormat($language,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value));
  const terminal=(row:ReviewRow)=>row.status==='removed'||row.status==='restricted';
  const publicAllowed=(row:ReviewRow)=>['facility','evidence','general','reply'].includes(row.kind)&&row.publication_consent&&!terminal(row);
  const scopeSummary=(scope:QueueScope)=>[options.find(option=>option.value===scope.filter)?.label||scope.filter,scope.kind?kinds[scope.kind]:'All types',scope.q?'“'+scope.q+'”':'',scope.sort==='privacy_first'?'Privacy reports first':scope.sort==='oldest'?'Oldest first':'Newest first'].filter(Boolean).map(value=>tr(value!,$language)).join(' · ');
  async function loadQueue(preserveNotice=false,target?:QueueRequest){
    const desired=target??{scope:{...applied},cursor:cursors[pageIndex],index:pageIndex,reset:false};
    if(!preserveNotice)notice='';error='';failedRequest=null;loading=true;
    requestController?.abort();const controller=new AbortController();requestController=controller;const generation=++requestGeneration;
    try{const next=await repository.queue(token,50,desired.scope.filter,{...(desired.scope.kind?{kind:desired.scope.kind}:{}),...(desired.scope.q?{q:desired.scope.q}:{}),sort:desired.scope.sort,...(desired.cursor?{after:desired.cursor}:{}),signal:controller.signal});
      if(controller.signal.aborted||generation!==requestGeneration)return;
      for(const row of next.submissions){if(!edits[row.submission_id]||row.submission_id===desired.discardId)edits[row.submission_id]=operatorReviewDraft(row);else if(edits[row.submission_id]!.baseToken!==row.review_token){edits[row.submission_id]!.conflict=true;edits[row.submission_id]!.attempt=null;}}
      if(desired.discardId&&!next.submissions.some(row=>row.submission_id===desired.discardId))error='The selected submission is no longer in this queue view. Its draft has not been replaced.';
      queue=next;queueRevision+=1;applied=desired.scope;
      if(desired.reset){cursors=[undefined];pageIndex=0;}
      else{cursors=[...cursors.slice(0,desired.index),desired.cursor];pageIndex=desired.index;}
      const selection = desired.selectionId ?? selectedId;
      selectedId = next.submissions.some(row=>row.submission_id===selection) ? selection : '';
      if (desired.selectionId) reviewOpened = Boolean(selectedId);
      else if (!selectedId) reviewOpened = false;
      moreActions=false;confirmDelete=false;emailOpen=false;emailMessage='';emailRequest='';historyRevision+=1;
    }catch(cause){if(controller.signal.aborted||generation!==requestGeneration)return;failedRequest=desired;error=cause instanceof CommunityError?cause.message:'The review queue could not be loaded. Try again.';}
    finally{if(generation===requestGeneration)loading=false;}
  }
  function applyQueue(preserveNotice=false){return loadQueue(preserveNotice,{scope:{filter,kind:typeFilter,q:searchText.trim(),sort},cursor:undefined,index:0,reset:true});}
  function clearSearch(){searchText='';void applyQueue();}
  function movePage(direction:1|-1){const index=pageIndex+direction,cursor=direction===1?queue?.next_cursor:cursors[index];if(index<0||direction===1&&!cursor)return;void loadQueue(false,{scope:{...applied},cursor:cursor??undefined,index,reset:false});}
  function reloadAfterAction(selectionId?:string){return loadQueue(true,{scope:{...applied,filter},cursor:undefined,index:0,reset:true,...(selectionId?{selectionId}:{})});}
  function reloadLatest(id:string){return loadQueue(false,{scope:{...applied},cursor:cursors[pageIndex],index:pageIndex,reset:false,discardId:id});}
  $effect(()=>()=>{requestController?.abort();++requestGeneration;});
  async function moderatorCreated(result:ModeratorDraft){
    composerOpened=false;filter=result.status==='received'||result.status==='held'?'pending':result.status;typeFilter='';searchText='';sort='newest';
    notice=result.status==='published'?'This moderator contribution is already published.':'Moderator draft ready. Review the submitted version, then preview and approve it for publication.';
    await loadQueue(true,{scope:{filter,kind:'',q:'',sort:'newest'},cursor:undefined,index:0,reset:true,selectionId:result.submission_id});
    if (reviewOpened) await focusReview();
  }

  async function focusReview() {
    await tick();
    detailHost?.focus({ preventScroll: true });
    reviewHost?.scrollIntoView({ block: 'start' });
  }
  async function choose(row: ReviewRow) {
    if (busy) return;
    if (selectedId !== row.submission_id) {
      selectedId=row.submission_id;historyOpened=false;moreActions=false;confirmDelete=false;emailOpen=false;
      emailMessage='';emailRequest='';
      if (!failedRequest) error='';
      notice='';
    }
    reviewOpened=true;
    await focusReview();
  }
  async function backToQueue() {
    if (busy) return;
    reviewOpened=false;
    await tick();
    const selectedRow = queueList?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    const target = mobileChooser?.getClientRects().length ? mobileChooser : selectedRow ?? searchInput;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }
  async function openDeleteConfirmation() {
    confirmDelete=true;
    await tick();
    deleteConfirmation?.focus();
  }
  async function cancelDeleteConfirmation() {
    confirmDelete=false;
    await tick();
    deleteEntry?.focus();
  }
  function close(){if(busy)return;composerOpened=false;reviewOpened=false;healthOpened=false;requestController?.abort();++requestGeneration;token='';queue=null;edits={};historyOpened=false;failedRequest=null;cursors=[undefined];pageIndex=0;selectedId='';error='';notice='';emailMessage='';emailRequest='';}
  async function decide(row:ReviewRow,action:'hold'|'screen'|'reject'|'remove'){
    if(busy||action!=='remove'&&edits[row.submission_id]?.conflict)return;error='';notice='';working=true;
    try{await repository.disposition(token,row.submission_id,{action,expected_review_token:row.review_token,reason_code:action==='screen'?'eligible':action==='hold'?'other':action==='remove'?deleteReason:'out_of_scope'});
      notice=action==='hold'?'Saved for later. This submission is not public.':action==='screen'?'Marked as reviewed. This submission remains private.':action==='reject'?'Submission declined. It is not public.':'Submission content deleted. Public posts and tracking access were removed.';
      historyRevision+=1;if(action==='screen')filter='screened';if(action==='remove')filter='removed';await loadQueue(true,{scope:{...applied,filter},cursor:undefined,index:0,reset:true,discardId:row.submission_id});
    }catch(cause){if(edits[row.submission_id])edits[row.submission_id]!.conflict=true;error=(cause instanceof CommunityError?cause.message:'The action could not be confirmed.')+' Refresh the queue to confirm the latest state before another decision.';}
    finally{working=false;}
  }
  async function reportChanged(action:'resolve'|'reopen'|'hide',reportId:string){notice=action==='resolve'?'Report marked resolved. The reported post has not been changed.':action==='reopen'?'Report reopened for review.':'Reported post hidden for review. This report remains unresolved.';if(action!=='hide')filter=action==='resolve'?'resolved':'pending';historyRevision+=1;await reloadAfterAction(reportId);}
  async function published(id:string){notice='Published to Community. The approved post is now public.';filter='published';historyRevision+=1;await loadQueue(true,{scope:{...applied,filter},cursor:undefined,index:0,reset:true,discardId:id,selectionId:id});}
  async function sendEmail(event:SubmitEvent,row:ReviewRow){event.preventDefault();if(busy)return;working=true;error='';notice='';
    try{emailRequest||=crypto.randomUUID();await repository.reply(token,row.submission_id,emailRequest,emailMessage);notice='Reply queued for email delivery.';historyRevision+=1;emailOpen=false;emailMessage='';emailRequest='';}
    catch(cause){error=cause instanceof CommunityError?cause.message:'The email could not be queued. Your message is still here; try again.';}
    finally{working=false;}
  }
  async function linkCommunity(event:SubmitEvent,row:ReviewRow){event.preventDefault();if(busy||edits[row.submission_id]?.conflict)return;const data=new FormData(event.currentTarget as HTMLFormElement);working=true;error='';notice='';
    try{await repository.disposition(token,row.submission_id,{action:'link_community',expected_review_token:row.review_token,reason_code:'eligible',community_record_id:String(data.get('community_record_id')||'').trim(),release_id:String(data.get('release_id')||'').trim()});notice='Link recorded to an existing community release. This does not approve curated publication.';historyRevision+=1;await reloadAfterAction();}
    catch(cause){if(edits[row.submission_id])edits[row.submission_id]!.conflict=true;error=(cause instanceof CommunityError?cause.message:'The community record link could not be confirmed.')+' Refresh the queue before another decision.';}finally{working=false;}
  }
  onMount(()=>{if(!fixtureEnabled)void communityCapabilities().then(value=>{enabled=value.enabled;capabilityLoaded=true;});});
</script>
<section class="operator-panel" aria-labelledby="review-title">

  <header class="page-heading">
    <div>
      <h1 id="review-title">{tr('Contribution review',$language)}</h1>
      {#if queue}<p class="operator-identity">{tr('Signed in as',$language)} <strong>{queue.operator.label}</strong></p>{/if}
    </div>
    <div class="header-actions">
      <a href="#/community">{tr('View Community',$language)} ↗</a>
      {#if queue}<button type="button" class="text-tool" disabled={busy} onclick={close}>{tr('Close queue',$language)}</button>{/if}
    </div>
  </header>
  {#if !capabilityLoaded}<p role="status">{tr('Loading review access…',$language)}</p>
  {:else if !enabled}<p>{tr('Submission review is unavailable right now.',$language)}</p>
  {:else if !queue}
    <form class="token-form" onsubmit={event=>{event.preventDefault();void applyQueue();}}><h2>{tr('Open your review queue',$language)}</h2><p>{tr('Enter your operator token. It stays in this page and is cleared when you close the queue.',$language)}</p><label>{tr('Operator token',$language)}<input type="password" bind:value={token} autocomplete="off" required disabled={busy} /></label><button class="primary" disabled={busy}>{tr(loading?'Loading…':'Open review queue',$language)}</button></form>
  {:else}
    {#if notice&&!composerOpened}<p role="status" class="notice">{tr(notice,$language)}</p>{/if}
    {#if failedRequest}<div class="queue-load-error" role="alert"><p>{tr(error,$language)}</p><p>{tr('Previous results are still shown. The requested view has not loaded.',$language)}</p><button type="button" disabled={busy} onclick={()=>void loadQueue(false,failedRequest!)}>{tr('Retry queue',$language)}</button></div>{/if}
    {#if queue.operator.posting_enabled&&queue.operator.public_name}<nav class="operator-workspace" hidden={reviewOpened} aria-label={tr('Operator workspace',$language)}><button type="button" aria-pressed={!composerOpened} disabled={busy} onclick={()=>composerOpened=false}>{tr('Review submissions',$language)}</button><button type="button" aria-pressed={composerOpened} disabled={busy} onclick={()=>composerOpened=true}>{tr('Write a post or reply',$language)}</button></nav><div hidden={!composerOpened}><OperatorComposer {token} publicName={queue.operator.public_name} oncreated={moderatorCreated} onbusychange={value=>working=value} /></div>{/if}

    <div class="queue-board" hidden={composerOpened||reviewOpened}>
      <form class="queue-toolbar" onsubmit={event=>{event.preventDefault();void applyQueue();}}>
        <div class="queue-search">
          <label>{tr('Search submissions',$language)}<input type="search" bind:this={searchInput} maxlength="160" placeholder={tr('Title or public username',$language)} bind:value={searchText} disabled={working} /></label>
          <div class="search-actions"><button class="primary" type="submit" disabled={working}>{tr('Search',$language)}</button>{#if searchText||applied.q}<button type="button" class="text-tool" disabled={working} onclick={clearSearch}>{tr('Clear search',$language)}</button>{/if}</div>
        </div>
        <details class="queue-filters">
          <summary>{tr('Filters',$language)}</summary>
          <div class="queue-filter-fields">
            <label>{tr('Show submissions',$language)}<select aria-label={tr('Show submissions',$language)} bind:value={filter} disabled={working} onchange={()=>void applyQueue()}>{#each options as option}<option value={option.value}>{tr(option.label,$language)}</option>{/each}</select></label>
            <label>{tr('Submission type',$language)}<select aria-label={tr('Submission type',$language)} bind:value={typeFilter} disabled={working} onchange={()=>void applyQueue()}><option value="">{tr('All types',$language)}</option>{#each Object.entries(kinds) as [value,label]}<option {value}>{tr(label,$language)}</option>{/each}</select></label>
            <label>{tr('Sort submissions',$language)}<select aria-label={tr('Sort submissions',$language)} bind:value={sort} disabled={working} onchange={()=>void applyQueue()}><option value="oldest">{tr('Oldest first',$language)}</option><option value="newest">{tr('Newest first',$language)}</option><option value="privacy_first">{tr('Privacy reports first',$language)}</option></select></label>
          </div>
        </details>
      </form>
    <div class="queue-results-row"><div class="queue-results-summary"><p><strong>{queue.matching_count===null?queue.submissions.length:queue.matching_count}</strong> {tr(queue.matching_count===null?'shown':'matching submissions',$language)} <span>· {queue.pending_count} {tr('waiting for review in all submissions',$language)}</span></p><p class="applied-scope">{tr('Showing',$language)}: {scopeSummary(applied)}</p></div>
    {#if loading}<p role="status" class="queue-loading">{tr('Loading queue…',$language)}</p>{/if}
    <div class="queue-pagination" aria-label={tr('Queue pages',$language)}><button type="button" disabled={busy||pageIndex===0} onclick={()=>movePage(-1)}>{tr('Previous page',$language)}</button><span>{tr('Page',$language)} {pageIndex+1}</span><button type="button" disabled={busy||!queue.next_cursor} onclick={()=>movePage(1)}>{tr('Next page',$language)}</button></div></div>
    <p class="private-warning">{tr('Private review area. Submitted content may contain personal or harmful information.',$language)}</p>
    {#if queue.submissions.length}<label class="mobile-submission-choice">{tr('Review submission',$language)}<select aria-label={tr('Review submission',$language)} bind:this={mobileChooser} value={reviewOpened?selectedId:''} disabled={busy} onchange={event=>{const row=queue?.submissions.find(item=>item.submission_id===event.currentTarget.value);if(row)void choose(row);}}><option value="" disabled>{tr('Review submission',$language)}</option>{#each queue.submissions as row}<option value={row.submission_id}>{tr(kinds[row.kind]||row.kind,$language)} · {title(row)} · {row.public_username||tr('Anonymous',$language)}</option>{/each}</select></label>{/if}
    {#if queue.submissions.length}
      <nav class="submission-list" bind:this={queueList} aria-label={tr('Submissions to review',$language)}>
        {#each queue.submissions as row (row.submission_id)}
          <button class="submission-row" class:active={selectedId===row.submission_id} aria-current={selectedId===row.submission_id?'true':undefined} disabled={busy} onclick={()=>void choose(row)}>
            <strong>{title(row)}</strong>
            <span class="row-author"><bdi>{row.public_username||tr('Anonymous',$language)}</bdi> {#if row.author_role==='moderator'}<ModeratorBadge />{/if}</span>
            {#if row.description}<span class="row-excerpt">{row.description}</span>{/if}
            <span class="row-meta">{tr(kinds[row.kind]||row.kind,$language)}{#if row.country_code} · {countryName(row.country_code)}{/if} · {date(row.created_at)}</span>
            <span class="row-state">
              <small>{tr(states[row.status]||row.status,$language)}</small>
              {#if row.kind==='report'&&row.report_reason==='privacy'&&!['resolved','rejected','removed','restricted'].includes(row.status)}<small class="privacy-priority">{tr('Unresolved privacy report',$language)}</small>{/if}
            </span>
          </button>
        {/each}
      </nav>
    {/if}
      <div class="queue-tools">
        <button type="button" class="text-tool" disabled={busy} onclick={()=>void loadQueue()}>{tr('Refresh queue',$language)}</button>
        <button type="button" class="text-tool" aria-expanded={healthOpened} onclick={()=>healthOpened=!healthOpened}>{tr('Operations health',$language)}</button>
      </div>
    </div>
    <div hidden={composerOpened||reviewOpened}>
      {#if healthOpened}<OperationsHealth {token} />{/if}
      {#if !queue.submissions.length}<section class="no-selection"><h2>{tr('Your queue is clear',$language)}</h2><p>{tr('There are no submissions in this view.',$language)}</p></section>{/if}
    </div>
    <div class="review-layout" bind:this={reviewHost} hidden={composerOpened||!reviewOpened}>
      <div class="review-navigation">
        <button type="button" class="back-to-queue" disabled={busy} onclick={()=>void backToQueue()}><span aria-hidden="true">←</span> {tr('Review submissions',$language)}</button>
        <button type="button" class="text-tool" disabled={busy} onclick={()=>void loadQueue()}>{tr('Refresh queue',$language)}</button>
      </div>
      <p class="private-warning">{tr('Private review area. Submitted content may contain personal or harmful information.',$language)}</p>
      {#if selected}{#key `${selected.submission_id}:${queueRevision}`}<article class="review-detail" bind:this={detailHost} tabindex="-1" aria-labelledby="submission-title">
        <header class="submission-heading"><p class="eyebrow">{tr(kinds[selected.kind]||selected.kind,$language)} · {tr(states[selected.status]||selected.status,$language)}</p><h2 id="submission-title">{title(selected)}</h2>{#if selected.status==='published'&&selected.published_contribution_id&&selected.kind!=='reply'}<a href={`#/community/contributions/${selected.parent_contribution_id||selected.published_contribution_id}`} target="_blank" rel="noreferrer">{tr('Open published contribution',$language)} ↗</a>{/if}</header>
        {#if terminal(selected)}<p class="terminal-note">{tr('The submitted content has been deleted. It cannot be edited or published again.',$language)}</p>
        {:else}
          {#if selected.kind!=='report'}<OperatorSubmissionContext row={selected} />{/if}{#if selected.kind==='report'&&selected.report_reason==='privacy'&&!['resolved','rejected','removed','restricted'].includes(selected.status)}<p class="privacy-priority">{tr('Unresolved privacy report',$language)}</p>{/if}{#if selected.expiry_warning}<p class="expiry-warning" role="status">{tr('Review soon: original private content expires on',$language)} {selected.private_payload_expires_at?.slice(0,10)}.</p>{/if}<SubmittedVersion row={selected} />
          {#if selected.status==='published'&&['facility','evidence','general'].includes(selected.kind)&&selected.published_contribution_id}<ThreadControls row={selected} {token} onchanged={(closed,reviewToken)=>{if(queue)queue={...queue,submissions:queue.submissions.map(row=>row.submission_id===selected.submission_id?{...row,replies_closed:closed,review_token:reviewToken}:row)};historyRevision+=1;}} onbusychange={value=>working=value} />{/if}
          {#if selected.kind==='report'}<ReportReview row={selected} {token} onchanged={action=>void reportChanged(action,selected.submission_id)} onbusychange={value=>working=value} />{:else if publicAllowed(selected)}
            {#if selected.author_role==='moderator'&&!queue.operator.posting_enabled}<section class="private-review"><h3>{tr('Moderator contribution',$language)}</h3><p>{tr('This contribution was authored by a project moderator. A credential with moderator posting access is required to edit or publish it. You can still read the original and use the protective actions below.',$language)}</p></section>{:else}<PublicationReview row={selected} {token} edit={edits[selected.submission_id]!} onpublished={()=>void published(selected.submission_id)} onreload={()=>void reloadLatest(selected.submission_id)} onbusychange={value=>working=value} />{/if}
          {:else}<section class="private-review"><h3>{tr('Review privately',$language)}</h3><p>{tr(['facility','evidence','general','reply'].includes(selected.kind)?'The contributor did not agree to a public post. Keep this submission private.':'This is a private report. Reviewing it does not publish a post or change the facility record.',$language)}</p>{#if selected.status!=='screened'&&selected.status!=='published'}<button class="primary" disabled={busy||edits[selected.submission_id]?.conflict} onclick={()=>void decide(selected,'screen')}>{tr('Mark as reviewed',$language)}</button>{:else}<p>{tr('This report has been marked as reviewed.',$language)}</p>{/if}</section>{/if}
          {#if edits[selected.submission_id]?.conflict&&!publicAllowed(selected)}<div class="error" role="alert"><p>{tr('Refresh and reload the latest review before making another decision. Reloading discards this draft and its checks.',$language)}</p><button type="button" disabled={busy} onclick={()=>void reloadLatest(selected.submission_id)}>{tr('Reload latest review',$language)}</button></div>{/if}
          <details class="other-actions"><summary>{tr('Other decisions',$language)}</summary><div class="decision-option"><div><strong>{tr('Keep for later',$language)}</strong><p>{tr(selected.status==='published'?'Hide this post and its replies while you review it again. The content is kept.':'Leave this submission waiting for a later review. It will not be public.',$language)}</p></div><button disabled={busy||edits[selected.submission_id]?.conflict} onclick={()=>void decide(selected,'hold')}>{tr('Keep for later',$language)}</button></div><div class="decision-option"><div><strong>{tr('Decline',$language)}</strong><p>{tr(selected.status==='published'?'Take this post and its replies out of public view. The private submission is kept and can be reconsidered.':'Do not publish this submission. Keep it in the declined list so it can be reconsidered.',$language)}</p></div><button disabled={busy||edits[selected.submission_id]?.conflict} onclick={()=>void decide(selected,'reject')}>{tr('Decline',$language)}</button></div>
          {#if selected.email_reply_available}<div class="decision-option"><div><strong>{tr('Email contributor',$language)}</strong><p>{tr('Ask a question or send an update privately. This is not a public reply.',$language)}</p></div><button disabled={busy} aria-expanded={emailOpen} onclick={()=>emailOpen=!emailOpen}>{tr('Email contributor',$language)}</button></div>{#if emailOpen}<form class="email-form" onsubmit={event=>void sendEmail(event,selected)}><label>{tr('Message to contributor',$language)}<textarea rows="4" maxlength="2000" required disabled={busy} bind:value={emailMessage} oninput={()=>emailRequest=''}></textarea></label><button class="primary" type="submit" disabled={busy}>{tr('Send email',$language)}</button></form>{/if}{/if}<DecisionHistory submissionId={selected.submission_id} {token} revision={historyRevision} bind:opened={historyOpened} /></details>
          {#if selected.status==='screened'&&!['privacy_removal','reply','bug','report'].includes(selected.kind)}<details class="advanced"><summary>{tr('Advanced tools',$language)}</summary><h3>{tr('Link to an existing community release record',$language)}</h3><p>{tr('Only use this for a record already in a screened community release. This does not publish the submitted text or approve a curated facility.',$language)}</p><form onsubmit={event=>void linkCommunity(event,selected)}><label>{tr('Existing source-record ID',$language)}<input name="community_record_id" maxlength="36" required disabled={busy} /></label><label>{tr('Community release ID',$language)}<input name="release_id" maxlength="160" required disabled={busy} /></label><button disabled={busy||edits[selected.submission_id]?.conflict}>{tr('Record link',$language)}</button></form></details>{/if}
        {/if}
        {#if terminal(selected)}<DecisionHistory submissionId={selected.submission_id} {token} revision={historyRevision} bind:opened={historyOpened} />{/if}
        {#if selected.status!=='removed'}<div class="more-actions-entry"><button type="button" disabled={busy} aria-expanded={moreActions} aria-controls="more-submission-actions" onclick={()=>moreActions=!moreActions}>{tr('More actions',$language)} <span aria-hidden="true">{moreActions?'▴':'▾'}</span></button></div>{#if moreActions}<section id="more-submission-actions" class="delete-area"><h3>{tr('Delete submission',$language)}</h3><p>{tr(selected.kind==='reply'?'Permanently erase this reply, its private information and its tracking link. The parent topic and other replies stay.':['facility','evidence','general'].includes(selected.kind)?'Permanently erase this submission, its public post, all replies, private information and tracking links.':'Permanently erase this private submission, contact information and tracking link.',$language)}</p><p>{tr('This cannot be undone. Deleting a submission does not remove its target facility from the database.',$language)}</p>{#if !confirmDelete}<button class="danger" bind:this={deleteEntry} disabled={busy} onclick={()=>void openDeleteConfirmation()}>{tr('Delete submission…',$language)}</button>{:else}<div class="delete-confirmation" bind:this={deleteConfirmation} tabindex="-1" role="alertdialog" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-copy"><h4 id="delete-confirm-title">{tr('Permanently delete this submission?',$language)}</h4><p id="delete-confirm-copy">{tr('The content and tracking access described above will be erased. This cannot be undone.',$language)}</p><label>{tr('Reason',$language)}<select bind:value={deleteReason} disabled={busy}><option value="privacy">{tr('Privacy or personal information',$language)}</option><option value="abuse">{tr('Abuse or harmful content',$language)}</option><option value="duplicate">{tr('Duplicate submission',$language)}</option><option value="out_of_scope">{tr('Outside the project scope',$language)}</option><option value="other">{tr('Other',$language)}</option></select></label><div class="confirmation-actions"><button disabled={busy} onclick={()=>void cancelDeleteConfirmation()}>{tr('Cancel',$language)}</button><button class="danger" disabled={busy} onclick={()=>void decide(selected,'remove')}>{tr('Delete permanently',$language)}</button></div></div>{/if}</section>{/if}{/if}
      </article>{/key}{/if}
    </div>
  {/if}
  {#if error&&(!failedRequest||!queue)}<p role="alert" class="error">{tr(error,$language)}</p>{/if}
</section>
<style>
  .operator-panel {
    width: min(calc(100% - 3rem), 63.25rem);
    margin-inline: auto;
    padding: clamp(1.5rem, 4vw, 3rem) 0 2.5rem;
    color: var(--ink);
    font: .875rem/1.5 var(--ui-font);
    overflow-wrap: anywhere;
  }

  h1 { margin: 0; font-size: clamp(1.85rem, 3.6vw, 2.65rem); font-weight: 680; line-height: 1.12; letter-spacing: -.04em; }
  h2 { margin: 0; font-size: clamp(1.15rem, 2.4vw, 1.55rem); font-weight: 670; line-height: 1.25; letter-spacing: -.025em; }
  h3, h4 { margin: 0 0 .4rem; font-size: .98rem; font-weight: 650; }
  p { margin: .4rem 0 .65rem; }
  a { color: var(--ink); text-underline-offset: .2em; }
  [hidden] { display: none !important; }

  .page-heading {
    display: flex;
    align-items: end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: .7rem 1.2rem;
    margin-bottom: 1.15rem;
  }

  .operator-identity { margin: .42rem 0 0; color: var(--ink-muted); font-size: .85rem; }
  .operator-identity strong { color: var(--ink); font-weight: 620; }
  .header-actions, .operator-workspace, .search-actions, .queue-pagination { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
  .header-actions { justify-content: flex-end; }
  .header-actions a { display: inline-flex; min-height: 2.75rem; align-items: center; padding-inline: .26rem; margin-inline-end: .25rem; }

  :is(button,input,select,textarea) {
    max-width: 100%;
    min-height: 2.75rem;
    border: 1px solid var(--line-strong);
    border-radius: .35rem;
    padding: .48rem .63rem;
    background: var(--panel);
    color: var(--ink);
    font: inherit;
  }

  :is(input,select,textarea) { width: 100%; min-width: 0; }
  button { font-size: .81rem; font-weight: 610; cursor: pointer; }
  button:hover { background: var(--panel-hover); }
  button:disabled { opacity: .55; cursor: default; }
  input, textarea { background: var(--page); }
  textarea { resize: vertical; }
  label { display: grid; gap: .3rem; min-width: 0; font-size: .79rem; color: var(--ink-secondary); }
  form { display: grid; gap: .75rem; }
  .primary, .operator-workspace button[aria-pressed=true] { background: var(--ink); color: var(--page); border-color: var(--ink); width: fit-content; }
  .primary:hover, .operator-workspace button[aria-pressed=true]:hover { background: var(--ink-secondary); }

  .token-form { max-width: 30rem; margin-top: 1rem; padding: clamp(.9rem, 2.6vw, 1.35rem); border: 1px solid var(--line); border-radius: .4rem; background: var(--panel); }
  .token-form p { color: var(--ink-muted); font-size: .82rem; margin: 0; }
  .operator-workspace { margin: .6rem 0 .9rem; }
  .queue-board { border: 1px solid var(--line); }
  .queue-toolbar {
    grid-template-columns: minmax(0,1fr) auto;
    align-items: end;
    gap: .4rem .7rem;
    border-bottom: 1px solid var(--line);
    padding: .74rem .9rem;
    background: var(--panel-hover);
  }
  .queue-search { display: flex; align-items: end; flex-wrap: wrap; gap: .42rem; min-width: 0; }
  .queue-search label { flex: 1 1 8.5rem; }
  .queue-results-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .45rem .8rem; padding: .55rem .9rem; }
  .queue-results-summary { min-width: 0; }
  .queue-results-summary p { margin: .15rem 0; font-size: .82rem; }
  .queue-results-summary span, .queue-results-summary .applied-scope { color: var(--ink-muted); font-size: .76rem; }
  .queue-results-summary strong, .queue-pagination span { font-variant-numeric: tabular-nums; }
  .queue-pagination span { padding-inline: .14rem; color: var(--ink-muted); font-size: .8rem; }
  .queue-loading { margin: .15rem 0; color: var(--ink-muted); font-size: .79rem; }
  .queue-load-error { width: 100%; padding: .68rem .8rem; border-inline-start: 2px solid var(--form-error); background: var(--panel); }
  .queue-load-error p { margin: .18rem 0 .45rem; }
  .private-warning { margin: 0; padding: .48rem .9rem; border-block: 1px solid var(--line); background: var(--page-sunken); color: var(--ink-secondary); font-size: .77rem; }

  .submission-list { display: block; min-width: 0; }
  .submission-row {
    display: grid;
    grid-template: "title status" auto "author status" auto "excerpt status" auto "meta status" auto / minmax(0, 1fr) auto;
    align-items: center;
    width: 100%;
    gap: .19rem 1rem;
    padding: .65rem .85rem;
    border: 0;
    border-bottom: 1px solid var(--line);
    border-inline-start: 3px solid transparent;
    border-radius: 0;
    background: var(--page);
    text-align: start;
    overflow-wrap: anywhere;
  }
  .submission-row:last-child { border-bottom: 0; }
  .submission-row.active { background: var(--panel-selected); border-inline-start-color: var(--ink-secondary); }
  .submission-row:not(:disabled):hover { background: var(--panel-hover); }
  .submission-row > strong { grid-area: title; margin: 0; font-size: .95rem; font-weight: 660; line-height: 1.3; }
  .row-author { grid-area: author; display: flex; align-items: center; flex-wrap: wrap; gap: .25rem .42rem; color: var(--ink-secondary); font-size: .8rem; font-weight: 550; }
  .row-excerpt {
    grid-area: excerpt;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    overflow: hidden;
    color: var(--ink-muted);
    font-size: .81rem;
    font-weight: 450;
  }
  .row-meta { grid-area: meta; color: var(--ink-muted); font-size: .74rem; font-weight: 500; }
  .row-state { grid-area: status; justify-self: end; display: grid; gap: .24rem; text-align: end; color: var(--ink-secondary); }
  .row-state small { font-size: .75rem; font-weight: 580; }
  .privacy-priority, .expiry-warning { color: var(--form-error); font-size: .8rem; }

  .mobile-submission-choice { display: none; }
  .review-layout { min-width: 0; margin-top: 1.25rem; }
  .review-detail { min-width: 0; padding: clamp(.8rem, 2.4vw, 1.4rem); border: 1px solid var(--line); border-radius: .4rem; background: var(--panel); scroll-margin-top: 1rem; }
  .review-detail:focus { outline: none; }
  .submission-heading { padding-bottom: .8rem; border-bottom: 1px solid var(--line); margin-bottom: .85rem; }
  .eyebrow { margin: 0 0 .27rem; color: var(--ink-muted); font-size: .8rem; }
  .submission-heading a { display: inline-flex; align-items: center; min-height: 2.75rem; font-size: .81rem; }
  .expiry-warning { border-inline-start: 2px solid currentColor; padding: .38rem .65rem; }
  summary { display: flex; align-items: center; min-height: 2.75rem; cursor: pointer; font-size: .82rem; text-decoration: underline; text-underline-offset: .2em; }

  .private-review, .other-actions, .advanced, .delete-area { margin-top: 1rem; padding-top: .8rem; border-top: 1px solid var(--line); }
  .private-review p, .decision-option p, .advanced p, .delete-area p { color: var(--ink-muted); font-size: .81rem; }
  .decision-option { display: flex; align-items: center; justify-content: space-between; gap: .65rem 1rem; padding: .6rem 0; }
  .decision-option + .decision-option { border-top: 1px solid var(--line); }
  .decision-option strong { font-size: .84rem; }
  .decision-option p { margin: .28rem 0 0; }
  .decision-option button { flex: none; }
  .email-form { margin: .55rem 0 .9rem; }
  .advanced form { margin: .7rem 0; }
  .advanced button { width: fit-content; }
  .more-actions-entry { margin: .75rem 0; }
  .more-actions-entry span { margin-inline-start: .45rem; }
  .delete-area h3, .danger { color: var(--form-error); }
  .danger { border-color: var(--form-error); }
  .delete-confirmation { border: 1px solid var(--form-error); border-radius: .35rem; padding: .85rem; margin: .7rem 0; }
  .confirmation-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .5rem; margin-top: .85rem; }

  .notice, .error { padding: .7rem .85rem; background: var(--panel); border-inline-start: 2px solid currentColor; }
  .error { color: var(--form-error); }
  .no-selection { padding: 1rem; border: 1px solid var(--line); border-radius: .4rem; background: var(--panel); }
  .no-selection p, .terminal-note { color: var(--ink-muted); }
  :is(button,a,input,select,textarea,summary):focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .submission-row:focus-visible { outline-offset: -3px; }

  @media (max-width: 48rem) {
    .operator-panel { width: calc(100% - 1.75rem); }
    .header-actions { justify-content: flex-start; }
    .submission-list { display: none; }
    .mobile-submission-choice { display: grid; margin-top: .85rem; }
    .review-layout { margin-top: .8rem; }
    :is(input,select,textarea) { font-size: 1rem; }
    .decision-option { align-items: flex-start; flex-direction: column; }
  }

  @media (max-width: 36rem) {
    .queue-toolbar { padding: .64rem; gap: .55rem; }
    .queue-results-row, .private-warning { padding-inline: .64rem; }
  }

  .queue-tools, .review-navigation { display: flex; align-items: center; flex-wrap: wrap; gap: .35rem .65rem; }
  .queue-tools { padding: .3rem .9rem; border-top: 1px solid var(--line); }
  .queue-tools button, .review-navigation .text-tool, .header-actions .text-tool { font-weight: 550; }
  .text-tool { background: transparent; border-color: transparent; color: var(--ink-secondary); }
  .text-tool:hover { background: var(--panel-hover); color: var(--ink); }
  .review-navigation { justify-content: space-between; margin-bottom: .55rem; }
  .back-to-queue { display: inline-flex; gap: .4rem; align-items: center; background: transparent; }
  .back-to-queue span { flex: none; }
  .queue-search { grid-column: 1; }
  .queue-filters { grid-column: 2; }
  .queue-filters > summary { padding: .3rem .64rem; border: 1px solid var(--line-strong); border-radius: .35rem; text-decoration: none; background: var(--panel); }
  .queue-filters > summary::after, .other-actions > summary::before {
    content: '';
    flex: none;
    width: .42rem;
    height: .42rem;
    border: solid currentColor;
    border-width: 0 1.5px 1.5px 0;
    transform: translateY(-.08rem) rotate(45deg);
  }
  .queue-filters > summary::after { margin-inline-start: .48rem; }
  .queue-filters[open] > summary::after, .other-actions[open] > summary::before { transform: translateY(.07rem) rotate(225deg); }
  .queue-filters[open] { grid-column: 1 / -1; }
  .queue-filters[open] > summary { width: fit-content; }
  .queue-filter-fields { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .55rem; margin-top: .65rem; }
  .other-actions > summary { width: fit-content; font-size: .86rem; }
  .other-actions[open] > summary { margin-bottom: .24rem; }
  .other-actions > summary::before { margin-inline-end: .48rem; }
  .review-layout { scroll-margin-top: 1rem; }
  @media (max-width: 36rem) {
    .queue-search { display: flex; gap: .42rem; }
    .queue-search label { flex-basis: 100%; }
    .queue-filter-fields { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .queue-filter-fields > label:last-child { grid-column: 1 / -1; }
    .queue-tools { padding-inline: .64rem; }
  }

</style>
