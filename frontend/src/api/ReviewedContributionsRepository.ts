import { CommunityError, type FetchLike } from './CommunityRepository';

export type ReviewOutcome = 'corroborated' | 'inconclusive' | 'disputed';
export type PublicationDraft = {
  title: string; body: string; source_urls: string[]; observed_on?: string;
  review_outcome: ReviewOutcome; review_summary: string; target_release_id?: string;
};
export type PublishedContribution = PublicationDraft & {
  contribution_id: string; version: number; published_at: string; reviewed_at: string;
  reviewer_role: 'project_reviewer'; facility_id: string; facility_name: string | null;
  country_code: string | null; locality: string | null; release_id: string;
  origin: 'community-submitted'; publication_status: 'moderator-approved';
  factual_review_status: 'project-reviewed'; dataset_approval: 'separate';
};
export type ContributionPage = { contributions: PublishedContribution[]; next_cursor: string | null };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const outcomes = new Set(['corroborated', 'inconclusive', 'disputed']);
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
}
function parseContribution(value: unknown): PublishedContribution {
  const row = object(value);
  if (row.origin !== 'community-submitted' || row.publication_status !== 'moderator-approved'
    || row.factual_review_status !== 'project-reviewed' || row.dataset_approval !== 'separate'
    || row.reviewer_role !== 'project_reviewer' || !Number.isInteger(row.version) || Number(row.version) < 1) throw invalid();
  const draft: PublicationDraft = {
    title: text(row.title, 160), body: text(row.body, 8000), source_urls: row.source_urls as string[],
    ...(row.observed_on === null ? {} : { observed_on: date(row.observed_on) }),
    review_summary: text(row.review_summary, 2000), review_outcome: row.review_outcome as ReviewOutcome,
  };
  validatePublication(draft);
  return { ...draft, contribution_id: id(row.contribution_id), version: Number(row.version),
    published_at: date(row.published_at), reviewed_at: date(row.reviewed_at), reviewer_role: 'project_reviewer',
    facility_id: id(row.facility_id), facility_name: optionalText(row.facility_name, 1000),
    country_code: optionalText(row.country_code, 2), locality: optionalText(row.locality, 1000),
    release_id: text(row.release_id, 160), origin: 'community-submitted', publication_status: 'moderator-approved',
    factual_review_status: 'project-reviewed', dataset_approval: 'separate' };
}
export function createReviewedContributionsRepository(fetcher: FetchLike = fetch) {
  async function request(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await fetcher(path, { ...init, cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...init.headers } });
    if (!response.ok) throw new CommunityError(response.status === 400 ? 'invalid' : 'unavailable',
      response.status === 404 ? 'This contribution is unavailable.' : response.status === 400
        ? 'Check the public text, sources, review details, and submission eligibility.' : 'Contributions could not be loaded. Please try again.');
    return response.json();
  }
  return {
    async list(options: { facilityId?: string; releaseId?: string; country?: string; before?: string; signal?: AbortSignal } = {}): Promise<ContributionPage> {
      const query = new URLSearchParams({ limit: '20', ...(options.facilityId ? { facility_id: options.facilityId } : {}),
        ...(options.releaseId ? { release_id: options.releaseId } : {}), ...(options.country ? { country: options.country } : {}),
        ...(options.before ? { before: options.before } : {}) });
      const body = object(await request(`/api/community/contributions?${query}`, { signal: options.signal ?? null }));
      if (!Array.isArray(body.contributions) || body.contributions.length > 20 || (body.next_cursor !== null && typeof body.next_cursor !== 'string')) throw invalid();
      return { contributions: body.contributions.map(parseContribution), next_cursor: body.next_cursor as string | null };
    },
    async detail(contributionId: string, signal?: AbortSignal) { return parseContribution(await request(`/api/community/contributions/${encodeURIComponent(id(contributionId))}`, { signal: signal ?? null })); },
    async publish(token: string, submissionId: string, draft: PublicationDraft): Promise<{ contribution_id: string; version: number }> {
      if (!token) throw new CommunityError('unauthorized', 'Enter the operator credential.');
      validatePublication(draft);
      const row = object(await request(`/api/private/community/submissions/${encodeURIComponent(id(submissionId))}/publish`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(draft),
      }));
      if (!Number.isInteger(row.version) || Number(row.version) < 1) throw invalid();
      return { contribution_id: id(row.contribution_id), version: Number(row.version) };
    },
  };
}
export const contributionHref = (id: string) => `#/community/contributions/${encodeURIComponent(id)}`;
export const contributionFacilityHref = (item: PublishedContribution) => `#/records/${encodeURIComponent(item.facility_id)}?profile=official&release_id=${encodeURIComponent(item.release_id)}`;
