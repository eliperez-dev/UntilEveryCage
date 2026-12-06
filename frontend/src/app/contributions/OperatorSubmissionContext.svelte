<script lang="ts">
  import type {ReviewRow} from '../../api/CommunityRepository';
  import {createReviewedContributionsRepository,type PublishedContribution} from '../../api/ReviewedContributionsRepository';
  import {LocalLocationRepository} from '../../api/LocalLocationRepository';
  import {recordNamePresentation} from '../../features/locations/recordNamePresentation';
  import {language,tr} from '../language';
  let {row}:{row:ReviewRow}=$props();
  let label=$state(''),description=$state(''),href=$state(''),loading=$state(false),unavailable=$state(false);
  const posts=createReviewedContributionsRepository(),locations=new LocalLocationRepository();
  $effect(()=>{const parent=row.parent_contribution_id,target=row.target_record_id,kind=row.kind;const controller=new AbortController();label='';description='';unavailable=false;loading=!!(parent||target);href=parent?`#/community/contributions/${parent}`:target?`#/records/${target}`:'';
    if(parent&&kind==='reply')void posts.detail(parent,controller.signal).then((post:PublishedContribution)=>{if(!controller.signal.aborted){label=post.title;description=`${post.public_username||tr('Anonymous',$language)} · ${post.body}`;}}).catch(()=>{if(!controller.signal.aborted)unavailable=true;}).finally(()=>{if(!controller.signal.aborted)loading=false;});
    else if(target)void locations.detail(target,'official',controller.signal).then(result=>{if(!controller.signal.aborted){label=recordNamePresentation(result.location,value=>tr(value,$language));description=[result.location.region,result.location.countryCode].filter(Boolean).join(' · ');href=`#/records/${target}?profile=official&release_id=${encodeURIComponent(result.releaseId)}`;}}).catch(()=>{if(!controller.signal.aborted)unavailable=true;}).finally(()=>{if(!controller.signal.aborted)loading=false;});
    return()=>controller.abort();
  });
</script>
{#if href}<aside class="submission-relation" aria-label={tr(row.kind==='reply'?'Parent thread':'Related facility',$language)}><span>{tr(row.kind==='reply'?'Reply to':'Evidence for',$language)}</span><a {href} target="_blank" rel="noreferrer">{label||tr(loading?'Loading details…':row.kind==='reply'?'Open parent thread':'Open related facility',$language)} ↗</a>{#if description}<p>{description}</p>{:else if unavailable}<p>{tr('Public details are unavailable. You can still open the link.',$language)}</p>{/if}</aside>{/if}
<style>
 .submission-relation { display:grid; gap:.3rem; min-width:0; margin:.8rem 0; padding:.65rem .8rem; border-left:2px solid var(--line-strong); background:var(--page); }.submission-relation>span { color:var(--ink-muted); font-size:.6875rem; }.submission-relation>a { color:var(--ink); font-size:.8125rem; font-weight:500; text-underline-offset:.2em; overflow-wrap:anywhere; }.submission-relation>p { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; font-size:.75rem; color:var(--ink-muted); line-height:1.6; margin:0; overflow-wrap:anywhere; }a:focus-visible { outline:2px solid var(--focus); outline-offset:3px; }
</style>
