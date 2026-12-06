import { describe, expect, it, vi } from 'vitest';
import { CommunityError, communityCapabilities, createCommunityRepository, validateContributionDraft, type ContributionDraft } from '../../src/api/CommunityRepository';
import { normalizeClaimedPoint } from '../../src/map/claimedPoint';

const id = '18c6ef3a-28cd-4c8e-a9bb-3951f45f210d';
const accepted: ContributionDraft = { kind: 'facility', label: 'Synthetic demonstration facility', claimed_activity: 'unclassified', country_code: 'DK', source_url: 'https://example.test/source', consent: true };

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('community contribution repository', () => {
  it('can refresh a cached unavailable capability without changing the default cache contract', async () => {
    const fetcher = vi.fn(async () => response(fetcher.mock.calls.length === 1 ? {} : { enabled: true, types: ['facility', 'evidence', 'correction', 'duplicate', 'privacy_removal'] }, fetcher.mock.calls.length === 1 ? 404 : 200));
    vi.stubGlobal('fetch', fetcher);
    try {
      await expect(communityCapabilities()).resolves.toEqual({ enabled: false, types: [] });
      await expect(communityCapabilities()).resolves.toEqual({ enabled: false, types: [] });
      expect(fetcher).toHaveBeenCalledTimes(1);
      await expect(communityCapabilities(fetch, true)).resolves.toMatchObject({ enabled: true });
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
  });
  it('submits typed bug fields and reads them back through the private queue', async () => {
    const draft: ContributionDraft = { kind: 'bug', consent: true, description: 'Synthetic issue', expected_behavior: 'Synthetic expectation', reproduction_steps: 'Synthetic steps', page_url: 'https://example.test/page' };
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('/api/private/') ? response({ pending_count: 1, submissions: [{ ...draft, review_token:"a".repeat(64),publication_version:null,submission_id: id, status: 'received', created_at: '2026-10-19T00:00:00Z' }] }) : response({ submission_id: id, receipt_secret: 'synthetic-private-token', status: 'received' }, 201));
    const repository = createCommunityRepository(fetcher);
    await repository.submit(draft);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual(draft);
    const queue = await repository.queue('synthetic-operator-token');
    expect(queue.submissions[0]).toMatchObject({ kind: 'bug', description: draft.description, expected_behavior: draft.expected_behavior, reproduction_steps: draft.reproduction_steps, page_url: draft.page_url });
    expect(() => validateContributionDraft({ ...draft, reproduction_steps: '' })).toThrow();
    expect(() => validateContributionDraft({ ...draft, page_url: 'https://user:secret@example.test' })).toThrow();
  });
  it('uses the lightweight runtime capability without treating a disabled route as an error', async () => {
    const enabled = await communityCapabilities(async () => response({ enabled: true, types: ['facility', 'evidence', 'correction', 'duplicate', 'privacy_removal'] }));
    expect(enabled).toEqual({ enabled: true, types: ['facility', 'evidence', 'correction', 'duplicate', 'privacy_removal'] });
    await expect(communityCapabilities(async () => response({}, 404))).resolves.toEqual({ enabled: false, types: [] });
  });
  it('validates required structured claims and accepts an optional paired pin', () => {
    expect(() => validateContributionDraft(accepted)).not.toThrow();
    expect(() => validateContributionDraft({ ...accepted, claimed_latitude: 55.7, claimed_longitude: 12.5, claimed_precision: 'coarse' })).not.toThrow();
    expect(() => validateContributionDraft({ ...accepted, claimed_latitude: 55.7 })).toThrow(CommunityError);
    expect(() => validateContributionDraft({ ...accepted, source_url: 'https://user:pass@example.test/source' })).toThrow(CommunityError);
    expect(() => validateContributionDraft({ ...accepted, kind: 'duplicate', target_record_id: id, duplicate_record_id: id })).toThrow(CommunityError);
    expect(() => validateContributionDraft({ ...accepted, claimed_latitude: 55.7, location_input_method: 'manual_pin' })).toThrow(CommunityError);
    expect(() => validateContributionDraft({ ...accepted, claimed_latitude: 55.7, claimed_longitude: 12.5, location_input_method: 'manual_pin' })).not.toThrow();
  });

  it('accepts minimal facility claims and evidence with either a source or a description', () => {
    expect(() => validateContributionDraft({ kind: 'facility', label: 'Synthetic name only', consent: true })).toThrow('Choose a primary activity.');
    expect(() => validateContributionDraft({ kind: 'facility', label: 'Synthetic name', claimed_activity: 'unclassified', consent: true })).not.toThrow();
    expect(() => validateContributionDraft({ kind: 'evidence', target_record_id: id, description: 'Synthetic observation', consent: true })).not.toThrow();
    expect(() => validateContributionDraft({ kind: 'evidence', target_record_id: id, source_url: 'https://example.test/evidence', consent: true })).not.toThrow();
    expect(() => validateContributionDraft({ kind: 'evidence', target_record_id: id, consent: true })).toThrow(CommunityError);
  });

  it('keeps optional email exclusively in the submission body and drops it from receipt and status responses', async () => {
    const email = 'synthetic-followup@example.test';
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => response(String(input).endsWith('/status') ? { submission_id: id, status: 'received', contact_email: email } : { submission_id: id, receipt_secret: 'synthetic-private-receipt', status: 'received', contact_email: email }));
    const repository = createCommunityRepository(fetcher);
    expect(await repository.submit({ ...accepted, contact_email: email })).not.toHaveProperty('contact_email');
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body)).contact_email).toBe(email);
    expect(String(fetcher.mock.calls[0]![0])).not.toContain(email);
    expect(await repository.status(id, 'synthetic-private-receipt')).not.toHaveProperty('contact_email');
    expect(JSON.parse(String(fetcher.mock.calls[1]![1]?.body))).toEqual({ submission_id: id, receipt_secret: 'synthetic-private-receipt' });
    expect(String(fetcher.mock.calls[1]![0])).not.toContain(email);
    for (const contact_email of ['not-an-email', 'a@@example.test', 'has space@example.test', `${'a'.repeat(250)}@x.test`]) expect(() => validateContributionDraft({ ...accepted, contact_email })).toThrow('Enter a valid email address or leave it blank.');
  });

  it('maps the backend email validation message without echoing the submitted address', async () => {
    const repository = createCommunityRepository(async () => response({ error: { message: 'contact_email is invalid' } }, 400));
    await expect(repository.submit({ ...accepted, contact_email: 'synthetic@example.test' })).rejects.toThrow('Enter a valid email address or leave it blank.');
  });

  it('normalizes map-picked longitudes and rejects non-finite or out-of-range latitude', () => {
    expect(normalizeClaimedPoint(55.6761119, 190.1234567)).toEqual({ latitude: 55.676112, longitude: -169.876543 });
    expect(normalizeClaimedPoint(91, 12)).toBeNull();
    expect(normalizeClaimedPoint(Number.NaN, 12)).toBeNull();
  });

  it('posts a structured claim without logging it and displays only a validated one-time receipt', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response({ submission_id: id, receipt_secret: 'synthetic-once-only', status: 'received' }));
    const receipt = await createCommunityRepository(fetcher).submit(accepted);
    expect(receipt).toEqual({ submission_id: id, receipt_secret: 'synthetic-once-only', status: 'received' });
    expect(fetcher).toHaveBeenCalledOnce();
    const [, init] = fetcher.mock.calls[0]!;
    expect(init?.cache).toBe('no-store');
    expect(JSON.parse(String(init?.body))).toEqual(accepted);
    expect(JSON.stringify(init)).not.toContain('synthetic-once-only');
  });

  it('keeps receipt status in a POST body and never places it in a URL', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => response({ submission_id: id, status: 'held', public_record_url: `/api/v2/locations/${id}?profile=community&release_id=pilot-synthetic` }));
    const result = await createCommunityRepository(fetcher).status(id, 'synthetic-secret');
    expect(result).toEqual({ submission_id: id, status: 'held', public_record_url: `/api/v2/locations/${id}?profile=community&release_id=pilot-synthetic` });
    const [input, init] = fetcher.mock.calls[0]!;
    expect(String(input)).toBe('/api/community/status');
    expect(init?.method).toBe('POST');
    expect(init?.cache).toBe('no-store');
    expect(JSON.parse(String(init?.body))).toEqual({ submission_id: id, receipt_secret: 'synthetic-secret' });
  });

  it('requests an operator-only queue with a bounded limit and excludes private contact and receipt fields', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => response({
      pending_count: 1,
      submissions: [{ review_token:"a".repeat(64),publication_version:null,submission_id: id, kind: 'correction', status: 'received', created_at: '2026-10-01T12:00:00Z', target_record_id: id, description: 'Synthetic correction', location_text: null, claimed_latitude: null, claimed_longitude: null, claimed_precision: 'unknown', location_input_method: null, contact_email: 'private@example.test', receipt_secret_hash: 'never-return-this' }],
    }));
    const result = await createCommunityRepository(fetcher).queue('synthetic-operator-token', 200);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe('/api/private/community/submissions?limit=50');
    expect(result.submissions[0]).toMatchObject({ submission_id: id, description: 'Synthetic correction' });
    expect(result.submissions[0]).not.toHaveProperty('contact_email');
    expect(result.submissions[0]).not.toHaveProperty('receipt_secret_hash');
    expect(JSON.stringify(result)).not.toContain('private@example.test');
  });

  it('defaults the operator queue to pending and passes an explicit status filter', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => response({ pending_count: 1, submissions: [] }));
    const repository = createCommunityRepository(fetcher);
    await repository.queue('synthetic-operator-token');
    expect(String(fetcher.mock.calls[0]?.[0])).toBe('/api/private/community/submissions?limit=50');
    await repository.queue('synthetic-operator-token', 20, 'screened');
    expect(String(fetcher.mock.calls[1]?.[0])).toBe('/api/private/community/submissions?limit=20&status=screened');
  });

  it('accepts only same-origin, community-profile links with the requested release scope', async () => {
    const claim = { review_token:"a".repeat(64),publication_version:null,submission_id: id, kind: 'facility', record_id: id, release_id: 'pilot-synthetic', public_record_url: `/api/v2/locations/${id}?profile=community&release_id=pilot-synthetic`, origin: 'community-submitted', factual_review_status: 'unreviewed', project_approval: 'not-approved', warning: 'Unreviewed community claim — not verified by Until Every Cage.' };
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => response({ claims: [claim], claim_count: 1, warning: claim.warning }));
    const result = await createCommunityRepository(fetcher).claims('pilot-synthetic');
    expect(result.claims[0]?.public_record_url).toBe(claim.public_record_url);
    const badFetcher = vi.fn(async (_input: RequestInfo | URL) => response({ claims: [{ ...claim, public_record_url: `https://attacker.example/${id}?profile=community&release_id=pilot-synthetic` }], claim_count: 1, warning: claim.warning }));
    await expect(createCommunityRepository(badFetcher).claims('pilot-synthetic')).rejects.toMatchObject({ category: 'invalid' });
  });

  it('marks service requests no-store and turns error bodies into generic safe messages', async () => {
    const fetcher = vi.fn(async () => response({ error: 'Synthetic private server detail', address: 'Synthetic private value' }, 500));
    await expect(createCommunityRepository(fetcher).submit(accepted)).rejects.toMatchObject({ category: 'unavailable' });
    expect(fetcher.mock.calls[0]?.[1]?.cache).toBe('no-store');
  });

  it('maps allowlisted validation messages to useful guidance without echoing server text', async () => {
    const badRequest = vi.fn(async () => response({ error: { code: 'invalid_submission', message: 'facility requires a label' } }, 400));
    await expect(createCommunityRepository(badRequest).submit(accepted)).rejects.toMatchObject({ category: 'invalid', message: 'Add a facility name.' });

    for (const message of ['<script>synthetic-secret</script>', '__proto__', 'constructor']) {
      const malicious = vi.fn(async () => response({ error: { message } }, 422));
      const repository = createCommunityRepository(malicious);
      let caught: unknown;
      try { await repository.submit(accepted); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(CommunityError);
      expect((caught as Error).message).not.toContain(message);
    }
  });

  it('distinguishes capacity, missing receipts, service failures, and network errors', async () => {
    const atCapacity = createCommunityRepository(vi.fn(async () => response({}, 429)));
    await expect(atCapacity.submit(accepted)).rejects.toMatchObject({ category: 'unavailable', message: 'Submissions are temporarily at capacity. Please try again later.' });

    const missingReceipt = createCommunityRepository(vi.fn(async () => response({}, 404)));
    await expect(missingReceipt.status(id, 'synthetic-receipt')).rejects.toMatchObject({ category: 'invalid', message: 'No active submission matches that receipt. Check the values and try again.' });

    const serviceFailure = createCommunityRepository(vi.fn(async () => response({ error: { message: 'synthetic private detail' } }, 503)));
    await expect(serviceFailure.submit(accepted)).rejects.toMatchObject({ category: 'unavailable' });
    await expect(serviceFailure.submit(accepted)).rejects.not.toThrow('synthetic private detail');

    const networkFailure = createCommunityRepository(vi.fn(async () => { throw new Error('synthetic connection detail'); }));
    await expect(networkFailure.submit(accepted)).rejects.toMatchObject({ category: 'network' });
  });
});

it('uses the dedicated reply capability and validates text, parent and public permission', async () => {
  await expect(communityCapabilities(async()=>response({enabled:true,replies_enabled:true,types:['facility','evidence','correction','duplicate','privacy_removal']}))).resolves.toHaveProperty('repliesEnabled',true);
  const draft:ContributionDraft={kind:'reply',parent_contribution_id:id,description:'Synthetic reply',consent:true,publication_consent:true,public_username:'🌱'.repeat(40)};
  expect(()=>validateContributionDraft(draft)).not.toThrow();
  for(const change of [{parent_contribution_id:undefined},{parent_contribution_id:'bad'},{description:' '},{publication_consent:false},{description:'x'.repeat(2001)},{public_username:'x'.repeat(41)},{public_username:'name\ncontrol'}])expect(()=>validateContributionDraft({...draft,...change})).toThrow();
  const fetcher=vi.fn(async()=>response({submission_id:id,receipt_secret:'synthetic-secret',status:'received'},201));
  await createCommunityRepository(fetcher).submit(draft);
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual(draft);
});

describe('private operator queue tools and history',()=>{
  it('preserves named identity and sends bounded filters/cursors without credentials in URLs',async()=>{
    const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>response({pending_count:91,matching_count:55,next_cursor:'opaque-next-page',operator:{id:'moderator-primary',label:'Primary moderator',token:'never-return-this'},submissions:[]}));
    const controller=new AbortController();const result=await createCommunityRepository(fetcher).queue('synthetic-secret-token',20,'held',{kind:'reply',q:'  100%_name  ',sort:'newest',after:'opaque-query-bound-cursor',signal:controller.signal});
    const request=new URL(String(fetcher.mock.calls[0]?.[0]),'http://localhost');expect(request.searchParams.get('status')).toBe('held');expect(request.searchParams.get('kind')).toBe('reply');expect(request.searchParams.get('q')).toBe('100%_name');expect(request.searchParams.get('sort')).toBe('newest');expect(request.searchParams.get('after')).toBe('opaque-query-bound-cursor');expect(request.href).not.toContain('synthetic-secret-token');expect(fetcher.mock.calls[0]?.[1]?.signal).toBe(controller.signal);expect(result).toMatchObject({matching_count:55,pending_count:91,next_cursor:'opaque-next-page',operator:{id:'moderator-primary',label:'Primary moderator'}});expect(JSON.stringify(result)).not.toContain('never-return-this');
  });
  it('supports older queue metadata while rejecting malformed fields that are present',async()=>{
    const legacy=await createCommunityRepository(async()=>response({pending_count:0,submissions:[]})).queue('synthetic-token');expect(legacy).toMatchObject({matching_count:null,next_cursor:null,operator:{id:null,label:'Legacy operator'}});
    for(const extra of [{matching_count:-1},{matching_count:'4'},{next_cursor:5},{next_cursor:''},{operator:null},{operator:{id:undefined,label:'Primary'}},{operator:{id:'bad id',label:'Primary'}},{operator:{id:'primary',label:'x'.repeat(81)}}])await expect(createCommunityRepository(async()=>response({pending_count:0,submissions:[],...extra})).queue('synthetic-token')).rejects.toMatchObject({category:'invalid'});
  });
  it('parses bounded payload-free named, legacy and system history without inventing identities',async()=>{
    const event={event_id:id,action:'screen',reason_code:'eligible',actor_role:'operator',operator_id:'primary',operator_label:'Primary moderator',occurred_at:'2026-12-01T12:00:00Z'};
    const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>response({events:[{...event,claim:'never-render-private'},{...event,event_id:'550e8400-e29b-41d4-a716-446655440002',operator_id:null,operator_label:null},{...event,event_id:'550e8400-e29b-41d4-a716-446655440003',action:'expire',actor_role:'system',operator_id:null,operator_label:null},{...event,event_id:'550e8400-e29b-41d4-a716-446655440004',action:'withdraw_contribution'}],next_cursor:'older-history'}));
    const result=await createCommunityRepository(fetcher).history('synthetic-token',id,{before:'opaque-history',limit:200});expect(result.events).toHaveLength(4);expect(result.events[3]?.action).toBe('withdraw_contribution');expect(result.events[1]?.operator_label).toBeNull();expect(result.events[2]?.actor_role).toBe('system');expect(JSON.stringify(result)).not.toContain('never-render-private');expect(String(fetcher.mock.calls[0]?.[0])).toBe(`/api/private/community/submissions/${id}/history?limit=50&before=opaque-history`);expect(fetcher.mock.calls[0]?.[1]?.cache).toBe('no-store');
  });
  it('rejects malformed history rather than treating it as an empty audit trail',async()=>{
    const event={event_id:id,action:'screen',reason_code:'eligible',actor_role:'operator',operator_id:null,operator_label:null,occurred_at:'2026-12-01T12:00:00Z'};
    for(const body of [{events:[{...event,event_id:'bad'}],next_cursor:null},{events:[{...event,occurred_at:'not-a-date'}],next_cursor:null},{events:[{...event,actor_role:'visitor'}],next_cursor:null},{events:[{...event,operator_label:123}],next_cursor:null},{events:[event],next_cursor:44}])await expect(createCommunityRepository(async()=>response(body)).history('synthetic-token',id)).rejects.toMatchObject({category:'invalid'});
  });
});
