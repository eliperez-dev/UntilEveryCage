import { CommunityError, parseAuthorRole, reviewToken, reviewFailure, type AuthorRole, type ContributionStatus, type FetchLike } from './CommunityRepository';

export type ReviewOutcome = 'corroborated' | 'inconclusive' | 'disputed' | 'not_applicable';
export type PostKind = 'evidence' | 'facility' | 'general';
export type ContributionSort = 'newest' | 'oldest';
export type PublicationDraft = {
  title: string; body: string; source_urls: string[]; observed_on?: string;
  review_outcome: ReviewOutcome; review_summary: string; target_release_id?: string;
  facility_name?: string; country_code?: string; locality?: string; public_username?: string;
};
export type ApprovalRequest=PublicationDraft & {request_id:string;expected_review_token:string;privacy_checked:true;public_posting_approved:true};
export type ApprovedProjection={contribution_id:string;version:number;title:string;body:string;source_urls:string[];observed_on:string|null;public_username:string|null;facility_name:string|null;country_code:string|null;locality:string|null};
export type PublicationContext={submission_id:string;status:ContributionStatus;review_token:string;publication:ApprovedProjection|null};
function parseContext(value:unknown,submissionId:string):PublicationContext{
 const row=object(value);if(id(row.submission_id)!==submissionId||!['received','held','screened','rejected','published'].includes(String(row.status)))throw invalid();
 let publication:ApprovedProjection|null=null;
 if(row.publication!==null){const post=object(row.publication);if(!Number.isSafeInteger(post.version)||Number(post.version)<1)throw invalid();
 const sources=post.source_urls;if(!Array.isArray(sources)||sources.length>8)throw invalid();
 const title=text(post.title,160),body=text(post.body,8000);validatePublication({title,body,source_urls:sources,review_outcome:'inconclusive',review_summary:'Projection validation'});
 const username=optionalText(post.public_username,160);if(username&&([...username].length>40||/[\u0000-\u001f\u007f]/.test(username)))throw invalid();
 const country=optionalText(post.country_code,2);if(country&&!/^[A-Z]{2}$/.test(country))throw invalid();
 publication={contribution_id:id(post.contribution_id),version:Number(post.version),title,body,source_urls:sources,observed_on:post.observed_on===null?null:date(post.observed_on),public_username:username,facility_name:optionalText(post.facility_name,160),country_code:country,locality:optionalText(post.locality,160)};}
 return{submission_id:submissionId,status:row.status as ContributionStatus,review_token:reviewToken(row.review_token),publication};
}
export type PublishedContribution = Omit<PublicationDraft, 'facility_name' | 'country_code' | 'locality' | 'public_username'> & {
  author_role?:AuthorRole; contribution_id: string; replies_closed:boolean; version: number; published_at: string; reviewed_at: string;
  reviewer_role: 'project_reviewer'; kind: PostKind | 'reply'; public_username: string | null; parent_contribution_id: string | null; reply_count: number; facility_id: string | null; facility_name: string | null;
  country_code: string | null; locality: string | null; release_id: string | null;
  origin: 'community-submitted'; publication_status: 'moderator-approved';
  factual_review_status: 'project-reviewed' | 'not-applicable'; dataset_approval: 'separate';
};
export type ContributionPage = { contributions: PublishedContribution[]; next_cursor: string | null; total_count?: number };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const outcomes = new Set(['corroborated', 'inconclusive', 'disputed', 'not_applicable']);
const invalid = () => new CommunityError('invalid', 'The contribution service returned an invalid response.');
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw invalid();
  return value;
}
function optionalText(value: unknown, max: number): string | null { return value === null || (typeof value === 'string' && !value.trim()) ? null : text(value, max); }
function id(value: unknown): string { const result = text(value, 36); if (!uuid.test(result)) throw invalid(); return result; }
function date(value: unknown): string { const result = text(value, 50); if (Number.isNaN(Date.parse(result))) throw invalid(); return result; }
export function validatePublication(value: PublicationDraft): void {
  text(value.title, 160); text(value.body, 8000); text(value.review_summary, 2000);
  if (!outcomes.has(value.review_outcome) || !Array.isArray(value.source_urls) || value.source_urls.length > 8) throw invalid();
  for (const source of value.source_urls) {
    try { const url = new URL(text(source, 2048)); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || /\s/.test(source)) throw invalid(); }
    catch { throw invalid(); }
  }
  if (value.observed_on) date(value.observed_on);
  if (value.public_username !== undefined && ([...value.public_username].length > 40 || /[\u0000-\u001f\u007f]/.test(value.public_username))) throw invalid();
  if (value.facility_name !== undefined) text(value.facility_name, 160);
  if (value.locality !== undefined) text(value.locality, 160);
  if (value.country_code !== undefined && !/^[A-Z]{2}$/.test(value.country_code)) throw invalid();
}
function parseContribution(value: unknown): PublishedContribution {
  const row = object(value);
  if (row.origin !== 'community-submitted' || row.publication_status !== 'moderator-approved'
    || !['project-reviewed','not-applicable'].includes(String(row.factual_review_status)) || row.dataset_approval !== 'separate'
    || row.reviewer_role !== 'project_reviewer' || !Number.isInteger(row.version) || Number(row.version) < 1) throw invalid();
  const draft: PublicationDraft = {
    title: text(row.title, 160), body: text(row.body, 8000), source_urls: row.source_urls as string[],
    ...(row.observed_on === null ? {} : { observed_on: date(row.observed_on) }),
    review_summary: text(row.review_summary, 2000), review_outcome: row.review_outcome as ReviewOutcome,
  };
  validatePublication(draft);
  if(row.replies_closed!==undefined&&typeof row.replies_closed!=='boolean')throw invalid();
  const kind = row.kind ?? 'evidence';
  if(kind==='general'&&(row.facility_id!==null||row.facility_name!==null||row.release_id!==null||row.locality!==null||row.observed_on!==null||row.review_outcome!=='not_applicable'||row.factual_review_status!=='not-applicable'))throw invalid();
  if(kind!=='general'&&(row.review_outcome==='not_applicable'||row.factual_review_status!=='project-reviewed'))throw invalid();
  if (!['evidence', 'facility', 'general', 'reply'].includes(String(kind)) || (kind === 'facility' && (row.facility_id !== null || row.release_id !== null || !row.facility_name))) throw invalid();
  if (kind === 'reply' && !row.parent_contribution_id) throw invalid();
  if (kind !== 'reply' && row.parent_contribution_id != null) throw invalid();
  if (kind === 'reply' && ((row.facility_id === null) !== (row.release_id === null))) throw invalid();
  const publicUsername = row.public_username == null || row.public_username === '' ? null : text(row.public_username, 160);
  if (publicUsername && ([...publicUsername].length > 40 || /[\u0000-\u001f\u007f]/.test(publicUsername))) throw invalid();
  const replyCount = row.reply_count ?? 0;
  if (!Number.isSafeInteger(replyCount) || Number(replyCount) < 0) throw invalid();
  return { ...draft, author_role:parseAuthorRole(row.author_role), replies_closed:row.replies_closed===true, public_username: publicUsername, parent_contribution_id: row.parent_contribution_id == null ? null : id(row.parent_contribution_id), reply_count: Number(replyCount), contribution_id: id(row.contribution_id), version: Number(row.version),
    published_at: date(row.published_at), reviewed_at: date(row.reviewed_at), reviewer_role: 'project_reviewer',
    kind: kind as PublishedContribution['kind'], facility_id: row.facility_id === null && kind !== 'evidence' ? null : id(row.facility_id), facility_name: optionalText(row.facility_name, 1000),
    country_code: optionalText(row.country_code, 2), locality: optionalText(row.locality, 1000),
    release_id: row.release_id === null && kind !== 'evidence' ? null : text(row.release_id, 160), origin: 'community-submitted', publication_status: 'moderator-approved',
    factual_review_status: kind === 'general' ? 'not-applicable' : 'project-reviewed', dataset_approval: 'separate' };
}
export function createReviewedContributionsRepository(fetcher: FetchLike = fetch) {
  async function request(path: string, init: RequestInit = {}): Promise<unknown> {
    let response:Response;try{response = await fetcher(path, { ...init, cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...init.headers } });}catch{throw new CommunityError('network','The service could not be reached. Your review is still here.');}
    const reviewError=await reviewFailure(response);if(reviewError)throw reviewError;
    if (!response.ok) throw new CommunityError(response.status === 400 ? 'invalid' : 'unavailable',
      response.status === 404 ? 'This contribution is unavailable.' : response.status === 400
        ? 'Check the public text, sources, review details, and submission eligibility.' : 'Contributions could not be loaded. Please try again.');
    return response.json();
  }
  return {
    async list(options: { facilityId?: string; releaseId?: string; country?: string; countries?: readonly string[]; types?: readonly PostKind[]; sort?: ContributionSort; before?: string; signal?: AbortSignal } = {}): Promise<ContributionPage> {
      const query = new URLSearchParams({ limit: '20', ...(options.facilityId ? { facility_id: options.facilityId } : {}),
        ...(options.releaseId ? { release_id: options.releaseId } : {}), ...(options.country ? { country: options.country } : {}),
        ...(options.countries?.length ? { countries: options.countries.join(',') } : {}), ...(options.types?.length ? { types: options.types.join(',') } : {}),
        ...(options.sort ? { sort: options.sort } : {}),
        ...(options.before ? { before: options.before } : {}) });
      const body = object(await request(`/api/community/contributions?${query}`, { signal: options.signal ?? null }));
      if (!Array.isArray(body.contributions) || body.contributions.length > 20 || (body.next_cursor !== null && typeof body.next_cursor !== 'string')) throw invalid();
      const total = body.total_count;
      if (total !== undefined && (typeof total !== 'number' || !Number.isSafeInteger(total) || total < body.contributions.length)) throw invalid();
      return { contributions: body.contributions.map(parseContribution), next_cursor: body.next_cursor as string | null,
        ...(total === undefined ? {} : { total_count: total }) };
    },
    async replies(rootId: string, options: { after?: string; signal?: AbortSignal } = {}): Promise<ContributionPage> {
      const query = new URLSearchParams({ limit: '20', ...(options.after ? { after: options.after } : {}) });
      const body = object(await request(`/api/community/contributions/${encodeURIComponent(id(rootId))}/replies?${query}`, {signal: options.signal ?? null}));
      if (!Array.isArray(body.contributions) || body.contributions.length > 20 || (body.next_cursor !== null && typeof body.next_cursor !== 'string')) throw invalid();
      const contributions = body.contributions.map(parseContribution);
      if (contributions.some(item => item.kind !== 'reply' || item.parent_contribution_id !== rootId)) throw invalid();
      return {contributions,next_cursor:body.next_cursor as string|null};
    },
    async detail(contributionId: string, signal?: AbortSignal) { return parseContribution(await request(`/api/community/contributions/${encodeURIComponent(id(contributionId))}`, { signal: signal ?? null })); },
    async publication(token:string,submissionId:string,signal?:AbortSignal):Promise<PublicationContext>{
      if(!token)throw new CommunityError('unauthorized','Enter the operator credential.');
      return parseContext(await request(`/api/private/community/submissions/${encodeURIComponent(id(submissionId))}/publication`,{headers:{Authorization:`Bearer ${token}`},signal:signal??null}),submissionId);
    },
    async publish(token: string, submissionId: string, draft: ApprovalRequest): Promise<{ contribution_id: string; version: number; review_token:string }> {
      if (!token) throw new CommunityError('unauthorized', 'Enter the operator credential.');
      validatePublication(draft);id(draft.request_id);reviewToken(draft.expected_review_token);if(draft.privacy_checked!==true||draft.public_posting_approved!==true)throw invalid();
      const row = object(await request(`/api/private/community/submissions/${encodeURIComponent(id(submissionId))}/publish`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(draft),
      }));
      if (!Number.isInteger(row.version) || Number(row.version) < 1) throw invalid();
      return { contribution_id: id(row.contribution_id), version: Number(row.version),review_token:reviewToken(row.review_token) };
    },
  };
}
export const contributionHref = (id: string) => `#/community/contributions/${encodeURIComponent(id)}`;
export const contributionFacilityHref = (item: PublishedContribution) => item.facility_id && item.release_id ? `#/records/${encodeURIComponent(item.facility_id)}?profile=official&release_id=${encodeURIComponent(item.release_id)}` : null;
