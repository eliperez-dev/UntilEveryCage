import type { ReviewRow } from '../../api/CommunityRepository';
import type { ApprovalRequest, ReviewOutcome } from '../../api/ReviewedContributionsRepository';

/** Page-memory only: never persist submitted or edited moderation content. */
export type OperatorReviewDraft = {
  title:string; body:string; facilityName:string; country:string; locality:string;
  username:string; sources:string; observed:string; outcome:ReviewOutcome; summary:string;
  baseToken:string; conflict:boolean; attempt:ApprovalRequest|null;
  currentVersionLoaded:boolean; currentVersionLoading:boolean; currentVersionError:string; editorOpen:boolean; privacyChecked:boolean; publicPostingApproved:boolean; wasPublished:boolean; preview:boolean; error:string;
};
export function operatorReviewDraft(row:ReviewRow):OperatorReviewDraft {
  return {
    title:row.kind==='reply'?'Reply':row.title??row.label??'', body:row.description??'',
    facilityName:row.label??'', country:row.country_code==='unknown'?'':row.country_code??'', locality:row.locality??'',
    username:row.public_username??'', sources:[...new Set([row.source_url,...(row.source_urls??[])].filter(Boolean))].join('\n'),
    baseToken:row.review_token,conflict:false,attempt:null,
    observed:row.observed_on??'', outcome:'inconclusive', summary:'',currentVersionLoaded:false,currentVersionLoading:false,currentVersionError:'',editorOpen:false,privacyChecked:false,publicPostingApproved:false,
    wasPublished:row.publication_version!==null||!!row.published_contribution_id,preview:false,error:'',
  };
}
