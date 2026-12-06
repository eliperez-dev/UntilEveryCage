# V2 API contract

Reviewed contributions use `GET /api/community/contributions` and
`GET /api/community/contributions/{contribution_id}`. Lists accept optional
`facility_id`, `release_id`, uppercase two-letter `country`, `limit` (1–50;
default 20), and opaque `before`. They return `contributions` and nullable
`next_cursor`, newest publication first. Detail returns one approved version.
Both use no-store and current source suppression; unavailable direct links
return 404. Public access requires enabled intake and public-community access.

Versions contain `contribution_id`, `version`, `title`, `body`, `source_urls`,
nullable `observed_on`, `published_at`, `reviewed_at`, `review_outcome`,
`review_summary`, `reviewer_role`, facility ID/name/country/locality, and an
eligible `release_id`. Independent labels are `origin=community-submitted`,
`publication_status=moderator-approved`, `factual_review_status=project-reviewed`
and `dataset_approval=separate`. Raw intake, submission IDs, private supporting
notes, contact and receipt credentials are never returned.

`POST /api/private/community/submissions/{submission_id}/publish` requires the
operator bearer token, screened evidence and explicit publication permission.
Its allowlisted body is `title` (160 bytes), `body` (8000), up to eight
`source_urls`, optional `observed_on`/`target_release_id`, `review_outcome`
(`corroborated`, `inconclusive`, `disputed`) and `review_summary` (2000).
It returns the stable `contribution_id`, `version` and public fragment URL.
Existing disposition endpoints handle screening, re-review and withdrawal.
Intake optionally accepts `title`, `source_urls`, `publication_consent`, and
`private_note`; omitted publication permission means private-only. Tracking
may return `public_contribution_url` after current public eligibility checks.
No public submission-to-publication or reply endpoint is provided.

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

Both routes accept `us_state`, an ISO 3166-2 code such as `US-OH`. The
spatial filter uses eligible public display points and generalized Natural Earth
state boundaries. Records without a public map point are excluded from state
search. Text search (`q`) requires three consecutive letters or digits, or two
consecutive Han characters, and allows up to 120 UTF-8 bytes. If filtered search
is busy or exceeds its database time budget, the API returns `503`.

Researchers may request `GET /api/v2/locations.csv?profile=official` (or another explicit supported profile). Without `limit`, the export returns every eligible row in the selected release/profile. Supplying `limit=1..1000` explicitly opts into the first deterministic UUID-ordered page; `X-UEC-Export-Total-Count`, `X-UEC-Export-Returned-Count`, and `X-UEC-Export-Truncated` disclose the current eligible total and whether the explicit bound omitted rows. It uses deterministic CSV columns and escaping, contains only the selected public projection, and includes `release_profile`, `release_id`, and `manifest_sha256` on every row plus matching response headers. Community exports retain their unreviewed/not-approved warning. It is unavailable when no eligible release with a manifest exists; it never exposes raw evidence or restricted records. `release_id` pins the export to an eligible promoted or retained historical release in the selected profile. CSV does not apply discovery filters or cursor pagination; use paginated location JSON for filtered queries.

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

Location-list `meta.total_count` reports all eligible facilities matching the
request filters before pagination. The frontend offers 25/50/100-row pages;
those UI choices do not narrow the API's existing page-size contract.

Pagination is deterministic and bounded (`limit` defaults to 100 and is capped at
1,000). `cursor` is the preferred continuation mechanism and contains the last
returned `facility_id`. `offset` remains supported for compatibility (default 0,
bounded to 1,000,000); `cursor` and `offset` cannot be combined. Bbox uses
`min_lon`, `min_lat`, `max_lon`, and `max_lat`; radius uses `latitude`,
`longitude`, and `radius_km`; a request cannot use both spatial forms.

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
| `GET /api/private/community/submissions` | Distinct bearer operator credential; pending by default, optional status filter, limit 1–50. Restricted claim fields with email_reply_available when an opted-in contact can receive mail. Omits address, receipt hash and receipt secret. |
| `POST /api/private/community/submissions/{id}/disposition` | Operator actions `hold`, `screen`, `reject`, `restrict`, `remove`, `link_community`; fixed reason categories. Screen is privacy screening, never factual endorsement. |
| `POST /api/private/community/submissions/{id}/reply` | Operator bearer, valid opted-in contact and enabled email delivery. Bounded JSON with request_id UUID and message up to 2,000 UTF-8 bytes. Returns 202 if queued, with deduplication by request ID for the delivery window. |
| `POST /api/private/community/maintenance` | Operator-only aggregate expiry counts. Clears expired contact/claims and hashes; preserves decision tombstones/events. Requires an external maintenance schedule. |
| `GET /api/community/claims` and `GET /api/community/claims/{id}` | Separately enabled, explicit `profile=community` and release ID. Live eligible release links only; persistent warning, unreviewed/not-approved metadata, separate linked-claim count. List fails closed above 500 linked candidates. |

Intake bodies are limited to 12 KiB and deny unknown fields. Facility tips
require a label; country and source URL are optional. Evidence requires a target
UUID and either a source URL or description;
correction and privacy/removal require target UUID/description; duplicates
require two distinct UUIDs. All require `consent=true`. Optional fields have
server bounds: label/locality/activity 160 bytes, location text 1,000,
description 2,000, source URL 2,048, contact 254 and ISO observation date.
Omitted country remains unknown; a supplied country must be an ISO alpha-2 code.
The intake alias `unknown` is accepted and normalized to an omitted stored field.
The UI presents country names rather than requiring contributors to know codes.
Omitted source remains unknown and is not fabricated or fetched.
The UI accepts optional `contact_email` for private contribution follow-up;
it is stored separately and excluded from receipt, status, operator queue and
public claim responses. It is not email authentication or a notification
subscription. No delivery or receipt recovery endpoint exists. Contact expiry
continues to use the explicitly configured retention period.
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
