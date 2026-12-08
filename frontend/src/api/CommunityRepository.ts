export type AuthorRole = 'community' | 'moderator';
export type ContributionKind = 'facility' | 'evidence' | 'general' | 'correction' | 'duplicate' | 'privacy_removal';
export type SubmissionKind = ContributionKind | 'bug' | 'reply' | 'report';
export type ReportReason='privacy'|'abuse'|'incorrect'|'other';
export type ClaimedPrecision = 'unknown' | 'exact' | 'coarse' | 'unmapped';
export type ContributionStatus = 'received' | 'held' | 'screened' | 'rejected' | 'restricted' | 'removed' | 'published' | 'resolved';

export type ContributionDraft = Readonly<{
  kind: SubmissionKind;
  public_username?: string; parent_contribution_id?: string;
  target_contribution_id?:string;report_reason?:ReportReason;
  target_record_id?: string;
  duplicate_record_id?: string;
  label?: string;
  country_code?: string;
  locality?: string;
  claimed_activity?: string;
  location_text?: string;
  claimed_latitude?: number;
  claimed_longitude?: number;
  claimed_precision?: ClaimedPrecision;
  location_input_method?: 'manual_pin' | 'text' | 'unknown';
  source_url?: string;
  title?: string;
  source_urls?: readonly string[];
  publication_consent?: boolean;
  private_note?: string;
  observed_on?: string;
  description?: string;
  expected_behavior?: string;
  reproduction_steps?: string;
  page_url?: string;
  contact_email?: string;
  email_updates?: true;
  email_consent_version?: 'until-opt-out-v1';
  thread_updates?: true;
  email_locale?: string;
  consent: true;
}>;
export type Receipt = Readonly<{ submission_id: string; receipt_secret: string; status: 'received'; thread_updates_pending?: true }>;
export type StatusResult = Readonly<{ submission_id: string; status: ContributionStatus; public_record_url?: string; public_contribution_url?: string }>;
export type ReviewRow = Readonly<{
  author_role?:AuthorRole;
  private_payload_expires_at?:string; expiry_warning?:boolean;
  review_token:string; publication_version:number|null; reported_review_token?:string;
  target_contribution_id?:string;report_reason?:ReportReason;
  public_username?: string; parent_contribution_id?: string;
  submission_id: string; kind: SubmissionKind; status: ContributionStatus; created_at: string;
  target_record_id?: string; duplicate_record_id?: string; label?: string; country_code?: string;
  locality?: string; claimed_activity?: string; location_text?: string;
  claimed_latitude?: number; claimed_longitude?: number; claimed_precision?: ClaimedPrecision;
  location_input_method?: 'manual_pin' | 'text' | 'unknown';
  source_url?: string; observed_on?: string; description?: string;
  expected_behavior?: string; reproduction_steps?: string; page_url?: string;
  email_reply_available?: true;
  title?: string; source_urls?: readonly string[]; publication_consent?: true; private_note?: string;
  reported_submission_id?:string;replies_closed?:boolean;
  published_contribution_id?: string;
}>;
export type OperatorIdentity = Readonly<{ id:string|null; label:string; posting_enabled?:boolean; public_name?:string|null }>;
export type ModeratorDraft = Readonly<{submission_id:string;status:ContributionStatus;review_token:string}>;
export type ReviewQueue = Readonly<{ submissions: readonly ReviewRow[]; pending_count:number; matching_count:number|null; next_cursor:string|null; operator:OperatorIdentity }>;
export type ReviewQueueOptions = Readonly<{kind?:SubmissionKind;q?:string;sort?:'oldest'|'newest'|'privacy_first';after?:string;signal?:AbortSignal}>;
export type DecisionEvent = Readonly<{event_id:string;action:string;reason_code:string;actor_role:'operator'|'system';operator_id:string|null;operator_label:string|null;occurred_at:string}>;
export type DecisionHistory = Readonly<{events:readonly DecisionEvent[];next_cursor:string|null}>;
export type ReviewQueueFilter = 'pending' | ContributionStatus;
export type Disposition = Readonly<{
  expected_review_token?:string;
  action: 'hold' | 'screen' | 'reject' | 'restrict' | 'remove' | 'link_community' | 'resolve' | 'reopen';
  reason_code: 'privacy' | 'abuse' | 'duplicate' | 'out_of_scope' | 'eligible' | 'other';
  community_record_id?: string;
  release_id?: string;
}>;
export type CommunityClaim = Readonly<{
  submission_id: string; kind: ContributionKind; record_id: string; release_id: string;
  public_record_url: string; origin: 'community-submitted'; factual_review_status: 'unreviewed';
  project_approval: 'not-approved'; warning: string;
}>;
export type CommunityClaims = Readonly<{ claims: readonly CommunityClaim[]; claim_count: number; warning: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set<ContributionStatus>(['received', 'held', 'screened', 'rejected', 'restricted', 'removed', 'published', 'resolved']);
const KINDS = new Set<ContributionKind>(['facility', 'evidence', 'general', 'correction', 'duplicate', 'privacy_removal']);
const PRECISIONS = new Set<ClaimedPrecision>(['unknown', 'exact', 'coarse', 'unmapped']);

export class CommunityError extends Error {
  constructor(readonly category: 'unavailable' | 'invalid' | 'network' | 'unauthorized' | 'closed' | 'conflict' | 'request-conflict' | 'review-required', message: string) { super(message); }
}
export function reviewToken(value:unknown):string {if(typeof value!=='string'||! /^[0-9a-f]{64}$/.test(value))throw new CommunityError('invalid','The community service returned an invalid review token.');return value;}
/** Static messages only; never expose a private server error body. */
export async function reviewFailure(response:Response):Promise<CommunityError|undefined>{
  if(response.status===428)return new CommunityError('review-required','Reload the latest review before making this decision.');
  if(response.status!==409)return;
  let code:unknown;try{const body=await response.json();code=body?.error?.code;}catch{/* Fail closed. */}
  if(code==='community_thread_closed')return new CommunityError('closed','This thread is closed to new replies. Your reply was not sent.');
  if(code==='community_request_conflict')return new CommunityError('request-conflict','This approval request no longer matches its original review. Reload the latest review before approving.');
  return new CommunityError('conflict','This submission changed since you reviewed it. Reload the latest review before making another decision.');
}
export function isReviewConflict(error:unknown):boolean{return error instanceof CommunityError&&['conflict','request-conflict','review-required'].includes(error.category);}
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type CommunityCapabilities = Readonly<{ enabled: boolean; types: readonly ContributionKind[]; emailUpdatesEnabled?: true; repliesEnabled?: true; reportsEnabled?:true; threadUpdatesEnabled?:true }>;

let capabilitiesRequest: Promise<CommunityCapabilities> | undefined;

/** Public, deliberately small runtime switch for a locked static build. */
export function communityCapabilities(fetcher: FetchLike = fetch, refresh = false): Promise<CommunityCapabilities> {
  if (fetcher === fetch && capabilitiesRequest && !refresh) return capabilitiesRequest;
  const request = (async () => {
    try {
      const response = await fetcher('/api/community/capabilities', { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!response.ok) return { enabled: false, types: [] };
      const value = record(await response.json());
      if (value.enabled !== true || !Array.isArray(value.types) || value.types.length < 5 || value.types.length > KINDS.size || new Set(value.types).size !== value.types.length || value.types.some(type => typeof type !== 'string' || !KINDS.has(type as ContributionKind))) return { enabled: false, types: [] };
      return { enabled: true, types: value.types as ContributionKind[],
        ...(value.thread_updates_enabled === true ? { threadUpdatesEnabled:true as const } : {}),
        ...(value.email_updates_enabled === true ? { emailUpdatesEnabled: true as const } : {}),
        ...(value.replies_enabled === true ? { repliesEnabled: true as const } : {}),
        ...(value.reports_enabled === true ? { reportsEnabled:true as const } : {}) };
    } catch { return { enabled: false, types: [] }; }
  })();
  if (fetcher === fetch) capabilitiesRequest = request;
  return request;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return value as Record<string, unknown>;
}
function string(row: Record<string, unknown>, field: string, max: number, optional = false): string | undefined {
  const value = row[field];
  if ((value === undefined || value === null) && optional) return undefined;
  if (typeof value !== 'string' || (!optional && value.length === 0) || value.length > max) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return value;
}
function safeHttpUrl(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); return value; }
  catch { throw new CommunityError('invalid', 'The community service returned an invalid response.'); }
}
function safeCommunityPublicUrl(value: unknown, max: number, expectedRelease?: string): string {
  if (typeof value !== 'string' || value.length > max || value.startsWith('//')) throw new CommunityError('invalid', 'The community service returned an invalid public link.');
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin || url.username || url.password || url.hash
      || !(/^\/api\/community\/claims\/[0-9a-f-]{36}$/i.test(url.pathname) || /^\/api\/v2\/locations\/[0-9a-f-]{36}$/i.test(url.pathname))
      || url.searchParams.get('profile') !== 'community'
      || !url.searchParams.get('release_id')
      || (expectedRelease !== undefined && url.searchParams.get('release_id') !== expectedRelease)) throw new Error('unsafe community URL');
    return `${url.pathname}${url.search}`;
  } catch { throw new CommunityError('invalid', 'The community service returned an invalid public link.'); }
}
function coordinate(value: unknown, minimum: number, maximum: number): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return value;
}
function status(value: unknown): ContributionStatus {
  if (typeof value !== 'string' || !STATUSES.has(value as ContributionStatus)) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return value as ContributionStatus;
}
function kind(value: unknown): ContributionKind {
  if (typeof value !== 'string' || !KINDS.has(value as ContributionKind)) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return value as ContributionKind;
}
function parseReceipt(value: unknown): Receipt {
  const row = record(value);
  const submission_id = string(row, 'submission_id', 36)!;
  const receipt_secret = string(row, 'receipt_secret', 80)!;
  if (!UUID.test(submission_id) || row.status !== 'received') throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return { submission_id, receipt_secret, status: 'received', ...(row.thread_updates_pending === true ? {thread_updates_pending:true as const} : {}) };
}
export function parseAuthorRole(value:unknown):AuthorRole {
  if(value===undefined)return 'community';
  if(value!=='community'&&value!=='moderator')throw new CommunityError('invalid','The service returned an invalid author role.');
  return value;
}
function parseReviewRow(value: unknown): ReviewRow {
  const row = record(value);
  if(row.publication_version!==null&&(!Number.isSafeInteger(row.publication_version)||Number(row.publication_version)<1))throw new CommunityError('invalid','The service returned an invalid approved version.');
  const submission_id = string(row, 'submission_id', 36)!;
  const created_at = string(row, 'created_at', 40)!;
  const lat = coordinate(row.claimed_latitude, -90, 90);
  const lon = coordinate(row.claimed_longitude, -180, 180);
  if (!UUID.test(submission_id) || !Number.isFinite(Date.parse(created_at)) || ((lat === undefined) !== (lon === undefined))) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  const precision = row.claimed_precision;
  if (precision !== undefined && precision !== null && (typeof precision !== 'string' || !PRECISIONS.has(precision as ClaimedPrecision))) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  const inputMethod = row.location_input_method;
  if (inputMethod !== undefined && inputMethod !== null && (typeof inputMethod !== 'string' || !['manual_pin','text','unknown'].includes(inputMethod))) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  const targetRecordId = string(row, 'target_record_id', 36, true);
  const duplicateRecordId = string(row, 'duplicate_record_id', 36, true);
  const label = string(row, 'label', 160, true);
  const countryCode = string(row, 'country_code', 2, true);
  const locality = string(row, 'locality', 160, true);
  const activity = string(row, 'claimed_activity', 160, true);
  const locationText = string(row, 'location_text', 1000, true);
  const sourceUrl = string(row, 'source_url', 2048, true);
  const observedOn = string(row, 'observed_on', 10, true);
  const description = string(row, 'description', 2000, true);
  if (targetRecordId && !UUID.test(targetRecordId) || duplicateRecordId && !UUID.test(duplicateRecordId)) throw new CommunityError('invalid', 'The community service returned an invalid response.');
  return {
    ...(row.private_payload_expires_at?{private_payload_expires_at:string(row,'private_payload_expires_at',50)!}:{}),...(row.expiry_warning===true?{expiry_warning:true}:{}),
    author_role:parseAuthorRole(row.author_role),
    review_token:reviewToken(row.review_token),publication_version:row.publication_version as number|null,
    ...(row.reported_submission_id?{reported_review_token:reviewToken(row.reported_review_token)}:{}),
    submission_id, kind: row.kind === 'report' ? 'report' : row.kind === 'bug' ? 'bug' : row.kind === 'reply' ? 'reply' : kind(row.kind), status: status(row.status), created_at,
    ...(row.target_contribution_id ? {target_contribution_id:parseUuid(row.target_contribution_id)}:{}),
    ...(row.reported_submission_id ? {reported_submission_id:parseUuid(row.reported_submission_id)}:{}),
    ...(row.report_reason!==undefined&&row.report_reason!==null?{report_reason:parseReportReason(row.report_reason)}:{}),
    ...(row.replies_closed===undefined?{}:{replies_closed:parseBoolean(row.replies_closed)}),
    ...(row.public_username ? { public_username: string(row, 'public_username', 160)! } : {}),
    ...(row.parent_contribution_id ? { parent_contribution_id: string(row, 'parent_contribution_id', 36)! } : {}),
    ...(row.title ? { title: string(row, 'title', 160)! } : {}),
    ...(Array.isArray(row.source_urls) ? { source_urls: row.source_urls.map(value => safeHttpUrl(value, 2048)) } : {}),
    ...(row.publication_consent === true ? { publication_consent: true } : {}),
    ...(row.private_note ? { private_note: string(row, 'private_note', 2000)! } : {}),
    ...(typeof row.published_contribution_id === 'string' && UUID.test(row.published_contribution_id) ? { published_contribution_id: row.published_contribution_id } : {}),
    ...(targetRecordId !== undefined ? { target_record_id: targetRecordId } : {}),
    ...(duplicateRecordId !== undefined ? { duplicate_record_id: duplicateRecordId } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(countryCode !== undefined ? { country_code: countryCode } : {}),
    ...(locality !== undefined ? { locality } : {}),
    ...(activity !== undefined ? { claimed_activity: activity } : {}),
    ...(locationText !== undefined ? { location_text: locationText } : {}),
    ...(lat !== undefined ? { claimed_latitude: lat, claimed_longitude: lon! } : {}),
    ...(precision !== undefined && precision !== null ? { claimed_precision: precision as ClaimedPrecision } : {}),
    ...(inputMethod !== undefined && inputMethod !== null ? { location_input_method: inputMethod as 'manual_pin' | 'text' | 'unknown' } : {}),
    ...(sourceUrl !== undefined ? { source_url: safeHttpUrl(sourceUrl, 2048) } : {}),
    ...(observedOn !== undefined ? { observed_on: observedOn } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(row.expected_behavior ? { expected_behavior: string(row, 'expected_behavior', 1000)! } : {}),
    ...(row.reproduction_steps ? { reproduction_steps: string(row, 'reproduction_steps', 2000)! } : {}),
    ...(row.page_url ? { page_url: safeHttpUrl(row.page_url, 1000) } : {}),
    ...(row.email_reply_available === true ? { email_reply_available: true } : {}),
  };
}
async function request<T>(fetcher: FetchLike, path: string, init: RequestInit, parse: (body: unknown) => T): Promise<T> {
  let response: Response;
  try { response = await fetcher(path, { ...init, cache: 'no-store', headers: { 'Content-Type': 'application/json', ...init.headers }, credentials: 'same-origin' }); }
  catch { throw new CommunityError('network', 'The community service is unavailable. Your information was not shown again.'); }
  const reviewError=await reviewFailure(response);if(reviewError)throw reviewError;
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new CommunityError('unauthorized', 'The operator credential was not accepted.');
    if (response.status === 429) throw new CommunityError('unavailable', 'Submissions are temporarily at capacity. Please try again later.');
    if (response.status === 404 && path === '/api/community/status') throw new CommunityError('invalid', 'No active submission matches that receipt. Check the values and try again.');
    if (response.status === 404 && path.startsWith('/api/v2/releases/manifest?profile=community')) throw new CommunityError('unavailable', 'Community submissions aren’t available here yet.');
    if (response.status === 400 || response.status === 422) {
      let message = 'Some details need attention before this can be submitted.';
      try {
        const body = record(await response.json());
        const error = record(body.error);
        const safeMessages: Record<string, string> = {
          'contact_email is invalid': 'Enter a valid email address or leave it blank.',
          'facility requires a label': 'Add a facility name.',
          'facility requires a primary activity': 'Choose a primary activity.',
          'evidence requires target_record_id and a description or source_url': 'Add a record ID and either a source link or a short description of what you found.',
          'this submission requires target_record_id and description': 'Add a record ID and a short description.',
          'duplicate requires two distinct record IDs': 'Enter two different record IDs.',
          'latitude and longitude must be provided together': 'Enter both latitude and longitude, or clear both fields.',
          'claimed coordinates are out of range': 'Check that the coordinates are within the valid range.',
          'country_code must be an uppercase two-letter code': 'Choose a country from the list or leave it as unknown.',
          'source_url must be an http(s) URL without credentials': 'Use a complete web link without embedded sign-in details.',
          'observed_on must be an ISO date': 'Choose a valid observation date.',
          'one or more fields exceed their length limit': 'One or more fields are too long. Shorten them and try again.',
        };
        if (typeof error.message === 'string' && Object.hasOwn(safeMessages, error.message)) message = safeMessages[error.message]!;
      } catch { /* Error bodies are intentionally not exposed. */ }
      throw new CommunityError('invalid', message);
    }
    throw new CommunityError('unavailable', 'The community service is unavailable. Please try again later.');
  }
  try { return parse(await response.json()); } catch (error) { if (error instanceof CommunityError) throw error; throw new CommunityError('invalid', 'The community service returned an invalid response.'); }
}
export function validateContributionDraft(draft: ContributionDraft, requirePrimaryActivity = true): void {
  if(draft.kind!=='report'&&(draft.target_contribution_id!==undefined||draft.report_reason!==undefined))throw new CommunityError('invalid','Community report fields require a report.');
  if(draft.kind==='report'){const allowed=new Set(['kind','target_contribution_id','report_reason','description','consent','contact_email','email_updates','email_consent_version','publication_consent']);if(!draft.target_contribution_id||!UUID.test(draft.target_contribution_id)||!['privacy','abuse','incorrect','other'].includes(draft.report_reason??'')||!draft.description?.trim()||new TextEncoder().encode(draft.description).length>2000||draft.publication_consent||Object.entries(draft).some(([key,value])=>value!==undefined&&!allowed.has(key)))throw new CommunityError('invalid','Reports need a public post, reason and private explanation.');}
  if (draft.publication_consent && !['evidence', 'facility', 'general', 'reply'].includes(draft.kind)) throw new CommunityError('invalid', 'Only community posts and replies can be published to the community board.');
  if (draft.publication_consent && draft.kind === 'evidence' && (!draft.title?.trim() || !draft.description?.trim())) throw new CommunityError('invalid', 'Public evidence needs a title and explanation.');
  if ((draft.title?.length ?? 0) > 160 || (draft.private_note?.length ?? 0) > 2000 || (draft.source_urls?.length ?? 0) > 8) throw new CommunityError('invalid', 'Shorten the contribution details or source list.');
  draft.source_urls?.forEach(value => safeHttpUrl(value, 2048));
  if (!draft.consent || (draft.kind !== 'bug' && draft.kind !== 'reply' && draft.kind !== 'report' && !KINDS.has(draft.kind))) throw new CommunityError('invalid', 'Consent is required.');
  if (draft.public_username !== undefined && ([...draft.public_username].length > 40 || /[\u0000-\u001f\u007f]/.test(draft.public_username))) throw new CommunityError('invalid', 'Use up to 40 characters for your public username.');
  if (draft.kind === 'reply' && (!draft.parent_contribution_id || !UUID.test(draft.parent_contribution_id) || !draft.description?.trim() || !draft.publication_consent)) throw new CommunityError('invalid', 'Replies need a thread, reply text and publication permission.');
  if (draft.kind === 'bug' && (!draft.description?.trim() || !draft.reproduction_steps?.trim())) throw new CommunityError('invalid', 'Describe the issue and how to reproduce it.');
  if (draft.kind !== 'bug' && (draft.expected_behavior !== undefined || draft.reproduction_steps !== undefined || draft.page_url !== undefined)) throw new CommunityError('invalid', 'Bug report fields require a bug report.');
  if (draft.page_url) safeHttpUrl(draft.page_url, 1000);
  if (draft.thread_updates && (!draft.email_updates || !draft.contact_email || !draft.publication_consent || !["general","facility","evidence","reply"].includes(draft.kind))) throw new CommunityError("invalid", "Enter an email address for updates.");
  if (draft.email_consent_version && (draft.email_consent_version !== 'until-opt-out-v1' || !draft.email_updates || !draft.contact_email)) throw new CommunityError('invalid', 'Enter an email address for updates.');
  if (draft.email_updates && !draft.contact_email) throw new CommunityError('invalid', 'Enter an email address for updates.');
  if (draft.contact_email !== undefined && (draft.contact_email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(draft.contact_email))) throw new CommunityError('invalid', 'Enter a valid email address or leave it blank.');
  if (draft.target_record_id && !UUID.test(draft.target_record_id)) throw new CommunityError('invalid', 'Enter a valid record identifier.');
  if (draft.duplicate_record_id && !UUID.test(draft.duplicate_record_id)) throw new CommunityError('invalid', 'Enter a valid duplicate record identifier.');
  if (draft.kind === 'general' && (!draft.title?.trim() || !draft.description?.trim())) throw new CommunityError('invalid','A general post needs a title and message.');
  if (draft.kind === 'facility' && !draft.label) throw new CommunityError('invalid', 'Add a facility name.');
  if (requirePrimaryActivity && draft.kind === 'facility' && !draft.claimed_activity?.trim()) throw new CommunityError('invalid', 'Choose a primary activity.');
  if (draft.kind === 'evidence' && (!draft.target_record_id || (!draft.source_url && !draft.description))) throw new CommunityError('invalid', 'Add a record ID and either a source link or a short description of what you found.');
  if (draft.kind === 'correction' && (!draft.target_record_id || !draft.description)) throw new CommunityError('invalid', 'Corrections need a target record and explanation.');
  if (draft.kind === 'duplicate' && (!draft.target_record_id || !draft.duplicate_record_id || draft.target_record_id === draft.duplicate_record_id)) throw new CommunityError('invalid', 'Choose two different record identifiers.');
  if (draft.kind === 'privacy_removal' && (!draft.target_record_id || !draft.description)) throw new CommunityError('invalid', 'Privacy requests need a target record and explanation.');
  if ((draft.claimed_latitude === undefined) !== (draft.claimed_longitude === undefined)) throw new CommunityError('invalid', 'Choose a complete latitude and longitude pair.');
  if (draft.claimed_latitude !== undefined) coordinate(draft.claimed_latitude, -90, 90);
  if (draft.claimed_longitude !== undefined) coordinate(draft.claimed_longitude, -180, 180);
  if (draft.location_input_method !== undefined && !['manual_pin','text','unknown'].includes(draft.location_input_method)) throw new CommunityError('invalid', 'Choose a supported location input method.');
  if (draft.location_input_method === 'manual_pin' && draft.claimed_latitude === undefined) throw new CommunityError('invalid', 'Place a pin before selecting map input as the location method.');
  if (draft.source_url) safeHttpUrl(draft.source_url, 2048);
  for (const [field, max] of [['label',160],['locality',160],['claimed_activity',160],['location_text',1000],['description',2000],['expected_behavior',1000],['reproduction_steps',2000],['page_url',1000]] as const) {
    const value = draft[field]; if (value !== undefined && value.length > max) throw new CommunityError('invalid', `${field} is too long.`);
  }
  if (draft.country_code && !/^[A-Za-z]{2}$/.test(draft.country_code)) throw new CommunityError('invalid', 'Use a two-letter country code.');
  if (draft.observed_on && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.observed_on) || Number.isNaN(Date.parse(`${draft.observed_on}T00:00:00Z`)))) throw new CommunityError('invalid', 'Enter a valid observation date.');
}

function parseUuid(value:unknown):string {if(typeof value!=='string'||!UUID.test(value))throw new CommunityError('invalid','The community service returned an invalid identifier.');return value;}
function parseReportReason(value:unknown):ReportReason {if(!['privacy','abuse','incorrect','other'].includes(String(value)))throw new CommunityError('invalid','The community service returned an invalid report.');return value as ReportReason;}
function parseBoolean(value:unknown):boolean {if(typeof value!=='boolean')throw new CommunityError('invalid','The community service returned an invalid flag.');return value;}
function parsePrivateCursor(value:unknown,allowMissing:boolean):string|null {
  if(value===null||allowMissing&&value===undefined)return null;
  if(typeof value!=='string'||!value.trim()||value.length>4096)throw new CommunityError('invalid','The community service returned an invalid cursor.');return value;
}
export function createCommunityRepository(fetcher: FetchLike = fetch) {
  return {
    submit(draft: ContributionDraft) {
      validateContributionDraft(draft);
      return request(fetcher, '/api/community/submissions', { method: 'POST', body: JSON.stringify(draft) }, parseReceipt);
    },
    createModeratorDraft(token:string,requestId:string,submission:ContributionDraft):Promise<ModeratorDraft> {
      if(!token||token.length>4096)throw new CommunityError('unauthorized','Enter the operator credential.');
      parseUuid(requestId);validateContributionDraft(submission);
      if(!['general','facility','evidence','reply'].includes(submission.kind))throw new CommunityError('invalid','Choose a post or reply.');
      return request(fetcher,'/api/private/community/posts',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({request_id:requestId,submission})},body=>{
        const row=record(body);
        return{submission_id:parseUuid(row.submission_id),status:status(row.status),review_token:reviewToken(row.review_token)};
      });
    },
    status(submissionId: string, receiptSecret: string) {
      if (!UUID.test(submissionId) || !receiptSecret.trim() || receiptSecret.length > 80) throw new CommunityError('invalid', 'Enter the receipt details you saved.');
      return request(fetcher, '/api/community/status', { method: 'POST', body: JSON.stringify({ submission_id: submissionId, receipt_secret: receiptSecret }) }, body => {
        const row = record(body); const id = string(row, 'submission_id', 36)!;
        if (!UUID.test(id)) throw new CommunityError('invalid', 'The community service returned an invalid response.');
        const publicContributionUrl = row.public_contribution_url;
        if (publicContributionUrl !== undefined && (typeof publicContributionUrl !== 'string' || !/^#\/community\/contributions\/[0-9a-f-]{36}$/i.test(publicContributionUrl))) throw new CommunityError('invalid', 'The service returned an invalid contribution link.');
        return { submission_id: id, status: status(row.status), ...(row.public_record_url === undefined ? {} : { public_record_url: safeCommunityPublicUrl(row.public_record_url, 2048) }), ...(typeof publicContributionUrl === 'string' ? { public_contribution_url: publicContributionUrl } : {}) } satisfies StatusResult;
      });
    },
    async queue(token:string,limit=50,filter:ReviewQueueFilter='pending',options:ReviewQueueOptions={}):Promise<ReviewQueue> {
      if(!token||token.length>4096)throw new CommunityError('unauthorized','Enter the local operator credential.');
      if(filter!=='pending'&&!STATUSES.has(filter))throw new CommunityError('invalid','Choose a supported queue status.');
      if(options.kind&&!['facility','evidence','general','reply','correction','duplicate','privacy_removal','bug','report'].includes(options.kind)||options.sort&&!['oldest','newest','privacy_first'].includes(options.sort)||options.q!==undefined&&options.q.trim().length>160||options.after!==undefined&&(!options.after||options.after.length>4096))throw new CommunityError('invalid','Choose valid review queue filters.');
      const query=new URLSearchParams({limit:String(Math.min(50,Math.max(1,Math.floor(limit))))});
      if(filter!=='pending')query.set('status',filter);
      if(options.kind)query.set('kind',options.kind);if(options.q?.trim())query.set('q',options.q.trim());if(options.sort)query.set('sort',options.sort);if(options.after)query.set('after',options.after);
      return request(fetcher,'/api/private/community/submissions?'+query,{method:'GET',headers:{Authorization:'Bearer '+token},...(options.signal?{signal:options.signal}:{})},body=>{
        const row=record(body);
        if(!Array.isArray(row.submissions)||row.submissions.length>50||!Number.isSafeInteger(row.pending_count)||Number(row.pending_count)<0)throw new CommunityError('invalid','The community service returned an invalid queue.');
        const matching=row.matching_count;
        if(matching!==undefined&&(!Number.isSafeInteger(matching)||Number(matching)<row.submissions.length))throw new CommunityError('invalid','The community service returned an invalid queue.');
        const cursor=parsePrivateCursor(row.next_cursor,true);
        let operator:OperatorIdentity={id:null,label:'Legacy operator'};
        if(row.operator!==undefined){const identity=record(row.operator),label=string(identity,'label',320)!;if(!label.trim()||[...label].length>80)throw new CommunityError('invalid','The community service returned an invalid operator.');const id=identity.id;if(id!==null&&(typeof id!=='string'||! /^[A-Za-z0-9._-]{1,64}$/.test(id)))throw new CommunityError('invalid','The community service returned an invalid operator.');const posting=identity.posting_enabled===undefined?false:parseBoolean(identity.posting_enabled);const publicName=identity.public_name==null?null:string(identity,'public_name',160)!;if(publicName&&([...publicName].length>40||/[\u0000-\u001f\u007f]/.test(publicName))||posting&&(!id||!publicName))throw new CommunityError('invalid','The community service returned an invalid posting identity.');operator={id:id as string|null,label,posting_enabled:posting,public_name:publicName};}
        return{submissions:row.submissions.map(parseReviewRow),pending_count:Number(row.pending_count),matching_count:matching===undefined?null:Number(matching),next_cursor:cursor,operator};
      });
    },
    async history(token:string,submissionId:string,options:{limit?:number;before?:string;signal?:AbortSignal}={}):Promise<DecisionHistory>{
      if(!token||!UUID.test(submissionId)||options.before!==undefined&&(!options.before||options.before.length>4096))throw new CommunityError('invalid','Choose a valid submission history.');
      const query=new URLSearchParams({limit:String(Math.min(50,Math.max(1,Math.floor(options.limit??20))))});if(options.before)query.set('before',options.before);
      return request(fetcher,'/api/private/community/submissions/'+encodeURIComponent(submissionId)+'/history?'+query,{method:'GET',headers:{Authorization:'Bearer '+token},...(options.signal?{signal:options.signal}:{})},body=>{
        const row=record(body);if(!Array.isArray(row.events)||row.events.length>50)throw new CommunityError('invalid','The community service returned an invalid history.');
        const events=row.events.map((value):DecisionEvent=>{const event=record(value),eventId=string(event,'event_id',36)!,action=string(event,'action',40)!,reason=string(event,'reason_code',40)!,occurred=string(event,'occurred_at',50)!;
          if(!UUID.test(eventId)||!['received','hold','screen','reject','restrict','remove','link_community','expire','publish_contribution','withdraw_contribution','email_reply','resolve','reopen','close_thread','reopen_thread'].includes(action)||!['operator','system'].includes(String(event.actor_role))||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(occurred)||!Number.isFinite(Date.parse(occurred)))throw new CommunityError('invalid','The community service returned an invalid history.');
          const operatorId=event.operator_id,operatorLabel=event.operator_label;
          if(operatorId!==null&&(typeof operatorId!=='string'||! /^[A-Za-z0-9._-]{1,64}$/.test(operatorId))||operatorLabel!==null&&(typeof operatorLabel!=='string'||!operatorLabel.trim()||[...operatorLabel].length>80))throw new CommunityError('invalid','The community service returned an invalid history.');
          return{event_id:eventId,action,reason_code:reason,actor_role:event.actor_role as 'operator'|'system',operator_id:operatorId as string|null,operator_label:operatorLabel as string|null,occurred_at:occurred};});
        return{events,next_cursor:parsePrivateCursor(row.next_cursor,false)};
      });
    },
    async thread(token:string,contributionId:string,repliesClosed:boolean,expectedReviewToken:string){
      if(!token)throw new CommunityError('unauthorized','Enter the operator credential.');
      return request(fetcher,'/api/private/community/contributions/'+parseUuid(contributionId)+'/thread',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({replies_closed:repliesClosed,expected_review_token:reviewToken(expectedReviewToken)})},body=>{const row=record(body);return{contribution_id:parseUuid(row.contribution_id),replies_closed:parseBoolean(row.replies_closed),review_token:reviewToken(row.review_token)};});
    },
    currentCommunityReleaseId() {
      return request(fetcher, '/api/v2/releases/manifest?profile=community', { method: 'GET', headers: { Accept: 'application/json' } }, body => {
        const envelope = record(body);
        const data = record(envelope.data);
        const releaseId = string(data, 'release_id', 160)!;
        if (envelope.api_version !== 'v2' || data.profile !== 'community' || !/^[A-Za-z0-9._-]{1,160}$/.test(releaseId)) throw new CommunityError('invalid', 'The current community release is unavailable.');
        return releaseId;
      });
    },
    reply(token: string, id: string, requestId: string, message: string) {
      if (!token || !UUID.test(id) || !UUID.test(requestId)) throw new CommunityError('invalid', 'Select a valid queue item.');
      if (!message.trim() || new TextEncoder().encode(message.trim()).length > 2000) throw new CommunityError('invalid', 'Enter a reply of up to 2,000 bytes.');
      return request(fetcher, '/api/private/community/submissions/' + encodeURIComponent(id) + '/reply',
        { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({request_id: requestId, message: message.trim()}) }, body => {
          if (record(body).queued !== true) throw new CommunityError('invalid', 'The reply could not be queued.');
        });
    },
    disposition(token: string, id: string, decision: Disposition) {
      if (!token || !UUID.test(id) || !['hold','screen','reject','restrict','remove','link_community','resolve','reopen'].includes(decision.action)
        || !['privacy','abuse','duplicate','out_of_scope','eligible','other'].includes(decision.reason_code)
        || (decision.action === 'link_community' && (!decision.community_record_id || !UUID.test(decision.community_record_id) || !decision.release_id?.trim()))) {
        throw new CommunityError('invalid', 'Select a valid queue item and disposition.');
      }
      if(!['restrict','remove'].includes(decision.action)||decision.expected_review_token!==undefined)reviewToken(decision.expected_review_token);
      return request(fetcher, `/api/private/community/submissions/${encodeURIComponent(id)}/disposition`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(decision) }, body => {
        const row=record(body);if(parseUuid(row.submission_id)!==id)throw new CommunityError('invalid','The service returned an invalid decision.');
        return{submission_id:id,status:status(row.status),review_token:reviewToken(row.review_token)};
      });
    },
    claims(releaseId: string) {
      const params = new URLSearchParams({ profile: 'community', release_id: releaseId });
      return request(fetcher, `/api/community/claims?${params}`, { method: 'GET' }, body => {
        const row = record(body);
        if (!Array.isArray(row.claims) || row.claims.length > 500 || typeof row.claim_count !== 'number' || !Number.isInteger(row.claim_count) || row.claim_count !== row.claims.length || row.claim_count < 0 || typeof row.warning !== 'string') throw new CommunityError('invalid', 'The community service returned an invalid profile.');
        const claims = row.claims.map((item): CommunityClaim => {
          const claim = record(item);
          if (claim.origin !== 'community-submitted' || claim.factual_review_status !== 'unreviewed' || claim.project_approval !== 'not-approved') throw new CommunityError('invalid', 'The community service returned an invalid claim.');
          const claimRelease = string(claim, 'release_id', 160)!;
          const url = safeCommunityPublicUrl(claim.public_record_url, 2048, claimRelease);
          return { submission_id: string(claim, 'submission_id', 36)!, kind: kind(claim.kind), record_id: string(claim, 'record_id', 36)!, release_id: string(claim, 'release_id', 160)!, public_record_url: url, origin: 'community-submitted', factual_review_status: 'unreviewed', project_approval: 'not-approved', warning: string(claim, 'warning', 1000)! };
        });
        return { claims, claim_count: row.claim_count, warning: string(row, 'warning', 1000)! } satisfies CommunityClaims;
      });
    },
    claim(id: string, releaseId: string) {
      const params = new URLSearchParams({ profile: 'community', release_id: releaseId });
      return request(fetcher, `/api/community/claims/${encodeURIComponent(id)}?${params}`, { method: 'GET' }, body => {
        const row = record(body);
        if (row.origin !== 'community-submitted' || row.factual_review_status !== 'unreviewed' || row.project_approval !== 'not-approved') throw new CommunityError('invalid', 'The community service returned an invalid claim.');
        const release = string(row, 'release_id', 160)!;
        return { submission_id: string(row, 'submission_id', 36)!, kind: kind(row.kind), record_id: string(row, 'record_id', 36)!, release_id: release, public_record_url: safeCommunityPublicUrl(row.public_record_url, 2048, release), origin: 'community-submitted', factual_review_status: 'unreviewed', project_approval: 'not-approved', warning: string(row, 'warning', 1000)! } satisfies CommunityClaim;
      });
    },
  };
}
