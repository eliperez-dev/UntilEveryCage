import { describe, expect, it, vi } from 'vitest';
import { createCommunityRepository, parseAuthorRole } from '../../src/api/CommunityRepository';
import { createReviewedContributionsRepository } from '../../src/api/ReviewedContributionsRepository';

const id='550e8400-e29b-41d4-a716-446655440099',token='a'.repeat(64);
const response=(body:unknown)=>new Response(JSON.stringify(body));
const post={contribution_id:id,kind:'general',parent_contribution_id:null,public_username:'Project moderator',reply_count:0,replies_closed:false,version:1,title:'Synthetic project note',body:'A synthetic message',source_urls:[],observed_on:null,review_outcome:'not_applicable',review_summary:'Synthetic content review',reviewer_role:'project_reviewer',reviewed_at:'2026-12-01T00:00:00Z',published_at:'2026-12-01T00:00:00Z',facility_id:null,facility_name:null,country_code:null,locality:null,release_id:null,origin:'community-submitted',publication_status:'moderator-approved',factual_review_status:'not-applicable',dataset_approval:'separate'};

describe('moderator authorship',()=>{
  it('never infers moderator authority from the displayed name or approval status',async()=>{
    expect(parseAuthorRole(undefined)).toBe('community');
    expect(await createReviewedContributionsRepository(async()=>response(post)).detail(id)).toMatchObject({public_username:'Project moderator',author_role:'community'});
    expect(await createReviewedContributionsRepository(async()=>response({...post,author_role:'moderator'})).detail(id)).toHaveProperty('author_role','moderator');
    for(const value of ['verified','admin',true,null])await expect(createReviewedContributionsRepository(async()=>response({...post,author_role:value})).detail(id)).rejects.toThrow('author role');
  });
  it('requires explicit valid posting capability and a configured public identity',async()=>{
    const queue=(operator:unknown)=>createCommunityRepository(async()=>response({submissions:[],pending_count:0,next_cursor:null,operator})).queue('synthetic-token');
    expect((await queue({id:'reviewer',label:'Project moderator'})).operator.posting_enabled).toBe(false);
    expect((await queue({id:'reviewer',label:'Private reviewer alias',posting_enabled:true,public_name:'Project team'})).operator).toMatchObject({posting_enabled:true,public_name:'Project team'});
    await expect(queue({id:'reviewer',label:'Project moderator',posting_enabled:true,public_name:null})).rejects.toThrow();
    await expect(queue({id:null,label:'Legacy moderator',posting_enabled:true,public_name:'Project team'})).rejects.toThrow();
    await expect(queue({id:'reviewer',label:'Project moderator',posting_enabled:'true',public_name:'Project team'})).rejects.toThrow();
  });
  it('posts staff drafts only to the authenticated endpoint and returns no public receipt',async()=>{
    const fetcher=vi.fn(async()=>response({submission_id:id,status:'received',review_token:token}));
    const draft={kind:'general' as const,title:'Synthetic note',description:'Synthetic message',public_username:'Project team',consent:true as const,publication_consent:true};
    const result=await createCommunityRepository(fetcher).createModeratorDraft('synthetic-operator-token',id,draft);
    expect(result).toEqual({submission_id:id,status:'received',review_token:token});
    expect(result).not.toHaveProperty('receipt_secret');
    const [path,init]=fetcher.mock.calls[0]!;
    expect(path).toBe('/api/private/community/posts');
    expect(init).toMatchObject({method:'POST',headers:{Authorization:'Bearer synthetic-operator-token'}});
    expect(JSON.parse(String(init!.body))).toEqual({request_id:id,submission:draft});
    expect(String(init!.body)).not.toContain('synthetic-operator-token');
    expect(String(init!.body)).not.toContain('author_role');
  });
});
