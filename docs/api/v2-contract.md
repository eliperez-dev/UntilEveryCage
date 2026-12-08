# V2 API contract

Reviewed contributions use `GET /api/community/contributions` and
`GET /api/community/contributions/{contribution_id}`. Lists accept optional
`facility_id`, `release_id`, comma-separated ISO `countries` and `types`
(`facility`, `evidence`, `general`), `sort` (`newest`, the default, or `oldest`), `limit`
(1–50; default 20), and opaque `before`. Omitted type/country selections mean all.
The singular `country` alias remains supported, but cannot accompany `countries`.
They return `contributions` and nullable `next_cursor`; the cursor follows the
selected sort direction. Root-topic lists exclude replies. Detail returns one approved version.
The first page of a facility-filtered list also reports `total_count` for
eligible posts across all pages when the page and count are consistent.
Both use no-store and current source suppression; unavailable direct links
return 404. Public access requires enabled intake and public-community access.

Versions contain `contribution_id`, `version`, `title`, `body`, `source_urls`,
nullable `observed_on`, `published_at`, `reviewed_at`, `review_outcome`,
`review_summary`, `reviewer_role`, facility ID/name/country/locality, and an
eligible `release_id` for evidence. `kind` distinguishes evidence from new-facility
posts; the latter have null facility/release IDs and separately approved name,
country and locality. Independent labels are `origin=community-submitted`,
`publication_status=moderator-approved`, `factual_review_status=project-reviewed`
and `dataset_approval=separate`. Raw intake, submission IDs, private supporting
notes, contact and receipt credentials are never returned.

Public versions also return nullable `public_username` (at most 40 Unicode
characters), nullable `parent_contribution_id` and integer `reply_count`. Usernames
are moderator-approved display text, without an account or verified-identity claim.
Root topics have a null parent; `kind=reply` identifies a text response. Reply
facility/release metadata follows the parent, and the count includes only approved
currently visible replies.

`GET /api/community/contributions/{root_id}/replies` accepts `limit` (1–50,
default 20) and opaque `after`, returning `contributions` and nullable `next_cursor`
in oldest-first order. An unavailable parent returns 404; pending, held, withdrawn
or source-restricted content is excluded, including direct reply links.

`POST /api/private/community/submissions/{submission_id}/publish` requires the
operator bearer token, a retained public contribution and recorded publication permission.
Any token in the server's configured operator set authorizes the same operator
routes. Configuration supports the existing singular token or a JSON token list
as described in the [operations runbook](../deployment/production-operations.md).
The credential set is never returned by an API endpoint.
Its allowlisted body includes `title` (160 bytes), `body` (8000), up to eight
`source_urls`, optional `observed_on`/`target_release_id`, `review_outcome`
(`corroborated`, `inconclusive`, `disputed`) and `review_summary` (2000).
New-facility posts also require `facility_name` (160) and accept `country_code`
(ISO alpha-2) and `locality` (160), all included in the moderator preview. They
cannot specify a dataset release and do not create a facility or map pin.
It also requires `request_id` (UUID), `expected_review_token` (lowercase hex64),
`privacy_checked=true` and `public_posting_approved=true`. Received, held,
screened, declined and published submissions may be approved. Privacy screening,
the new version, both audit events and any status email commit atomically; failure
leaves the previous public version and visibility unchanged. The response contains
the stable `contribution_id`, `version`, public fragment URL and new `review_token`.
Clients must not perform a separate screen mutation as part of this approval.
The publication body optionally includes `public_username`; omitting it leaves
the approved author anonymous rather than copying the proposed intake name.
Replies use this endpoint with `title=Reply`, approved `body` (up to 2,000 bytes),
empty `source_urls`, no observation/date/location fields, and a scoped review
outcome/summary. Their parent cannot be changed during approval. Their public
tracking URL opens the root thread.
Existing disposition endpoints handle screening, re-review and withdrawal.
Intake optionally accepts `title`, `source_urls`, `publication_consent`, and
`private_note`; omitted publication permission means private-only. Tracking
may return `public_contribution_url` after current public eligibility checks.
Replies enter the existing intake endpoint with `kind=reply`, an eligible root
`parent_contribution_id`, `description`, `consent=true`, `publication_consent=true`,
optional `public_username`, and optional private follow-up email fields. Other
facility/source/title fields are rejected. The capabilities response adds
`replies_enabled`, independent of the existing record-intake `types` list.
No direct public submission-to-publication endpoint is provided.

### Private review snapshots and exact approval retries

Queue rows include mandatory `review_token` and nullable `publication_version`,
including held/declined/re-screened submissions with a retained approved version.
Currently visible report targets also have `reported_review_token`. Snapshot
tokens bind submission ID, state, update timestamp and current retained version.
Ordinary dispositions (`hold`, `screen`, `reject`, `link_community`, `resolve`,
`reopen`) and thread controls require `expected_review_token`; their responses
include the resulting `review_token`. Protective `restrict`/`remove` remains
available without a token so stale review state cannot prevent urgent erasure.

`GET /api/private/community/submissions/{id}/publication` is authenticated,
no-store and returns `{submission_id,status,review_token,publication}`. The
publication is null when no approved version exists, otherwise an explicit
projection: `contribution_id`, `version`, `title`, `body`, `source_urls`,
`observed_on`, `public_username`, `facility_name`, `country_code`, `locality`.
It is available privately while held, declined, re-screened or source-hidden;
ordinary public reads still enforce current visibility. Removed/restricted
submissions are unavailable. Non-public submission kinds have a null publication.
Contact, intake/private notes, request metadata and prior payload history are
excluded. A client must use this context for revisions and fail closed if a
known approved version cannot load, rather than reverting to original intake.

409 `community_review_conflict` means the snapshot or approved result changed;
the client retains its draft and requires an explicit latest-review reload.
428 `community_review_required` means the expected token was omitted.
An exact approval retry uses the same request ID, parsed payload and operator
identity. While its result remains current and eligible, it returns the original
ID/version without another version, screen/publish event or email. A request ID
reused for different details or operator returns 409 `community_request_conflict`.
A superseded, held or suppressed result cannot be replayed into publication.
Named operator identity survives credential rotation; unattributed legacy tokens
share the legacy identity. Request fingerprints and operator aliases are private
version metadata, erased with the approved version on exceptional removal; no
raw request or credential is retained. Apply local migration 128 before using
these routes; it adds columns covered by existing version-table grants.

Public contribution DTOs also include `replies_closed` (a reply inherits its root's
value). Closing a thread leaves approved content and reply counts visible.
`POST /api/private/community/contributions/{contribution_id}/thread` accepts only
`{replies_closed:boolean}` with an operator bearer. It applies only to an eligible
public root and returns its ID and state. Repeated identical calls are no-ops;
state changes append private `close_thread`/`reopen_thread` events. Reply intake
serializes with closure and returns 409 `community_thread_closed` for a closed
root. Replies received before closure can still be reviewed and approved.

Private reports reuse `POST /api/community/submissions` with `kind=report`,
`target_contribution_id` (an eligible public root or reply), `report_reason`
(`privacy`, `abuse`, `incorrect`, `other`), `description` (1–2000 UTF-8 bytes),
`consent=true`, and optional private follow-up fields. Posting permission must be
false or omitted; public author, source, facility, location and bug fields are
rejected. `reports_enabled` in capabilities follows public Community availability.
Reports use the same private receipt, caps and expiry; they never create public
contributions or affect visibility automatically. Operators use `resolve` and
`reopen` dispositions; `resolved` is report-only. Resolving a report leaves its
target visible. Queue report rows may include private `reported_submission_id`
for existing moderation actions; no reported body is copied into the report.
Queue filters accept `kind=report` and `status=resolved`. `sort=privacy_first`
puts active privacy reports and privacy/removal requests first, then oldest-first
with query-bound rank/timestamp/ID cursors. Existing chronological sorts retain
their meaning and cursor format.

`GET /api/private/community/health` requires the operator bearer and is no-store.
It returns `as_of`, `queue` (`pending_count`, `oldest_pending_at`,
`unresolved_reports`, `privacy_reports`), `email` (`enabled`, `pending`, `retrying`,
`failed`, `oldest_pending_at`, `unknown_finished`), and `maintenance`
(`last_completed_at`, `last_intake_cleanup_at`, `contacts_expired`,
`receipts_expired`, `submissions_expired`). Timestamps are nullable UTC; counts
are nonnegative integers (zero before any explicit cleanup). Queue pending means
received/held, matching the review queue. Email counters cover retained outbox
jobs only; retrying is a subset of pending. Failed includes terminal failures
and expired unfinished jobs until purge; historical finished jobs without a
recorded result are unknown. Provider acceptance is not inbox delivery.
Explicit maintenance records its timestamp/counts in its successful transaction;
opportunistic intake cleanup records a separate timestamp. Neither proves a
periodic caller exists. No payload, address, submission ID or credential appears
in health responses. Apply migration 127 and restricted runtime grants first.

The machine-readable contract is [v2-contract.json](v2-contract.json). The
[public OpenAPI document](public-openapi.json) describes the implemented public
data GET routes for the dedicated API page. It
reuses [the location schema](v2-location.schema.json); convergence tests guard
route registration, effective parameters, references and public-only scope.
Successful list/detail response shapes remain unchanged; additive metadata
identifies release coverage and prevents facility rows from being mistaken for
story-wide or animal totals. Explicit API errors generally use this envelope:

The final backend boundary, including private exact/inferred graph semantics,
is recorded in [v2-backend-contract-freeze.json](v2-backend-contract-freeze.json).
This page remains the public location/API
contract; the graph contract does not make private edges public.

```json
{"api_version":"v2","error":{"code":"invalid_profile","message":"profile is unsupported"}}
```

Frontend clients should branch on HTTP status and `error.code`, display `message` only as user-safe text, and treat unknown codes as generic failures. A list request with no promoted eligible release is a successful empty response; an unavailable database is `503`; an absent or suppressed detail is `404`; rate limiting is `429` with `Retry-After`.

Framework extractor rejections and some list/detail transaction failures can
return non-JSON errors, including plain-text `500`. Clients must tolerate those
responses. The explorer self-hosts Swagger assets, permits GET execution only,
disables the online validator and remote configuration, and has no credential
controls. These settings follow the [Swagger configuration documentation](https://swagger.io/docs/open-source-tools/swagger-ui/usage/configuration/).
Loading the explorer does not fetch facility records. Public reads still check
release eligibility and current suppression; a private preview does not make
data downloadable. No public bulk-package route is implemented.

`GET /api/v2/map/matches` returns all matching mapped facility IDs for a pinned
`release_id`, using the location list's exact search/filter predicates and live
publication gates in one repeatable-read snapshot. It accepts the same discovery
filters, including bbox or radius, but rejects pagination parameters. The JSON
`data.facility_ids` array contains unique UUIDs; `meta` identifies the profile,
release, canonical manifest and suppression generation, plus `total_count`
(including unmapped results) and `mapped_count`. No names, coordinates, query
text or source payloads are returned. Responses use `Cache-Control: no-store`;
clients must validate the identity against their map feed. More than 150,000
matching mapped IDs returns `413` rather than a partial mask. Existing location
and map-feed response defaults are unchanged.

Both location routes accept `slaughter_volume`, `processing_volume`, and
`slaughter_species`. These apply together to one eligible USDA FSIS observation.
Volume values are source bands, and species require a positive source flag.
With `include_match_detail=true`, ranked location rows may include one `search_match_detail` with the matched
public field and value. This field is absent when no allowed display field matches.

Both routes accept `us_state`, an ISO 3166-2 code such as `US-OH`. The
spatial filter uses eligible public display points and generalized Natural Earth
state boundaries. Records without a public map point are excluded from state
search. Text search (`q`) requires three consecutive letters or digits, or two
consecutive Han characters, and allows up to 120 UTF-8 bytes. If filtered search
is busy or exceeds its database time budget, the API returns `503`.

Researchers can call `GET /api/v2/releases?profile=official` to list release IDs and creation dates for the selected profile. The promoted release appears first, followed by retained previously published releases with a matching public read model and manifest.

Request `GET /api/v2/locations.csv?profile=official` for a full eligible release, or pin a published release with `release_id`. Optional `country_code` and `source_id` restrict the CSV to that country and provenance source. When both are supplied, each row must match both. An empty filtered export returns the CSV column headers. Without `limit`, the export returns every eligible matching row. With `limit=1..1000`, it returns the first UUID-ordered page. `X-UEC-Export-Total-Count`, `X-UEC-Export-Returned-Count`, and `X-UEC-Export-Truncated` describe the selected scope. Every row uses the public projection and includes `release_profile`, `release_id`, and `manifest_sha256`. Community exports retain their unreviewed/not-approved warning. Use paginated location JSON for other filters or cursor pagination.

Use `HEAD /api/v2/locations.csv?availability=true` with the same profile, release and filters to check for matching rows without generating a CSV or counting its rows. The bodyless response identifies the release and profile and sets `X-UEC-Export-Has-Rows` to `true` or `false`.

`GET /api/v2/locations/{facility_id}/aphis-report-links` rechecks the selected
release's current public APHIS facility eligibility and suppression before
resolving links. Existing report references remain gated by their release
approval and are identified as `release_approved_evidence` with exact event
matching. Additional dated links may be recovered from the public APHIS search
by exact match to that released facility's APHIS registration identifier;
these are labeled `source_history_recovery` and do not change facility release
membership or expose report contents or source identifiers. Recovered rows
contain an actual allowlisted report/download URL, not the source landing page.
The bounded APHIS page cursor is opaque and shares the UUID wire shape with
release-reference cursors. Database failures return service-unavailable errors;
an eligible facility with no matching public APHIS reports returns an empty
successful page.

`GET /api/v2/map/feed?profile=official&release_id=...` returns a compact GeoJSON FeatureCollection for one currently eligible promoted release. It reads the live-gated public discovery projection in a repeatable-read snapshot and fails with `413` if the mapped point count exceeds 75,000. Features contain only facility ID, source ID, taxonomy display/category keys, precision, weight, and point coordinates; names, addresses, and raw source fields are excluded. Exact, source-reported, approximate, and city precision remain distinct. Metadata carries the immutable manifest's dataset version/label, its digest, the current suppression generation, and current public/mapped/unmapped counts. The endpoint supports ETag revalidation; clients must discard stale map data when the release or suppression generation changes.

The current machine contract lists implemented additions in
`post_freeze_endpoints`; the dated MVP freeze remains unchanged. Its existing
endpoint inventory plus those explicit additions must exactly match the current
contract and registered API.

`GET /api/v2/map/municipality-references` returns administrative reference groups
for the pinned official release, separately from facility coordinates. Each
group has an IBGE municipality code, name/UF, city-reference point, actual
Polygon/MultiPolygon boundary and public member IDs/category keys. Names and
private source-record/locality bindings are not member fields. The response
identifies the release, canonical manifest, current suppression generation and
artifact digest, with `Cache-Control: no-store`.

The artifact must have explicit privacy, rights and geometry review in the
immutable release manifest; absent approval returns no public groups. Existing
loopback authenticated development preview may inspect an unpublished candidate.
Every data request rechecks the public projection, exact source-record and
currently public locality, omits records with eligible mapped geometry, and
applies source/country/current-taxonomy/literal-text filters. Empty groups are
removed. The complete response is bounded to 5,000 members and 6,000 groups.
An optional `facility_id` UUID narrows the read to that member's municipality
for record previews. If the requested member is no longer eligible, no group is
returned even when other members of that municipality remain eligible.
Spatial search parameters are rejected: these administrative references do not
establish exact facility membership in a bbox or radius. Clients also hide them
while a spatial search is active. A busy/unverifiable query returns `503`; a
withdrawn release returns `410`, and the usual public rate limit returns `429`.

For reproducible bulk snapshots, use `pipeline/scripts/stages/export-release.py` with an explicit release ID and profile. It emits deterministic CSV and GeoJSON, a schema/data dictionary, `manifest.json`, and `SHA256SUMS.json`; it fails closed on test-only, unapproved, privacy-failed, suppressed, profile-mismatched, or unclear-rights rows. See [the data-product contract](../data-product.md) and [the machine-readable dictionary](../data-dictionary.json). The package is the citation artifact; the API export is a convenience view of the same public projection.

Clients can discover the current controlled vocabularies at `GET /api/v2/discovery/filters`. Category/source/profile/precision/lifecycle values are allowlisted and versioned; `country_code` is validated as an uppercase ISO alpha-2 code and `region` is a bounded release-backed city/region value. The bounded `q` parameter searches the release-built canonical name and approved alternate business names (DBAs), plus city, country, category, and source name where available. Bbox (`min_lon`, `min_lat`, `max_lon`, `max_lat`) and radius (`latitude`, `longitude`, `radius_km`) are mutually exclusive and validated before release access. New country adapters should register capabilities and vocabularies in the contract before becoming public.

`GET /api/v2/discovery/facets` counts facilities in the selected eligible release and profile. Effective filters are country, region, legacy category, source type, precision and lifecycle status; `q`, `category_keys`, spatial filters and pagination are not applied. Country values are bounded at 249, source values include every source, and other dimensions are capped at 20. Unfiltered responses also provide optional `mapped_country_code`: exhaustive country counts for the same DISTINCT facility representatives whose precision is `exact`, `source_reported` or `approximate`. Their sum equals the mapped precision total, so clients can count mapped countries without separate precision queries. The field is omitted rather than truncated if its country bound is exceeded. All counts follow current suppression; the server cache checks release, content and restriction identity before reuse.

Unfiltered responses also carry paired `meta.manifest_sha256` and `meta.suppression_generation` fields from the same repeatable-read snapshot as the counts. Canonical manifest integrity is checked before cache lookup. This fresh, no-store response can supply authoritative release-bound totals in one request; older APIs may omit both identity fields.

Adding `format=compact` to the map-feed request returns `application/json`
with `data.format=compact-v1`, repeated-value dictionaries and seven-element
point tuples. The tuple is `[UUID, longitude, latitude, source index,
display-category index, category-index array, precision index]`; weight is one.
Metadata and eligible point membership match the default GeoJSON format.
See [the read-path decision](../performance/v2-public-projection-read-path.md)
for startup warming, identity checks and cache limits.

Location-list `meta.total_count`, when present, reports all eligible facilities
matching the request filters before pagination. The map requests 20-row pages;
that choice does not narrow the API's existing page-size contract.
For text searches other than UUID lookup, `defer_total=true` requests the
page without the total or an inline map mask. Use the same release and filters
with `/api/v2/map/matches` to retrieve the exact total separately.

Pagination is deterministic and bounded (`limit` defaults to 100 and is capped at
1,000). `cursor` is the preferred continuation mechanism and contains the last
returned `facility_id`. `offset` remains supported for compatibility (default 0,
bounded to 1,000,000); `cursor` and `offset` cannot be combined. Bbox uses
`min_lon`, `min_lat`, `max_lon`, and `max_lat`; radius uses `latitude`,
`longitude`, and `radius_km`; a request cannot use both spatial forms.

Opt-in text searches use `search_mode=words` or `search_mode=fuzzy`. Omitted or
`literal` retains the existing substring search and UUID cursor. Ranked modes
require every normalized search term, regardless of word order, across the
allowlisted public text and latest taxonomy. Case and accents are folded only
for matching; displayed source text is unchanged. Partial words rank below
whole-word matches. Fuzzy mode includes the complete words-mode cohort followed
by approximate matches; only alphabetic terms of at least five characters may
use spelling similarity. Numeric tokens remain whole-token matches and a full
record UUID remains an exact record lookup. Ranked queries accept at most
sixteen words under the existing query-length bound.

Ranked rows carry optional `search_match=exact|words|partial|similar`, describing
text matching rather than evidence quality. Results choose the best eligible
matching observation per facility after all filters and live suppression, then
order by integer relevance descending and facility UUID ascending. Their opaque
`s1` cursor binds the query, matching mode, filters, release, manifest and current
suppression generation. Do not construct it or reuse it with another query or
snapshot; incompatible cursors return `400 invalid_cursor`.

`include_total=false` skips expensive counting and any inline map mask. Deferred
`total_count` is absent, never null or inferred from a page size; cheap cached
totals may still be returned. Ranked metadata includes `count_state`,
`search_mode`, `manifest_sha256` and `suppression_generation`, even for empty
pages. `include_total` takes precedence over the compatibility `defer_total`
option. Request `/api/v2/map/matches` separately with the same release, matching
mode and filters to obtain the complete mapped IDs and exact total, including
unmapped matches. That endpoint rejects pagination and both count-shaping flags.
These transient responses use `Cache-Control: no-store`.

Clients should treat `(profile, release_id, ruleset_version, query)` as the
logical snapshot key and send the displayed `release_id` on list and detail
requests. A pinned list/detail only serves that currently promoted eligible
release/profile. If it has been withdrawn, the API returns `410 release_unavailable`;
if a detail is absent or currently suppressed, it returns `404 location_not_found`.
Clients discard or refresh cursor pages when release metadata changes. Current
suppression is authoritative on every read, including filtered results,
exports, history, reimports, and restores.

## Community intake

These separate routes are disabled by default. Development uses the loopback
setup; production requires explicit enablement and the separately restricted
community database connection in the production runbook. They do not change
V2 location DTOs or curated release membership. The machine contract includes a
`community_pilot` boundary; [development](../development.md#local-community-contribution-pilot)
owns setup and maintenance, and [governance](../governance/user-submitted-data.md)
owns submission/publication boundaries; the production runbook owns actual
role separation, retention and deployment settings.

| Route | Access and response |
| --- | --- |
| `POST /api/community/submissions` | Bounded JSON, five record-contribution kinds plus separate bug-report intake; returns ID, one-time receipt secret and `received`. Contact and optional boolean email_updates opt-in stored separately. No source-URL fetching or automatic publication. |
| `POST /api/community/status` | ID and secret in JSON body only; returns processing status and, when currently eligible, a community record link. Invalid/expired/revoked credentials use generic 404. |
| `GET /api/private/community/submissions` | Operator bearer; pending by default, optional `status`, `kind`, title/author `q`, `sort=oldest\|newest`, `after` and limit 1–50. Returns submissions with author_role, global pending_count, filtered matching_count, next_cursor and current operator `{id,label,posting_enabled,public_name}`. Omits contact address and receipt credentials. |
| `POST /api/private/community/posts` | Explicitly posting-enabled named operator bearer; `{request_id:UUID,submission:normal intake}` for general/facility/evidence/reply. Uses configured public_name. Creates a private draft for normal review/approval. Returns 201, or 200 for an exact retained retry, with submission_id, status and review_token; no visitor receipt. Changed payload/operator or erased draft returns 409. Existing intake bounds, caps and thread gates apply. |
| `GET /api/private/community/submissions/{id}/history` | Operator bearer; newest-first payload-free decision events with limit 1–50 (default 20), `before`, and next_cursor. Unknown submission or unauthorized request returns 404. |
| `POST /api/private/community/submissions/{id}/disposition` | Operator actions `hold`, `screen`, `reject`, `restrict`, `remove`, `link_community`; fixed reason categories. Screen is privacy screening, never factual endorsement. |
| `POST /api/private/community/submissions/{id}/reply` | Operator bearer, valid opted-in contact and enabled email delivery. Bounded JSON with request_id UUID and message up to 2,000 UTF-8 bytes. Returns 202 if queued, with deduplication by request ID for the delivery window. |
| `POST /api/private/community/maintenance` | Operator-only aggregate expiry counts. Clears expired contact/claims and hashes; preserves decision tombstones/events. Requires an external maintenance schedule. |
| `GET /api/community/claims` and `GET /api/community/claims/{id}` | Separately enabled, explicit `profile=community` and release ID. Live eligible release links only; persistent warning, unreviewed/not-approved metadata, separate linked-claim count. List fails closed above 500 linked candidates. |

Intake bodies are limited to 12 KiB and deny unknown fields. Facility tips
require a label and primary activity; country, source URL and observation date are optional. Evidence requires a target
UUID and either a source URL or description;
correction and privacy/removal require target UUID/description; duplicates
require two distinct UUIDs. All require `consent=true`. Optional fields have
server bounds: label/locality/activity 160 bytes, location text 1,000,
description 2,000, source URL 2,048, contact 254 and ISO observation date.
Omitted country remains unknown; a supplied country must be an ISO alpha-2 code.
The intake alias `unknown` is accepted and normalized to an omitted stored field.
The UI presents country names rather than requiring contributors to know codes.

Reviewed public posts/replies include `author_role=community|moderator`, derived
from immutable server-recorded authorship. Moderator approval and a display name
never grant moderator authorship. Operator IDs, authoring fingerprints and tokens
remain private. Existing posts default to community; no retroactive badge is inferred.
Omitted source remains unknown and is not fabricated or fetched.
The UI accepts optional `contact_email` for private contribution follow-up;
it is stored separately and excluded from receipt, status, operator queue and
public claim responses. It is not email authentication or a notification
subscription by itself. No receipt recovery endpoint exists. With enabled email,
`email_updates:true` permits private status and moderator follow-up mail.
New forms additionally send `email_consent_version:"until-opt-out-v1"` after
displaying the updated disclosure: that permission lasts until opt-out. The
version requires an opted-in contact, stays outside claims/public DTOs and is
bound into moderator retry fingerprints. Omitted versions retain the configured
bounded contact deadline. Raw claims and tracking keep their separate deadline.
Coordinates must be a finite in-range pair and remain private; precision is
`unknown|exact|coarse|unmapped`, input method `manual_pin|text|unknown`.
There are no files, contributor accounts or cookie sessions.

`link_community` consumes a source-record UUID in `community_record_id`, not
the facility UUID. It requires a screened case and an already released,
privacy-passed, unreviewed community source record. The public DTO's `record_id`
is the facility UUID and its link pins that community release. Privacy requests
cannot be linked. Removing a submission revokes its receipt and clears its
payload/contact/link; removal of its target record is a separate suppression
operation. No intake route creates source records, release members or map pins.

Responses use `no-store` and `no-referrer`, including errors/preflight/outer
rate-limit responses. Disabled/unauthorized operator routes return 404; invalid
input 400, admission limit 429, unavailable storage/projection 503. Client errors
use static messages and do not echo submitted data. There is no retry/idempotency
contract yet. A lost success response may require a new report; do not retry
blindly. Production serving and community roles are separate; follow the
[production runbook](../deployment/production-operations.md) for grants and
submission-specific recovery checks, not the original pilot's shared-pool setup.

## Experimental local encrypted inbox (separate from V2 data)

Default-off; `production` startup rejects enablement. This is not an alternate
publication API. Existing plaintext community routes and their DTOs are unchanged.
The protocol is `uec-openpgp-inbox-v1`; the client, not this relay, validates
OpenPGP keys, signatures and signed message context. No files/email are supported.

| Route | Request and response |
| --- | --- |
| `GET /api/community/secure/capabilities` | Disabled pilot: `enabled:false`; enabled local pilot: `enabled:true`, `mode:embedded_sdk`, `provider:openpgpjs-self-hosted`, `security_status:experimental_local_only`, `protocol`, reviewer public key/fingerprint, `replies:true`, `email_alerts:false`, `max_ciphertext_bytes:98304`. Parent intake disabled: 404. |
| `POST /api/community/secure/submissions` | `case_id`, `initial_message_id` UUIDs; `kind` facility/evidence/correction/duplicate/privacy_removal/bug; `protocol`; `access_secret` lowercase hex64; `contributor_public_key`, `contributor_fingerprint`, `reviewer_fingerprint`, `ciphertext`. Returns 201, or 200 for an identical active-case retry, with `case_id,status,created_at,expires_at`. |
| `POST /api/community/secure/inbox` | `case_id,access_secret`; returns case `kind,status`, both public keys/fingerprints, `created_at,updated_at,expires_at`, and `messages` ordered by `ordinal`, each containing `message_id,ordinal,author,ciphertext,created_at`. Does not return the access secret/hash. |
| `POST /api/community/secure/messages` | `case_id,access_secret,message_id,ciphertext`; returns 201, or 200 for an identical retry, with `case_id,message_id,status:stored`. |
| `GET /api/private/community/secure/queue` | Distinct operator bearer; returns `cases`, at most 20 active unexpired case metadata rows, oldest first; no message plaintext, access hash or private keys. |
| `POST /api/private/community/secure/inbox` | Operator bearer and `case_id`; same ciphertext inbox DTO as contributor read. |
| `POST /api/private/community/secure/messages` | Operator bearer; `case_id,message_id,reviewer_fingerprint,ciphertext`; same stored-message response. The client must independently verify the reviewer's signature. |
| `POST /api/private/community/secure/disposition` | Operator bearer; `case_id,status` in `in_review,needs_information,closed,removed`. Closed cases remain readable until expiry but reject new messages. Removal erases ciphertext, keys and access hash; cannot reopen removed cases. |
| `POST /api/private/community/secure/maintenance` | Operator bearer; returns aggregate `expired,purged` counts. Clears expired ciphertext/access and purges removed metadata/events after configured retention. |

JSON denies unknown fields and is bounded to 128 KiB; each public key is at
most 16 KiB, full fingerprints are lowercase hex40/64, and each armored message
is at most 98,304 bytes. There are at most 32 messages including the submission
and 64 MiB of ciphertext across the relay. Admission caps are shared with legacy
intake under one database lock. Identical message IDs with changed author or
ciphertext return 409. Wrong/expired credentials and unauthorized operator
access return generic 404; input 400, body size 413, capacity/rate 429, storage
failure 503, using the existing V2 error envelope and no-store/no-referrer.
Removed metadata may later be purged; this is not a durable replay/freshness
guarantee. The [contribution contract](../governance/user-submitted-data.md)
owns recovery, independent reviewer pinning and current security limits.

## Public cached map tiles

This is the MVT artifact endpoint contract, not an instruction to replace the
current frontend point-feed/clustering path. Follow the active renderer and
[frontend guide](../frontend/README.md) when changing map behavior.

An eligible map release carries a versioned `map_artifact` object. It identifies
the release and profile, generation time, current suppression generation,
attribution, bounds, zoom range, immutable XYZ `.mvt` URL template, the sole
source layer (`uec_map`), feature schema version, per-tile SHA-256/ETag values,
and bounded cache policy. Fetch tile bytes from
`GET /api/v2/releases/{release_id}/map/tiles/{z}/{x}/{y}.mvt?profile={profile}`.
The route verifies the active release/profile, canonical manifest, current
suppression generation, and the requested tile checksum before returning MVT.
Manifest and tile responses use ETags and
`Cache-Control: public, max-age=0, must-revalidate`, so stored bytes can be
reused only after the current eligibility check succeeds. Tile properties are restricted to `feature_key`,
`kind`, `count`, `exact_count`, `coarse_count`, `next_zoom`, optional exact-leaf
`record_id`, and `category_key`; geometry carries location. Names, evidence,
addresses, and tokens are never tile properties. Server-side aggregation
provides low-zoom clusters; MapLibre native clustering is not applied to this
vector source. Exact and coarse leaves remain distinct. Coarse leaves are
uncertainty aggregates and never resolve as exact records. Unmapped records
remain list/search-only.

Tiles are release/profile scoped immutable artifacts and become available only
after promotion. A cached tile may be used for first paint only after the
client has confirmed that its release and suppression generation remain
eligible; stale cached bytes alone are not authorization to display a feature.
List and detail calls pin to the displayed release/profile, and current
suppression can make an old record return 404 or withdraw a release with 410.

List and detail metadata use the same coverage scope. Their source identifiers, source URL, retrieval timestamp, review state, release, and ruleset remain record-level provenance; they do not establish a story-wide denominator or an animal count. Detail responses may additionally contain only release-built, source-native allowlisted fields: `alternate_names` (including a normalized `dba_names` string), affirmative/negative `species_slaughtered` and `processing_activities` maps, ordinal `source_volume_categories` with provenance (including normalized `activity_volume_codes`), and establishment/native-activity identifiers, grant date, code and label. Unknown fields are absent. List and map payloads remain minimal; detail never reads or exposes raw/source fields, street addresses, or contact fields. Narrative aggregate claims must come from a separately sourced, dated editorial ledger.

The current wire intentionally stops at the fields listed in
[v2-location.schema.json](v2-location.schema.json). It does not promise
evidence content hashes, source publication/effective dates or availability
status, geocoder provider/query/precision metadata, independent review-event
identifiers/scopes/dates/outcomes, or richer release-scoped approval metadata.
Those are tracked as explicit deferred gaps in the
[contract gap ledger](v2-product-convergence-gap-ledger.json), not
silently inferred from the current fields.

### General discussions and submission email preferences

Plaintext intake accepts `kind=general`: required title/message, optional public
username, source links, private note, country and contact; no facility, coordinates,
activity or observation date. Approved general roots have null facility/release
anchors and `review_outcome=not_applicable`, `factual_review_status=not-applicable`.
Their public response follows `reviewed-contribution.schema.json`; other kinds
retain existing factual outcomes. Moderated replies and report/thread controls
also accept eligible general parents. General posts never create dataset records.

`POST /api/community/email/unsubscribe` accepts only `submission_id` UUID and
`token` lowercase hex64. The independent HMAC capability is delivered privately
in a fragment link; never send it in an HTTP query. A valid request is idempotent
and returns `{unsubscribed:true}`, deletes that contact and cancels recipient jobs.
It does not change submission content/status, tracking or public versions. Invalid
credentials are a generic 404. An email preferences GET does not mutate state.

### Confirmed post subscriptions (default off)

With `UEC_COMMUNITY_SUBSCRIPTIONS_ENABLED=true`, capabilities additionally return
`thread_updates_enabled:true`. Public-post/reply intake may include
`thread_updates:true` with `email_updates:true`, `contact_email`, publication
consent and an optional supported `email_locale` (default `en`). Private reports
cannot subscribe. These fields are excluded from the stored claim/public DTOs;
consent and address are private subscription data. Visitor receipts additionally
return `thread_updates_pending:true` when a confirmation was queued.

`POST /api/community/subscriptions/confirm` and `/unsubscribe` accept only
`subscription_id` UUID and `token` hex64 in the JSON body, returning respectively
`{confirmed:true}` and `{unsubscribed:true}`. Separate purpose-bound capabilities
are delivered in fragment links. GET never changes consent. Confirmation is
idempotent. New confirmations last until opt-out; existing legacy expiry dates
are never extended by repeated confirmation. Invalid, removed or
expired confirmations return generic 404; a valid unsubscribe remains idempotent.

`POST /api/community/subscriptions` accepts `submission_id`, `receipt_secret` and
optional `locale`. A valid, unexpired private visitor receipt, public-post consent
and retained opted-in contact may request/retry a confirmation. Repeating an
unexpired pending/confirmed request does not enqueue more mail. Admission is
bounded to three new confirmations per address/day and 10,000 retained follows.

`POST /api/community/email/events` accepts raw provider webhook bodies up to
32 KiB. Verify the signature and five-minute timestamp window before processing;
deduplicate event IDs. Bounce, complaint and suppression events cancel matching
private subscriptions/jobs and status contacts/recipient jobs. No webhook body
or recipient list is logged/retained.

Only first publication of a new reply records an event; approval retries and
edits do not. A bounded worker groups replies for ten minutes and shares the
existing sending budget. It checks current thread/reply/source eligibility and
consent before sending. Emails contain a localized notice and public thread link,
without reply bodies. Subscriber identities/counts never enter public thread DTOs.

Private queue rows add `private_payload_expires_at` and `expiry_warning` for
unresolved retained payloads within 30 days of expiry. Private operations health
adds queue `expiring_soon` and optional email `budget` with `daily_used`,
`monthly_used`, `daily_cap`, `monthly_cap` (conservative sending-attempt counts).
No address, preference credential or email body is returned by those endpoints.
