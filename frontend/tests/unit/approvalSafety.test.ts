import {describe,it,expect,vi} from 'vitest';
import {createCommunityRepository} from '../../src/api/CommunityRepository';
import {createReviewedContributionsRepository,type ApprovalRequest} from '../../src/api/ReviewedContributionsRepository';
import {operatorReviewDraft} from '../../src/app/contributions/operatorReviewDraft';
const id='550e8400-e29b-41d4-a716-446655440301',token='a'.repeat(64),next='b'.repeat(64);
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const row={submission_id:id,kind:'facility' as const,status:'held' as const,created_at:'2026-12-06T12:00:00Z',review_token:token,publication_version:2,description:'PRIVATE RAW',publication_consent:true as const,published_contribution_id:id};
const projection={contribution_id:id,version:2,title:'Approved title',body:'Redacted body',source_urls:['https://example.test/approved'],observed_on:'2026-12-01',public_username:'Public author',facility_name:'Public facility',country_code:'DK',locality:'Public locality'};
const approval:ApprovalRequest={title:'Approved title',body:'Redacted body',source_urls:[],review_outcome:'inconclusive',review_summary:'Scoped review',request_id:id,expected_review_token:token,privacy_checked:true,public_posting_approved:true};
describe('review preconditions and atomic approval contracts',()=>{
 it('requires queue revisions and distinguishes retained approved versions from publication status',async()=>{
  const draft=operatorReviewDraft(row);expect(draft).toMatchObject({wasPublished:true,currentVersionLoaded:false,baseToken:token,attempt:null});
  const queue=async(value:unknown)=>createCommunityRepository(async()=>response({pending_count:1,submissions:[value]})).queue('synthetic-token');
  await expect(queue(row)).resolves.toMatchObject({submissions:[{review_token:token,publication_version:2}]});
  for(const changed of [{review_token:undefined},{review_token:'A'.repeat(64)},{review_token:'short'},{publication_version:undefined},{publication_version:0},{publication_version:1.5},{reported_submission_id:id,reported_review_token:undefined}])await expect(queue({...row,...changed})).rejects.toMatchObject({category:'invalid'});
 });
 it('loads only a validated private approved projection using authenticated no-store requests',async()=>{
  const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>response({submission_id:id,status:'held',review_token:token,publication:{...projection,private_note:'never return',contact_email:'private@example.test'}}));
  const result=await createReviewedContributionsRepository(fetcher).publication('synthetic-token',id);
  expect(result.publication).toEqual(projection);expect(String(fetcher.mock.calls[0]?.[0])).toBe(`/api/private/community/submissions/${id}/publication`);expect(fetcher.mock.calls[0]?.[1]).toMatchObject({cache:'no-store',headers:{Authorization:'Bearer synthetic-token'}});
  for(const publication of [undefined,{...projection,body:null},{...projection,source_urls:['javascript:alert(1)']},{...projection,public_username:undefined},{...projection,version:0},{...projection,country_code:'xx'}])await expect(createReviewedContributionsRepository(async()=>response({submission_id:id,status:'held',review_token:token,publication})).publication('synthetic-token',id)).rejects.toMatchObject({category:'invalid'});
 });
 it('sends one atomic approval body with immutable request and review preconditions',async()=>{
  const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>response({contribution_id:id,version:3,review_token:next}));
  const repository=createReviewedContributionsRepository(fetcher);await expect(repository.publish('synthetic-token',id,approval)).resolves.toMatchObject({version:3,review_token:next});
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual(approval);expect(fetcher).toHaveBeenCalledTimes(1);
  for(const change of [{expected_review_token:undefined},{request_id:'bad'},{privacy_checked:false},{public_posting_approved:false}])await expect(repository.publish('synthetic-token',id,{...approval,...change} as ApprovalRequest)).rejects.toMatchObject({category:'invalid'});
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('distinguishes review conflicts, request conflicts and missing checks without exposing server detail',async()=>{
  for(const [status,code,category] of [[409,'community_review_conflict','conflict'],[409,'community_request_conflict','request-conflict'],[428,'community_review_required','review-required']] as const){
   const fetcher=async()=>response({error:{code,message:'PRIVATE server detail'}},status);
   await expect(createReviewedContributionsRepository(fetcher).publish('synthetic-token',id,approval)).rejects.toMatchObject({category});
   await expect(createCommunityRepository(fetcher).disposition('synthetic-token',id,{action:'hold',reason_code:'other',expected_review_token:token})).rejects.toMatchObject({category});
  }
 });
 it('requires ordinary decision and thread tokens while allowing protective removal',async()=>{
  const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>response({submission_id:id,status:'held',review_token:next}));const repository=createCommunityRepository(fetcher);
  expect(()=>repository.disposition('synthetic-token',id,{action:'hold',reason_code:'other'})).toThrow();
  await repository.disposition('synthetic-token',id,{action:'hold',reason_code:'other',expected_review_token:token});expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).expected_review_token).toBe(token);
  await repository.disposition('synthetic-token',id,{action:'remove',reason_code:'privacy'});
  await expect(createCommunityRepository(async()=>response({submission_id:id,status:'held'})).disposition('synthetic-token',id,{action:'hold',reason_code:'other',expected_review_token:token})).rejects.toMatchObject({category:'invalid'});
  await expect(repository.thread('synthetic-token',id,true,'invalid')).rejects.toMatchObject({category:'invalid'});
 });
});
