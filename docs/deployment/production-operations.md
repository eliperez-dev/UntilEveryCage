# Operations

For a code deployment, check GitHub CI for the pushed `eli/v2` revision, then
check the [Render deploy history](https://dashboard.render.com/web/srv-dbalq2nbtjjs73flolmg/deploys)
for that exact revision to become live. Production auto-deploys after CI passes.
After rollout, check [readiness](https://untileverycage.onrender.com/health/ready),
then open the live map, search for a known facility, and select it on the map.
Dataset activation is a separate operation with its own checks below.

For an outage, start with [incident response](#incident-response). For source
refreshes and geocoding, see [source operations](../architecture/source-operations.md)
and the [geocoding worker guide](../geocoding-worker.md).
For the local operator surface, use the [private environment reference](private-environment.md)
and [preview protocol](dev-preview.md). Geocoding design is documented in the
[enrichment contract](../async-location-enrichment-contract.md); source
implementation starts at [pipeline onboarding](../../pipeline/ONBOARDING.md).

For the requested domain transition, use the [launch checklist](launch-plan.md).
For public features and routine moderation, use the
[user and operator manual](user-operator-manual.md). This runbook remains the
configuration, deployment and recovery reference.

For a later dataset update, follow the
[source refresh and release runbook](data-refresh-runbook.md) before changing
the serving database or its trusted manifest.

Status: production operations procedure. Current verified Render deployment
state and remaining acceptance work live in [product readiness](../PRODUCT-READINESS.md).
This procedure is not evidence that the service is hosted, that a reviewer is
staffed, or that
any retention period, response SLA, backup destination, or provider control has
been verified.

The service is allowed to bind in production only after the independent
restriction-ledger replay state and trusted release-manifest digest pass the
startup gate. A failed gate, failed readiness check, stale release projection,
or unsafe proxy configuration leaves the service stopped. A development
process may start without a database so that static UI work remains possible,
but `/health/ready` and database-backed APIs remain unavailable; this is an
intentional degraded state, not a publication fallback.

Production also warms the current official release's authoritative facet cache
before opening the HTTP listener. A failed warmup stops startup; the compact map
feed warms in the background afterward. The `startup_facets_warmup` event records
the outcome and duration without record data.

## Optional basic analytics

Plausible is off unless the public build has `VITE_PLAUSIBLE_DOMAIN` set.
To enable it:

1. Create a Plausible account and add **untileverycage.org**, without a protocol
   or `www`. Choose the reporting timezone you want.
2. In Render's web-service Environment settings, add
   `VITE_PLAUSIBLE_DOMAIN=untileverycage.org`, then rebuild/deploy. This is a
   public site identifier, not an API key. Render passes it to the Docker build;
   changing it requires a new build. Leave it empty to disable analytics.
3. In Plausible, add custom event goals named exactly **Data download clicked**
   and **Public contribution sent**. No tracker snippet, API key, automatic
   form/download tracking or hash-route tracking should be added.
4. After the domain cutover, visit the new domain and check its Plausible
   dashboard. Requests are deliberately disabled on localhost, private previews
   and the Render preview address when the configured domain is the main site.

The application uses the documented [Events API](https://plausible.io/docs/events-api).
Page URLs are fixed labels such as `/map`, `/record` and `/data`, without IDs,
queries or fragments. Referrers include only the website hostname. It counts
download clicks, not completed transfers; a public-contribution event follows
successful intake, not moderator publication. Private queues, tracking/email
links, problem reports and private form contents are excluded. Browser Do Not
Track and Global Privacy Control disable requests. Blocking/failing analytics
does not affect normal operation; no retries or ad-blocker bypass is used.

Plausible still receives the network IP and browser headers and uses its own
daily visitor-counting/session method; this is not a claim of anonymous network
access or zero provider retention. See the [visitor privacy inventory](../governance/visitor-privacy-inventory.md)
and [Plausible data policy](https://plausible.io/data-policy). Keep dashboard
access private and review actual provider retention/account settings when
activating it. Account setup and real dashboard delivery are separate from the
mocked transport tests; a 202 response alone is not proof of dashboard ingestion.

## Configuration preflight

Set secrets through the deployment platform's secret store or an equivalent
private mechanism. Do not put them in the repository, image, command history,
URLs, browser bundles, diagnostics, or logs.

Production database pools require certificate-verified TLS, including the
restricted community pool. The runtime overrides URL `sslmode=disable` or
`sslmode=prefer` with `require`; a database without TLS cannot be used in
production. Development retains its local non-TLS connection behavior.

For Render private-network Postgres, provision the exact server certificate's
SHA-256 DER fingerprint in `UEC_DATABASE_TLS_CERT_SHA256` and, independently,
`UEC_COMMUNITY_DATABASE_TLS_CERT_SHA256`. Each value is 64 hexadecimal characters.
Obtain the certificate through an authenticated Render job or trusted operator
channel before configuring the pin; never learn or replace it automatically
from an unauthenticated connection. Use the internal hostname with the existing
database name and least-privilege role. Private certificates can be self-signed
without DNS SANs: the exact peer pin authenticates the server, the certificate's
validity period is checked, and normal TLS handshake signatures prove key
possession. An unknown, changed, expired or malformed certificate fails closed.
Without a pin, normal public-CA and hostname verification remains in effect.

Record the pin and certificate expiry in the private deployment record. Before
a provider certificate rotation, capture and authenticate the replacement,
update the relevant secret-store pin and redeploy. Do not disable verification
to recover connectivity. A rollback to a binary without pin support also needs
the certificate-verified external connection URLs restored before deployment.

For rate limiting, forwarded client addresses are trusted only behind the
configured proxy networks. Walk the forwarded chain from the right, skipping
trusted proxies; the first untrusted hop is the client. The edge proxy must
append the connecting address or replace untrusted incoming headers. Never
configure all client networks as trusted proxies.

| Variable | Production requirement | Failure behavior |
| --- | --- | --- |
| `UEC_RUNTIME_MODE` | `production` | Startup exits before bind. |
| `UEC_DATABASE_URL` | Non-empty `postgres://` or `postgresql://` URL without whitespace. | Startup exits before bind. |
| `UEC_COMMUNITY_ENABLED` | `true` only after the restricted community role, retention decision, staffed private queue, and maintenance caller are ready; otherwise unset or `false`. | Enabled intake without its restricted URL exits before bind. |
| `UEC_COMMUNITY_DATABASE_URL` | Non-empty `postgres://` or `postgresql://` URL without whitespace for the restricted community runtime role; it must not be the public serving-role credential. | Enabled intake exits before bind. |
| `UEC_COMMUNITY_OPERATOR_TOKEN` / `UEC_COMMUNITY_OPERATOR_TOKENS` | Legacy 32–512 byte secrets. The singular setting accepts one token; the plural setting accepts a JSON array of 1–32 strings. Optional when named credentials are configured. | Invalid configuration or no credential in any setting exits before bind. |
| `UEC_COMMUNITY_OPERATORS` | Optional JSON array of `{id,label,token,public_name?}` objects for private moderator attribution. Only named credentials with a valid explicit public_name may author moderator posts/replies. This may replace or coexist with legacy token settings; at least one credential is required overall. | Invalid or conflicting identities exit before bind. |
| `UEC_COMMUNITY_RETENTION_DAYS`, `UEC_COMMUNITY_CONTACT_RETENTION_DAYS`, `UEC_COMMUNITY_RECEIPT_DAYS` | Positive, approved bounded retention values; contact and receipt values cannot exceed claim retention. | Enabled intake exits before bind. |
| `UEC_COMMUNITY_DAILY_INTAKE_CAP`, `UEC_COMMUNITY_PENDING_CAP` | Positive approved abuse/backlog caps (at most 1,000 daily and 10,000 pending). | Enabled intake exits before bind. |
| `UEC_COMMUNITY_PUBLIC_ENABLED` | `false`/unset unless separately approving the already-screened linkage-read surface; it never publishes new intake content. | Invalid enabled/disabled combination exits before bind. |
| `PORT` | Non-zero TCP port; defaults to `8000`. | Startup exits before bind. |
| `UEC_BIND_HOST` | Valid IP address; defaults to `0.0.0.0` in production. | Startup exits before bind. |
| `UEC_CORS_ORIGINS` | One or more exact bare `http(s)` origins, comma-separated; no wildcard. | Startup exits before bind. |
| `UEC_TRUST_PROXY` | Explicit `true` or `false`. | Startup exits before bind. |
| `UEC_TRUSTED_PROXY_CIDRS` | Required and limited to the reverse-proxy networks when proxy trust is `true`; absent otherwise. | Startup exits before bind. |
| `UEC_RESTRICTION_LEDGER_PATH` | Separate current private ledger. | Startup exits before bind. |
| `UEC_RESTORED_RESTRICTION_SNAPSHOT_PATH` | Separate post-replay row-free snapshot. | Startup exits before bind. |
| `UEC_RELEASE_MANIFEST_PATH` | Trusted manifest for the release being served. | Startup exits before bind. |
| `UEC_RELEASE_MANIFEST_SHA256` | 64 lowercase hexadecimal trusted digest. | Startup exits before bind. |

The legacy singular `UEC_CORS_ORIGIN` is accepted only for compatibility and
must not conflict with `UEC_CORS_ORIGINS`. Candidate/test-release settings are
development-only and must never be set in production.

Give each operator a separate random token through the private secret store.
Both operator settings may coexist during rotation; duplicate tokens are
deduplicated, with at most 32 distinct accepted values. Remove a token from both
settings and restart the service to revoke it. Every accepted token has the same
operator permissions; these are credentials, not accounts or separate roles.
For attributed decisions, configure `UEC_COMMUNITY_OPERATORS` with stable opaque
IDs (1–64 ASCII letters, digits, dots, underscores or hyphens, starting with a
letter/digit), private labels (1–80 characters) and independent tokens. A label
is an operator alias, not a public contributor identity. Up to 32 distinct
credentials are accepted overall. Rotation may configure two tokens with the
same ID and label; conflicting labels for one ID or one token mapped to two IDs
fail startup. Tokens present in both named and legacy settings resolve to their
named identity. Credentials configured only through legacy settings still work
but their decisions remain unattributed. Never derive or backfill identities
from token hashes. New private decision events retain the ID and label at the
time of the decision; historical events remain unchanged. The audit endpoint
contains no submitted text, contact details or credentials.
Invalid plural configuration fails startup even when the singular token is set.
Never expose the token list in the browser or in a public capabilities response.

For the existing loopback development pilot only, an enabled community service
may omit `UEC_COMMUNITY_DATABASE_URL` and reuse `UEC_DATABASE_URL`; this keeps
the disposable pilot harness compatible. Production never uses that fallback:
it requires the separate URL and performs `current_user` checks at startup to
reject a community URL authenticated as the serving role.

### Restricted community runtime role

### Optional contribution email

Keep UEC_COMMUNITY_EMAIL_ENABLED=false until the sender and delivery tests
are ready. Apply migrations 122_community_email_outbox.sql and 131_community_email_limits.sql on the restricted
intake database and grant its runtime role SELECT, INSERT, UPDATE and DELETE
on uec.community_email_outbox. The public serving role has no access.

Set the following server-side Render environment values to enable delivery.

| Variable | Value |
| --- | --- |
| UEC_COMMUNITY_EMAIL_ENABLED | true |
| UEC_COMMUNITY_EMAIL_API_KEY | Send-only Resend API key |
| UEC_COMMUNITY_EMAIL_FROM | Mailbox address on a verified project sending domain |
| UEC_COMMUNITY_EMAIL_INBOX | Shared reviewer mailbox that receives alerts and replies |
| UEC_COMMUNITY_EMAIL_SITE_URL | HTTPS origin used in reviewer and preference links |
| UEC_COMMUNITY_EMAIL_UNSUBSCRIBE_KEY | Independent 32–512-byte secret; keep stable so existing preference links remain valid |
| UEC_COMMUNITY_EMAIL_DAILY_CAP | 90 sending attempts per UTC day |
| UEC_COMMUNITY_EMAIL_MONTHLY_CAP | 2700 sending attempts per UTC calendar month |

The API writes delivery jobs with accepted intake and decisions, and wakes
the worker after commit. Contributors who provide an address for updates
receive a confirmation containing their private tracking link. Subsequent
trackable status changes queue updates. A bounded background task in the
existing service sends through Resend over HTTPS. Resend receives the recipient,
subject and message needed for delivery. The confirmation link stays in the
restricted outbox until the job finishes or expires.
Send retries reuse a job key and stop inside the 24-hour queue window.
Migration 131 adds a private aggregate UTC sending budget. Grant the restricted
community role SELECT/INSERT/UPDATE/DELETE on that table; serving/PUBLIC receive
no access. All app mail shares the 90/day and 2700/month attempt caps; provider
retries count conservatively. Contributor status and moderator follow-ups take
priority over reviewer alerts. New never-attempted jobs can defer to the next UTC day/month
without consuming a delivery retry; contact expiry and removal still cancel them.
Migration 133 marks these new jobs separately. Legacy jobs preserve their original
payload and deadline. Each actual attempt first commits its quota reservation,
incremented attempt count and 30-second lease, then rechecks eligibility under
submission/outbox locks before sending. A crash cannot erase that reservation.
After the first reservation, the retry deadline is fixed to at most 24 hours:
quota deferral never extends it beyond Resend's idempotency-key window.
There are at most five reservations per job. Counts are conservative and include
reservations canceled before network delivery.
Budget counters older than 180 days are pruned by the worker. No provider plan
or overage setting is changed. Health shows aggregate budget use.
The unsubscribe signing key is separate from operator credentials and must be
backed up in the secret store; rotating it invalidates older preference links.
The worker clears completed bodies and logs only kind and result. Contact
expiry or deletion removes associated pending replies and status jobs.

Post subscriptions are **default off**. Local implementation does not enable
them on Render. Before deploying the new email-consent behavior, apply
`138_community_thread_subscriptions` and `139_community_email_consent_lifetime` to
the restricted intake database. Grant the restricted runtime role
`SELECT,INSERT,UPDATE,DELETE` on `uec.community_thread_subscriptions`,
`uec.community_thread_events`, `uec.community_thread_mail` and
`uec.community_thread_webhooks`, plus `USAGE` on
`uec.community_thread_events_seq_seq`. Grant nothing to the public serving role.
The narrow erasure trigger runs with its migration owner's rights and a fixed
search path, so older binaries can still erase affected subscriptions when
removing intake without gaining subscriber access. Keep its ownership separate
from the serving role and do not grant callers trigger creation/ownership rights.

Set `UEC_COMMUNITY_SUBSCRIPTIONS_ENABLED=true` only with public Community and
email delivery enabled and a valid `UEC_COMMUNITY_EMAIL_WEBHOOK_SECRET` from
the provider (base64 signing secret, optionally prefixed `whsec_`). Register
`/api/community/email/events` for bounce, complaint and suppression events.
Signatures are verified against raw bytes before parsing; event IDs are deduplicated.
Never enable open/click tracking for this feature. Preserve the existing
unsubscribe key because it also signs purpose-separated confirmation/preference
links. The same 90/day and 2700/month attempt budgets cover all queues; original
submission mail has priority. Startup validates the new restricted-role grants.

The same background task groups new approved replies for ten minutes, with at
most 100 digest jobs materialized per pass and one pending digest per follower.
Pending confirmation expires after 24 hours; new confirmed follows last until
opt-out, erasure or provider suppression. New status-email permissions require
`email_consent_version=until-opt-out-v1` and retain their contact until opt-out;
raw payload and tracking still expire after 180 days. Migration 139 never
extends an existing permission. Worker and explicit maintenance prune expired
follows, mail and seven-day event/webhook metadata. Actual sends reserve budget,
attempt and an immutable payload before networking, use a 30-second lease,
at most five attempts, and a fixed retry deadline within 24 hours. Completed
messages are cleared immediately. Health's existing mail counters include both
queues without exposing recipients or followed threads. Test confirmation,
grouping, opt-out/removal, quotas, source suppression, webhook replay and expiry
on a disposable v0 copy with a local fake provider before enabling real delivery.
Rollback can turn the subscription flag off while preserving the additive schema,
erasure trigger and restricted grants. This pauses new follows and digest sends;
opt-out, provider complaint handling and private expiry remain available. The
existing mail worker and authenticated maintenance still prune expired follows
when the role retains the required grants. If disabling all mail or Community,
keep a verified maintenance caller or arrange explicit private-data cleanup;
do not silently retain abandoned subscriber data indefinitely.
Pause via flags on the consent-aware binary. Do not roll back to a pre-139
binary while until-opt-out contacts exist: it does not understand null deadlines.

Test on the preview with approved test addresses. Confirm an alert, a
contributor status update and a reviewer reply, then confirm that replying
lands in the shared inbox. Check the opt-out path and provider failure.
Keep the provider key and receipt secrets out of the test transcript.

The encrypted inbox is a separate, default-off **local experiment**. Do not set
`UEC_COMMUNITY_SECURE_ENABLED=true` on Render: production startup rejects it.
Migration `099_community_encrypted_inbox.sql` adds restricted tables only and
does not enable a feature or publish data. For an assigned disposable loopback
test copy, configure the normal pilot plus `UEC_COMMUNITY_SECURE_ENABLED=true`,
`UEC_COMMUNITY_SECURE_REVIEWER_PUBLIC_KEY` (public armor only) and
`UEC_COMMUNITY_SECURE_REVIEWER_FINGERPRINT` (full lowercase fingerprint).
Independently configure the same trusted pin in the test client; a key and
fingerprint returned together by the relay are not an independent trust source.

Before any future restricted-role enablement, provision and verify only:
`SELECT,INSERT,UPDATE,DELETE` on `uec.community_secure_inboxes`,
`SELECT,INSERT,DELETE` on `uec.community_secure_messages`, and
`SELECT,INSERT` on `uec.community_secure_events`. Inbox deletion cascades its
events; direct event/message updates are rejected. Do not grant the serving
role these privileges. These grants have not been applied to Render.
Operator-authenticated `POST /api/private/community/secure/maintenance` returns
aggregate `expired`/`purged` counts. Ciphertext is erased on receipt expiry;
removed-case metadata/events are purged after configured retention days.
Schedule a caller before claiming idle enforcement. This is separate from
legacy maintenance. No reviewer private key, recovery file or recovery secret
belongs in the runtime, database or deployment secret store. Email is disabled.

Bug reports use the same restricted intake role and retention/capacity settings.
Apply `075_bug_report_intake.sql` before deploying bug-report support. This adds
the `bug` submission kind without changing the five record-contribution types;
`bug_reports_enabled` separately advertises support. Reports retain what happened,
expected behavior, reproduction steps and an optional manually entered page URL.
The private operator queue shows these fields. API and database checks prevent
bug reports from being linked or published as community facility claims. No
additional secret, role grant, public record, release or map row is needed.

The serving role configured by `UEC_DATABASE_URL` remains read-only and has no
access to contributor intake/contact tables. Create a separate
`uec_community_runtime` role (or equivalently restricted role) before setting
`UEC_COMMUNITY_ENABLED=true`. Grant it only `USAGE` on schema `uec`, then:

```sql
GRANT SELECT, INSERT, UPDATE ON uec.community_submissions TO uec_community_runtime;
GRANT SELECT, INSERT, UPDATE ON uec.community_maintenance_state TO uec_community_runtime;
GRANT SELECT ON uec.community_email_outbox TO uec_community_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON uec.community_email_send_budget TO uec_community_runtime;
GRANT SELECT, INSERT, DELETE ON uec.community_submission_contacts TO uec_community_runtime;
GRANT SELECT, INSERT ON uec.community_submission_events TO uec_community_runtime;
GRANT SELECT, INSERT, UPDATE ON uec.community_contributions TO uec_community_runtime;
GRANT SELECT, INSERT, DELETE ON uec.community_contribution_versions TO uec_community_runtime;
GRANT SELECT ON uec.map_facilities_public_discovery_read_model,
  uec.releases, uec.public_discovery_read_models, uec.release_manifests
  TO uec_community_runtime;
```

Do not grant this role `CREATE`, migration/schema ownership, sequence access,
or access to source records, observations, raw artifacts, geocoder tables,
curated release writes, or unrelated tables. It needs the four read-model
relations to verify eligible facility/source anchors for reviewed contributions
and that an operator-linked unreviewed claim already belongs to a currently
promoted, privacy-passed community release. It never
creates a source record, release member, graph edge, or map pin.

Migrations 123–125 add reviewed evidence, standalone new-facility posts and moderated replies with public display names.
Migration 129 separates retained moderation state from live source eligibility.
Reviewed evidence anchors, names, countries and visibility are resolved through
the read-only serving connection, so the restricted intake database can remain
separate and need not contain the current dataset. Public reads, approval/retry,
reply/report admission, tracking links and thread controls fail closed when an
anchored source is unavailable. Private original/approved review remains private.
Public feed scanning uses pages of at most 200 private candidates and checks at
most 20 pages per request; continuation cursors allow further scanning without
returning hidden post text. No serving metadata is copied into the intake store.

For an existing dedicated community database with the verified intake/bug-report
schema and already configured migration-122 email tables, use the migration
runner's explicit scope: `--only 123_reviewed_community_contributions
124_community_facility_posts 125_moderated_forum_replies 126_operator_review_audit
127_community_moderation_tools 128_community_approval_safety
129_community_private_visibility 130_general_community_posts
131_community_email_limits 132_community_180_day_retention
133_community_email_retry_window 134_community_moderator_authorship`. Verify those prerequisites and every recorded
checksum first. Do not replay unrelated graph/geocoding pipeline migrations or
reexecute an existing email schema merely because its original setup omitted a
ledger entry. Preserve that history; the selected runner does not rewrite it.
Full pipeline/disposable development databases still apply the full inventory.
`130_general_community_posts` adds general discussion posts and content-only review. Migration 132
extends every retained pre-launch contact and non-revoked receipt to 180 days from
submission, including retained expired windows; it never reconstructs erased data.
Set UEC_COMMUNITY_RETENTION_DAYS, UEC_COMMUNITY_CONTACT_RETENTION_DAYS and
UEC_COMMUNITY_RECEIPT_DAYS to 180, keep UEC_COMMUNITY_DAILY_INTAKE_CAP=200 and
set UEC_COMMUNITY_PENDING_CAP=2000. Apply schema/grants and save the new signing
key and budgets before deploying. Rehearse on a verified disposable v0 copy.
Migration 134 adds immutable private staff-authorship metadata and clears its
retry fingerprint when private content expires or is removed/restricted.
Existing table-level runtime grants cover the columns; no new public-role grant
is needed. Apply it before deploying moderator authoring. Add `public_name` only
to explicitly authorized human operator credentials, never the retention job's
credential. Rotation entries for one operator ID must agree on that public name.
Public output includes only `author_role=moderator|community`; operator IDs remain
private. Existing posts remain community-authored. To roll back to an older
binary that does not recognize public_name, first remove that optional key from
the named-operator setting, preserving tokens/IDs/labels; the additive schema can
remain. No account, verified visitor identity or subscription service is enabled.
Migration 126 adds nullable private decision attribution and review pagination
indexes. Apply it before deploying the attributed moderation backend. Existing
table-level restricted-role grants cover the added columns; no new public grant
or operator-table access is required.
Migration 127 adds private contribution reports, report resolution, reversible
thread closure, maintenance completion metadata and explicit email outcomes.
Apply it before this backend, and grant `SELECT,INSERT,UPDATE` on
`uec.community_maintenance_state` plus `SELECT` on `uec.community_email_outbox`
to the restricted community role even when email delivery is disabled. Existing
email-enabled roles retain their outbox write grants. Public serving roles must
not receive either grant. No scheduler or hosted configuration is installed by
the migration.

Authenticated `GET /api/private/community/health` reports aggregate waiting
submissions, active reports, retained email jobs and cleanup completion only.
Email counters are bounded by outbox retention; accepted means provider
acceptance, and legacy completed jobs may have unknown outcomes. This is not
a mail-delivery guarantee. `last_completed_at` records a committed explicit
maintenance call; `last_intake_cleanup_at` records opportunistic intake cleanup
separately. Null means no recorded run. A recent intake cleanup is not evidence
of an idle scheduler; verify the external caller independently. Manual and
scheduled explicit calls use the same endpoint and are not distinguished.

The invoker-only visibility function uses the same restricted-role table grants.
Topic removal also erases descendant public versions and private reply payloads,
contacts and receipt access, with payload-free cascade events.
New-facility posts publish only the moderator-previewed text, name,
country and locality; no dataset record or coordinates are created. Grant
them only to the restricted community runtime role, never the public serving
role. The version table deliberately has no UPDATE grant: ordinary edits
append versions, while explicit removal deletes retained public payloads.
The intake restriction/removal trigger needs the grants above so withdrawal
and version erasure commit together. Public contribution reads use this
restricted service connection and return only the approved version allowlist.
`UEC_COMMUNITY_PUBLIC_ENABLED=true` enables these reads as well as the legacy
community claim endpoints. Enabling intake alone does not publish submissions.
Before cutover, verify screened-consent checks, operator publication, tracking,
source suppression and withdrawal using a disposable v0 copy. Feature
development does not apply migrations or change permissions on hosting.

Use independent secret-store values for the community database URL and
operator token. The operator token authenticates the private maintainer queue;
it is not a contributor credential and must never be in URLs, logs, browser
storage, or the serving database credential. Schedule authenticated
`POST /api/private/community/maintenance` using the operator's restricted
secret mechanism and record only its aggregate result. The application does
not install a scheduler. Each accepted intake transaction opportunistically
applies the same expiry policy, but idle data is not deleted merely because
time passes; a periodic maintenance caller remains required before claiming
unattended retention enforcement. Record that limitation with the approved
retention and private-review process.

For a Render Python cron job, the repository provides a standard-library-only
caller: `python pipeline/scripts/maintenance/run-community-maintenance.py`.
Use branch `eli/v2`, build command `python --version` (Render requires a nonempty
command; no dependencies are installed), and the same region as the web
service. The production job `uec-community-retention` is configured in Oregon
with schedule `15 3 * * *` (03:15 UTC daily) and Python `3.14.10`. Set
`UEC_COMMUNITY_MAINTENANCE_ORIGIN` to the web service's bare HTTPS origin and
`UEC_COMMUNITY_MAINTENANCE_TOKEN` to an independent configured operator token
in the job's secret environment. No database connection belongs in this job.
The caller rejects redirects, makes at most three attempts on transient failures,
prints only the three cleanup counts and exits nonzero on failure. Configure
failure notifications and verify a manual run plus `maintenance.last_completed_at`
before claiming the scheduler is operational. Adding this command does not
create a Render job or change retention periods.

For a rollback to a binary that does not support production intake, first set
`UEC_COMMUNITY_ENABLED=false`, then deploy that binary with the matching release
controls. Keep the intake tables and restricted controls intact; disabling the
service is not permission to delete submissions. Re-enable intake only after
the supporting binary and its separate-role checks pass again.

## Deploy a release

1. Build the exact revision with locked dependencies (`cargo build --release
   --locked`) and retain the image/revision identifier in the private change
   record. Do not substitute a working tree or an unreviewed candidate.
2. Run the private environment gate from a clean checkout. Supply the current
   ledger, post-restore snapshot, trusted release manifest, and trusted
   manifest digest. The gate validates migration inventory and metadata but
   does not approve publication or copy sensitive rows.
3. Apply migrations using the deployment's migration procedure. Stop on any
   checksum or migration error; preserve the previous validated release and
   follow `docs/development.md` before considering a disposable local volume
   reset. Never edit migration history to bypass a checksum mismatch.
4. Build or select the named release projection through the existing release
   validation and approval workflow. Keep source origin, review, privacy,
   project approval, and publication state separate. Automated acquisition or
   a successful source check is not publication authorization.
5. Replay the current independent restriction ledger against the target
   database and write a fresh snapshot. Verify that the snapshot revision,
   digest, and opaque reference set match the ledger. Do this after any restore
   or release rebuild as well as during first deployment.
6. Start the service with the production variables. Confirm a
   `server_starting` event with no secret-bearing fields, then poll
   `/health/live` and `/health/ready`. Only route traffic after readiness is
   HTTP 200 and reports a migrated schema.
7. Perform bounded smoke checks through the public origin: the selected
   manifest endpoint, the default curated profile, and one known-safe detail
   path. Confirm current suppression is effective and that community claims do
   not appear in default results. Do not save response bodies containing real
   records in incident tickets or CI logs.
8. Record the revision, release ID/profile, manifest digest, migration
   inventory digest, ledger revision/digest, readiness result, and operator
   decision in the restricted change record. These identifiers are operational
   metadata; they do not establish factual accuracy or legal compliance.

### Municipality display supplement for October 31

Brazil's existing `release-2026-10-31` cohort contains 3,143 registrations.
The staged display supplement represents 3,133 of them in 1,482 municipalities;
the ten unresolved records remain unmapped. It adds no facility coordinates or
release members. Its private descriptor and payload are in
`data/staging/brazil-october-release-approved-20261206/`; those files are not committed.
The base manifest digest is
`2013988b0ec78d829ae74fb27fad82946812d5cfd660fba377cf2bc6fc28be18`.
The supplement artifact digest is
`b7c5ca3c3e4e39ca8ccb603e81b2d7f89061c894694f01ed0ca7f9cadb34ad15`.
Preparation is not a privacy, rights, geometry or publication approval. The
descriptor must contain the authorized reviewer's scoped decisions and method/
evidence references before activation; the default template is ineligible.

Use the normal deployment gates above and a verified disposable rehearsal first.
Apply only `130_release_municipality_components` on an existing serving database
after checking its recorded migration history. This is independent of the
community database's explicitly listed community-only migration scope above. Grant the actual read-only serving
role SELECT on `uec.public_municipality_reference_components`; do not grant it
access to either underlying ledger table. The approved payload lives in Postgres,
so Render needs no municipality artifact mount or candidate-preview setting.

With the target credential supplied privately through `UEC_DATABASE_URL`, run:

```powershell
python -m pipeline.sources.brazil.release_component `
  --descriptor data/staging/brazil-october-release-approved-20261206/municipality-reference-artifact.json `
  --expected-database <actual-serving-database-name>
```

Stop on a changed manifest, restriction generation, member binding or review.
If current restrictions changed since preparation, regenerate/review the
supplement against the current eligible projection; do not edit the generation
field alone. After a successful preflight and deployment authorization, repeat
with `--apply --actor <authorized-operator> --decision-reference <private-change-id>`.
Deploy the tested merged application revision in the same maintenance window,
reload clients, and verify readiness, the unchanged manifest/cohort/graph totals,
the reference endpoint's 1,482 groups/3,133 members, ordinary shared clustering,
red boundary layering, street-map preview and close-button persistence. Check
current restrictions again; a changed eligible cohort may reduce these counts.
The original release manifest secret file and trusted digest stay unchanged.

For display rollback, the same command accepts
`--withdraw-release release-2026-10-31 --expected-artifact-sha256 <supplement-sha256>
--expected-database <actual-serving-database-name> --actor <authorized-operator>
--decision-reference <private-change-id>` instead of `--descriptor`. Dry-run is
still the default; `--apply` appends withdrawal. Reload clients and confirm zero
municipality groups. Do not drop tables, erase events, disable append-only
triggers, or rewrite the October manifest. Selected serving-package backups now
include these two release-scoped ledgers; older packages without them remain
readable and do not implicitly activate a supplement after restore.

## Normal stop and graceful drain

Remove the instance from the load balancer, wait for in-flight requests to
finish according to the deployment platform's bounded drain period, and send
SIGTERM (Ctrl-C is supported for local operation). The Axum server emits
`server_stopping` and completes a graceful shutdown before emitting
`server_stopped`. If the process does not exit within the platform's limit,
capture only safe process diagnostics and use the platform's documented force
stop; investigate incomplete requests before re-enabling the instance.

Do not treat a stopped process as a rollback. A rollback still requires the
startup gate, current suppression replay, readiness, and smoke checks.

## Rollback

Use rollback when the new binary, schema, projection, configuration, or
external dependency causes an unsafe or materially broken public surface.

1. Remove the instance from traffic. For privacy or targeting exposure, also
   restrict the affected public capability immediately and notify the
   responsible maintainer; do not wait for a normal release cycle.
2. Preserve the safe operational record: revision, release/profile, manifest
   digest, ledger revision, timestamps, health status, and aggregate error
   metrics. Do not copy addresses, coordinates, source text, requester data,
   or response payloads into it.
3. If the database schema is backward-compatible, deploy the last validated
   image and its matching trusted manifest. If a database restore is required,
   restore into an isolated database first and follow the restore procedure
   below. Do not overwrite the only copy of a current database.
4. Replay the current restriction ledger, create a new matching snapshot, and
   run the startup gate. An old backup or old snapshot is not sufficient.
5. Start the prior release, wait for readiness, verify suppression across map,
   API, export, historical, cache, and reimport paths as applicable, then
   restore traffic gradually.
6. Record the unresolved cause and any incomplete propagation. A rollback
   does not recall independent third-party copies; request downstream
   corrections where appropriate.

## Backup

Backups are private recovery material, not public evidence or release
artifacts. Before scheduling a real backup, the maintainer must document the
provider, access controls, encryption, retention/deletion behavior, restore
owner, and legal/preservation review. This repository does not assert those
controls exist.

For each backup event, record only safe metadata in the operational record:
backup identifier, database/schema revision, creation time, byte size, checksum,
encryption/key reference, storage location reference, and verification result.
Keep the database backup, independent restriction ledger, current ledger
digest, release manifest, and manifest digest linked by identifiers. The
ledger must remain separately access-controlled; do not assume a database
backup contains the current suppression control plane.

Use a disposable synthetic database for rehearsal. A representative shape is:

```powershell
pg_dump --format=custom --no-owner --file=<private-backup>/uec-<backup-id>.dump <private-database-url>
Get-FileHash <private-backup>/uec-<backup-id>.dump -Algorithm SHA256
python pipeline/scripts/maintenance/replay-restriction-ledger.py `
  --database-url <private-restored-database-url> `
  --ledger <private-ledger>/current-ledger.json `
  --snapshot-output <restore-workspace>/restriction-snapshot.json
```

The commands above contain placeholders and must not be pasted with real
credentials into shared shells. Backup success is not restore success: run a
portless synthetic restore rehearsal and verify that the public projections
remain suppressed after reimport/rebuild.

## Restore

1. Stop public traffic and restore into a new isolated database or disposable
   clone. Keep the known-good public instance available until the restored
   target passes all gates.
2. Verify the backup checksum and provenance metadata. Apply the exact
   migration inventory expected by the image; stop on checksum mismatch.
3. Replay the latest independent restriction ledger into the restored
   database. Write a fresh row-free snapshot and validate revision, digest,
   and reference-set equality. Never use an old snapshot as proof of current
   suppression.
4. Run `private-environment-gate.py` with the restored snapshot and trusted
   manifest. A missing, malformed, duplicate, stale, or ambiguous reference
   fails closed.
5. Start the service with the matching image and verify live, ready, manifest,
   curated default, opt-in community separation, exports, caches, and any
   historical views. Confirm that current removal decisions survive the
   restore. Do not publish a replacement guessed location.
6. Cut traffic over only after an authorized maintainer records the result.
   Retain or delete restricted restore material according to the documented
   privacy/removal and preservation decision; do not make indefinite retention
   the default.

The executable synthetic drill is
`pipeline/tests/e2e/backup-restore.ps1`. It is a test-only recovery rehearsal,
not a production backup service or a claim that real data has been restored.

## Incident response

### Any availability or integrity incident

Take the affected instance out of traffic, capture bounded safe diagnostics,
and preserve the last known-good release. Check `/health/ready`, migration
state, manifest digest, restriction-ledger replay state, and aggregate
metrics. Do not fix a checksum mismatch by editing migration history or
silently falling back to a test release. If the cause is unresolved, keep the
affected publication stopped while eligible existing content remains only if
current restrictions still hold.

### Privacy, targeting, or suppression concern

Treat a credible exposure as urgent suppression. Restrict the affected map,
API, export, preview, cache, historical, and reimport paths first, then assign
the responsible maintainer and a restricted case ID. Do not put the exposed
address, coordinate, worker/resident detail, requester identity, or private
evidence in a public issue, commit, log, or chat transcript. Rebuild affected
projections and verify suppression before reopening. Follow the removal and
correction process in `docs/ETHICS.md`; assess preservation obligations before
exceptional deletion and seek qualified legal advice for legal demands.

### Source or release integrity concern

Quarantine the candidate/release, preserve original source artifacts only as
permitted, and compare source/retrieval metadata, transformation/configuration
versions, manifest checksums, and validation reports. Do not infer closure from
source disappearance. No acquisition result or automated diagnostic grants
publication approval.

## Fresh-machine setup

1. Clone a clean checkout and read `docs/ETHICS.md`,
   `docs/ETHICS-SUMMARY.md`, and `docs/development.md`.
2. Install the pinned toolchain prerequisites: Rust/Cargo, Python 3, Node/npm,
   and Docker only if using the local V2 database. On Windows, install
   PowerShell as required by the local scripts.
3. Run `python scripts/dev.py --json doctor`. Treat unknown port occupants,
   missing dependencies, and unavailable Docker as environment failures; do
   not stop unknown processes.
4. Run `cargo build --locked` and `npm ci`. Run the focused Rust, pipeline,
   and static tests before changing configuration.
5. For local UI work, use the fixture preview. For local database work, use
   `python scripts/dev.py up`, then `python scripts/dev.py probe` and the
   documented local E2E checks. Local fixtures are disposable and never
   publication evidence.
6. For a production-shaped dry run, supply synthetic private ledger,
   snapshot, and manifest files to the private gate. Keep all real source
   artifacts and credentials outside the checkout.

## Diagnostics contract

`/health/live` is a process liveness check. `/health/ready` is the traffic gate
and fails when the database is absent, unreachable, or missing required
relations/columns. `/health/diagnostics` is an aggregate operational view. It
may report runtime mode, configured/not-configured state, control-gate status,
response classes, rate-limit counts, and bounded latency totals/maxima.

Diagnostics intentionally excludes URLs, paths, query strings, request
payloads, response bodies, IPs, forwarded headers, facility IDs, source rows,
restriction references, and secrets. Metrics live only for the process
lifetime and are not visitor analytics. Do not attach them to a log sink that
adds the excluded fields or invents a retention period. Current logs also emit
an allowlisted route class and bounded status/latency event; this does not
prove that a hosting provider, proxy, CDN, or error service retains nothing.

There is no configured backup reviewer, legal service, publication guarantee,
response SLA, anonymity guarantee, or production capacity claim in this
runbook. Those remain explicit deployment decisions and policy obligations.

## Selected public-serving package and hosted restore

`pipeline/scripts/maintenance/prepare-release-serving-package.py` prepares a
selected-column serving derivative for named, already-approved public
releases. It is not a publication command or a full backup. The same package
format supports local restore rehearsal and an explicitly approved hosted
restore; package creation alone does not authorize a deployment or change
release state. The source database is read-only. Restore only to a newly
created isolated target whose allowlisted relations are empty (apart from the
two pristine generation singletons seeded by migrations). The helper rejects
pre-existing serving rows before copying anything. It refuses a package whose
manifest or any individual binary `COPY` payload has a different SHA-256 or
byte count before opening the target connection. It also copies the source
migration ledger first and checks its canonical inventory digest before any
other package data.

The target schema must be derived from the same verified migrated source, in
the following order: create `postgis` in `public` and `pgcrypto`; restore the
schema's pre-data archive; ensure `pg_trgm` exists in `uec` (the archive may
already create it); run the selected-column
package restore; then restore the filtered post-data archive. Record SHA-256
for both schema archives with the package using repeated `--schema-artifact
NAME=SHA256` arguments. The serving derivative excludes exactly these ten
private acquisition-preview callbacks from post-data restoration:

- `uec.geocode_results.aaa_aphis_mailing_locality_geoapify_display`
- `uec.geocode_results.geocode_results_geoapify_preview_display`
- `uec.geocode_results.geocode_results_locationiq_private_display` (migration 098, DE)
- `uec.geocode_results.geocode_results_new_zealand_locationiq_private_display` (migration 102, NZ)
- `uec.geocode_results.geocode_results_uk_locationiq_private_display` (migration 104, UK)
- `uec.geocode_results.geocode_results_spain_geoapify_private_display` (migration 090, ES)
- `uec.geocode_results.geocode_results_spain_verified_municipality_display` (migration 094, ES)
- `uec.geocode_results.geocode_results_germany_geoapify_private_display` (migration 095, DE)
- `uec.geocode_results.geocode_results_locationiq_retained_private_display` (migration 100, retained-response reconciliation)
- `uec.geocode_results.geocode_results_cartociudad_local_portal` (migration 118, local Spanish address references)

All ten are `AFTER INSERT` callbacks on `uec.geocode_results` that populate
private `real_preview` acquisition display evidence. They do not participate
in public eligibility, restriction, review, or cache-generation gates. The v8
package contract accepts only the historical two- or five-callback omission sets
or the nine- and ten-callback sets, preserving already-verified v8 packages while
rejecting arbitrary omissions. Do not omit any other constraint, index,
trigger, or function without a separate review. The package manifest binds the
selected omission set and schema-archive hashes into its checksum.

When a safe graph source is available, build its indexed release projection
before export using the configured private graph target and an explicit
approved release ID:

```text
build-public-graph-projection.py --release-id <approved-release>
```

The builder uses `UEC_GRAPH_DATABASE_URL`, `UEC_GRAPH_DATABASE_NAME`, and
`UEC_GRAPH_DATABASE_PURPOSE=private-graph-materialization-v1`; keep the URL in
the environment, not an argument. It does not change release or review state.
The package contains the v3 opaque-endpoint graph projection and internal
canonical support references needed for live eligibility checks. Endpoint
anchor rows are stored once per source-qualified endpoint, independent of edge
fanout. Selected organization labels are limited to source-asserted business
names and typed APHIS references carry only event type/date or year, a fixed
government source URL, and the exact-match method. It excludes private graph
edges, native source identifier values, raw name assertions, and raw evidence
payloads. Migration 078 makes old v1 projections unavailable until rebuilt;
migration 080 adds the v3 labels and evidence-reference projection. The restored
API role gets `SELECT` only on safe current serving views; private assertion and
event/link tables, canonical support, and internal projection tables remain
outside that role's grants.

For a local rehearsal or an approved hosted restore, export and restore with
environment-held connection strings only; do not put a credential in shell
history, a command argument, or a log. For hosted use, keep the source in the
approved private environment, transfer only the verified package and schema
archives, and restore into a new empty database on the selected provider. Do
not connect the package exporter to a hosted administrative or source-data URL.
Record the release IDs, manifest digest(s), migration inventory digest,
package digest, schema archive digests, and aggregate verification receipt in
the restricted deployment record:

```text
prepare-release-serving-package.py export --source-database-url-env UEC_SOURCE_URL \
  --release-id <approved-release> --migration-inventory-sha256 <ledger-sha256> \
  --schema-artifact pre_data=<sha256> --schema-artifact post_data=<sha256> --output <empty-package-dir>
prepare-release-serving-package.py restore --target-database-url-env UEC_TARGET_URL \
  --package <package-dir> --apply-api-grants
```

For a database assembled from schema-only pre/post archives, complete the
following empty-database bootstrap before calling `restore`: the archive has
DDL but does not carry migration-seeded singleton rows. First compare the
target `public` schema owner and ACL with the prepared source schema metadata.
When (and only when) the target already has that matching default schema,
omit exactly the duplicate `CREATE SCHEMA public;` statement if the decoded
pre-data SQL contains it; a verified archive may contain no such statement.
Reject more than one matching statement and retain every other statement.
Record whether zero or one statement was omitted and the compared owner/ACL
in the restricted receipt. Do not
drop or recreate the schema, or omit any additional schema object. The canonical
schema derivative still omits only the ten documented preview callback
triggers listed in `SERVING_SCHEMA_OMISSIONS`.

After pre-data DDL and before package restore, assert the release tables and
the suppression inputs (`record_access_events`, `suppression_case_events`,
and `publication_review_events`) are empty. Seed the two pristine generation
singletons exactly as their canonical migrations do: suppression generation
is the sum of those three empty event counts (zero), and graph projection
generation is `(true, 0)`. This is only the schema-only target bootstrap; keep
the package restore's empty-target guard unchanged so it replaces these
singletons with the selected source values. Do not seed ledger entries or
reconstruct any other package data by hand.

After post-data restoration, run `ANALYZE` in the isolated serving database to
refresh planner statistics, then verify all restored constraints and public gate
triggers are enabled, the release's manifest/read-model/public-detail aggregate
hashes match the source, and the runtime role can read only the explicit public
handler relations. Run the real-V0 API acceptance against the isolated target:
manifest, list/detail, map (including conditional ETag), CSV, history, graph
(`200` with the truthful empty V0 graph), and negative private-route checks.
Reapply the current restriction ledger before any serving decision; never use
the package as permission to ignore a later suppression. A truthful empty graph
remains valid when the selected release has no projection, but it is not
acceptance evidence for a release with source-backed graph edges. For that
case, require nonempty exact and inferred pages, two-page cursor coverage,
current suppression behavior, and the negative private-table grants check.

## Render configuration and recovery reference

The production hosting setup uses one paid
Render Docker web service running this binary and the approved Svelte build on
the same origin, plus one paid Render Postgres database with PostGIS. It does
not authorize creating a Render account, database, service, custom domain,
backup job, disk, scheduled job, or external storage bucket. Acquisition,
source refresh, raw evidence, geocoding queries/responses, and private preview
remain outside the public host. Do not add Redis, a worker, Kubernetes, or a
second public framework to this deployment.

The repository Dockerfile has three locked-input stages: `npm ci` against
`frontend/package-lock.json`, `cargo build --release --locked` against
`Cargo.lock`, and a minimal runtime containing only `uec-api` and the public
Svelte `dist/` output. The operator must record the immutable pushed-image
digest with the exact repository revision before a deploy; exact image tags do
not replace recording that digest. Render builds Docker images with BuildKit;
do not declare or consume a build argument for any secret.

Render web-service settings for setup and recovery:

| Setting | Required value / decision |
| --- | --- |
| Service type | Docker web service; use the repository Dockerfile and its `CMD`. |
| Health check | `/health/ready` (not liveness): Render accepts HTTP 2xx/3xx, and this endpoint refuses traffic until the database schema is present. |
| Port | Leave `PORT` supplied by Render; the application binds `0.0.0.0` in production. |
| Region | Oregon, selected by the maintainer for both the web service and database. |
| Public origin / CORS | Set `UEC_CORS_ORIGINS` to the final exact `https://` public origin(s), no wildcard and no path. Same-origin browser API use needs no extra origin. |
| Proxy trust | Start with `UEC_TRUST_PROXY=false` and omit `UEC_TRUSTED_PROXY_CIDRS`. Enable it only after Render supplies a stable, verified proxy CIDR boundary that is recorded in the restricted change record; never use a wildcard or guessed range. |
| Filesystem | Treat it as ephemeral. Do not attach a persistent disk for release artifacts or the ledger; it is not an independent backup. |
| Auto-deploy / previews | Production follows `eli/v2` after CI checks pass. Keep production controls and data out of preview environments. |

Required runtime variables are the values in the configuration preflight above,
including `UEC_RUNTIME_MODE=production`, the read-only serving-role Render
Postgres connection string in `UEC_DATABASE_URL`, exact `UEC_CORS_ORIGINS`, and the
explicit proxy setting. If contribution intake is approved, add the independent
restricted community-role URL and community controls above; do not reuse the
serving-role credential. Do not set `UEC_DEV_PREVIEW`,
`UEC_DEV_PREVIEW_TOKEN`, `UEC_TEST_RELEASE_ID`, `UEC_TEST_RELEASE_TOKEN`,
acquisition credentials, or geocoder credentials on the web service.

The first verified cloud database connection uses the external endpoint with
TLS certificate verification. Prefer internal routing once its connection and
TLS behavior have been tested with the production client; do not silently
disable certificate checks or substitute the administrative database account.

Supply these control-plane files as Render secret files, never in the image,
repository, Docker build arguments, or browser bundle. At runtime Render
mounts secret files under `/etc/secrets/`; use exactly these variable/path
pairs:

| Secret-file name | Runtime variable | Purpose |
| --- | --- | --- |
| `uec-current-restriction-ledger.json` | `UEC_RESTRICTION_LEDGER_PATH=/etc/secrets/uec-current-restriction-ledger.json` | Current independent opaque restriction ledger. |
| `uec-restored-restriction-snapshot.json` | `UEC_RESTORED_RESTRICTION_SNAPSHOT_PATH=/etc/secrets/uec-restored-restriction-snapshot.json` | Fresh, row-free post-replay snapshot. |
| `uec-release-manifest.json` | `UEC_RELEASE_MANIFEST_PATH=/etc/secrets/uec-release-manifest.json` | Trusted serving-release manifest. |

Set `UEC_RELEASE_MANIFEST_SHA256` from the separately verified lowercase
SHA-256 digest. The startup gate requires the ledger and snapshot to be
different files and fails closed on mismatch. Render's secret-file limits and
permissions must be checked by the operator before use. The Docker runtime
user is deliberately a member of group ID 1000, which is the documented
Render Docker secret-file access group; if a supplied file is still unreadable,
stop rather than copying it into an image or a world-readable directory.

Create PostGIS with the selected Render Postgres major version and exercise
the repository migrations on an isolated target first. Render supports
`postgis` on supported PostgreSQL versions, but support does not prove this
schema or its extensions can migrate. The serving-package helper carries the
committed least-privilege rehearsal inventory: the API role receives schema
`USAGE` and `SELECT` only on named handler/read-model, restriction/review,
lifecycle, and taxonomy relations; it has no blanket table, sequence,
source-record, raw-artifact, or write privilege. Migrations and release
operations use separate credentials and are not supplied to the web service.
A successful rehearsal checks that inventory, but it is not production
deployment approval.

For recovery, Render paid Postgres PITR is supplementary only (Hobby: three
days; Pro or higher: seven days) and restores to a new database. Do not create
the optional Render backup cron job without separate authorization. The
existing synthetic restore/replay drill remains the required local rehearsal:
restore into an isolated target, replay the current independent ledger, write
a new snapshot, pass the private-environment gate, then run cold and warm
browser checks plus the negative public-route checks. Rollback selects the
previous Render deployment/image only after the same current-ledger replay and
readiness checks; it never reenables a legacy V1 route.

Current primary references: [Render Docker services](https://render.com/docs/docker),
[web-service health checks](https://render.com/docs/health-checks),
[environment variables and secret files](https://render.com/docs/configure-environment-variables),
[Render Postgres extensions](https://render.com/docs/postgresql-extensions),
[Render Postgres recovery](https://render.com/docs/postgresql-backups),
[persistent disks](https://render.com/docs/disks), and
[Render pricing](https://render.com/pricing). These describe platform
capabilities and prices that an operator must recheck at purchase time; they
do not constitute an account configuration or cost approval.
