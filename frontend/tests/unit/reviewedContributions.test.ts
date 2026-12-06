import { describe, expect, it, vi } from 'vitest';
import { createReviewedContributionsRepository, validatePublication } from '../../src/api/ReviewedContributionsRepository';
import { parseRoute, serializeRoute } from '../../src/app/routeState';
import { buildIntakePayload, emptyIntakeDraft, validateIntakeDraft } from '../../src/app/contributions/contributionForm';

const id = '550e8400-e29b-41d4-a716-446655440000';
const post = { contribution_id:id, version:1, title:'Synthetic report', body:'Synthetic explanation', source_urls:['https://example.test/report'], observed_on:null,
  review_outcome:'inconclusive', review_summary:'Synthetic scope', reviewer_role:'project_reviewer', reviewed_at:'2026-12-01T00:00:00Z', published_at:'2026-12-02T00:00:00Z',
  facility_id:id, facility_name:'Synthetic facility', country_code:'DK', locality:'Synthetic locality', release_id:'synthetic-release', origin:'community-submitted',
  publication_status:'moderator-approved', factual_review_status:'project-reviewed', dataset_approval:'separate' };
const response = (body: unknown) => new Response(JSON.stringify(body));
describe('reviewed contributions', () => {
  it('keeps the community hub, shareable contributions and private intake routes distinct', () => {
    expect(parseRoute('#/community')).toMatchObject({kind:'community',page:'hub'});
    const route = {kind:'community' as const,page:'contribution-detail' as const,contributionId:id,returnMapHref:'#/map?release_id=synthetic-release'};
    expect(parseRoute(serializeRoute(route))).toEqual(route);
    expect(parseRoute('#/community/contributions/not-an-id').kind).toBe('not-found');
    expect(parseRoute('#/contribute/evidence')).toMatchObject({page:'form',formKind:'evidence'});
    expect(parseRoute('#/community/unreviewed')).toMatchObject({page:'claims'});
  });
  it('does not infer public permission and validates public titles and explanations', () => {
    const draft = {...emptyIntakeDraft(),targetReference:id,consent:true,description:'Synthetic explanation',privateNote:'Synthetic private note'};
    expect(buildIntakePayload('evidence',draft)).not.toHaveProperty('publication_consent');
    expect(validateIntakeDraft('evidence',{...draft,publicationConsent:true})).toHaveProperty('title');
    expect(buildIntakePayload('evidence',{...draft,title:'Synthetic report',publicationConsent:true,additionalSources:'https://example.test/one\nhttps://example.test/two'})).toMatchObject({publication_consent:true,title:'Synthetic report',private_note:'Synthetic private note',source_urls:['https://example.test/one','https://example.test/two']});
    expect(validateIntakeDraft('evidence',{...draft,additionalSources:'javascript:alert(1)'})).toHaveProperty('additionalSources');
  });
  it('binds feed requests to facility/release and uses no persistent cache', async () => {
    const fetcher = vi.fn(async () => response({contributions:[post],next_cursor:null}));
    const repository = createReviewedContributionsRepository(fetcher);
    const result = await repository.list({facilityId:id,releaseId:'synthetic-release',country:'DK'});
    expect(result.contributions[0]).toMatchObject({contribution_id:id,dataset_approval:'separate'});
    expect(fetcher.mock.calls[0]?.[0]).toContain(`facility_id=${id}`);
    expect(fetcher.mock.calls[0]?.[0]).toContain('release_id=synthetic-release');
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({cache:'no-store'});
  });
  it.each([{...post,publication_status:'pending'},{...post,source_urls:['javascript:alert(1)']},{...post,reviewer_role:'unknown'},{...post,contribution_id:'bad'}])('rejects unsafe or unapproved public content', async value => {
    const repository = createReviewedContributionsRepository(async () => response(value));
    await expect(repository.detail(id)).rejects.toThrow();
  });
  it('requires a recorded factual review outcome and safe sources before publishing', () => {
    expect(() => validatePublication({title:'Synthetic',body:'Synthetic',source_urls:['https://user:secret@example.test'],review_outcome:'corroborated',review_summary:'Synthetic'})).toThrow();
    expect(() => validatePublication({title:'Synthetic',body:'Synthetic',source_urls:[],review_outcome:'corroborated',review_summary:''})).toThrow();
  });
});
