# Community contribution contract

**Owner:** project maintainer. Intake and moderator-approved evidence publication
are implemented; accounts and automatic publication are not. [ETHICS.md](../ETHICS.md) governs screening, removal and
publication. [Frontend instructions](../frontend/README.md) own visible UX;
[production operations](../deployment/production-operations.md) own roles,
secrets, caps and retention; [API contract](../api/v2-contract.md) owns routes.

## Implemented scope

| Type | Purpose |
| --- | --- |
| General | A question, idea or note for Community, without a facility anchor |
| Facility | A new facility/location tip |
| Evidence | A source or explanation supporting an existing record |
| Correction | A proposed change to a target record |
| Duplicate | A proposed relationship between two records, not an automatic merge |
| Privacy/removal | A private request concerning a record or location |

Bug reports use the same restricted intake infrastructure as a separate kind;
they are not facility claims and must be saved, not composed as email drafts.
No uploads, accounts, password recovery or arbitrary source-URL
fetching are part of this implementation.

Contributors receive a Track submission link. Its secret capability belongs in
the fragment; the client sends credentials in a POST body for status lookup.
Status returns processing state and an eligible link, not raw intake, contact,
operator notes or another person's submission. Do not log tokens or include
them in URL queries. Optional email is separately stored private contact, not
authentication. When delivery is enabled, contributors explicitly opt in to
status email and reviewer replies. The private queue shows reply availability
without revealing the address. Reviewer alerts contain the reference and queue
URL. Contributor mail uses the reference only and directs replies to the
project inbox. The initial contributor confirmation includes the private tracking link; moderator
alerts and public responses never include that receipt credential.

## Data and access boundaries

Production serving reads and community intake use separately restricted
connections. The public serving role must not read intake/contact tables.
Operator review requires its distinct token, never a contributor capability.
Multiple separately revocable operator tokens can be configured server-side;
all retain the same review permissions. Named credentials map to private stable
operator IDs and labels; new moderation decisions record that identity without
token material. Legacy credentials and older events remain unattributed. These
are operator aliases, not public accounts. Token changes take effect after service restart.

Named human operators may additionally be configured with a `public_name` to
author posts and replies. Credentials without that explicit permission,
including the maintenance credential and legacy-only tokens, cannot author
moderator content or publish/revise a staff-authored version. Their existing
visitor-review and protective removal permissions remain. Private authoring reuses normal bounded intake and admission
caps, then the existing privacy, preview and publication checks. It issues no
visitor receipt or initial confirmation/reviewer-alert email. A supplied follow-up
contact retains the existing private retention and later status-email behavior.

Public `author_role=moderator` records authenticated authorship at creation.
It is independent of approval, factual assessment and the proposed username.
Approving a visitor contribution never changes its community authorship.
Public output exposes the approved display name and role, never the private
operator ID, credentials or contact. Staff attribution survives ordinary private
payload expiry while its approved public version remains; removal still erases
public versions. Private retry fingerprints exclude contact addresses and are
cleared with private payload expiry or restriction/removal. Exact authoring
retries compare retained contacts separately and cannot resurrect erased drafts.
Anonymous posting, visitor usernames and thread subscriptions are unchanged.
Use the production runbook for exact configuration and grants.

Submissions do not create curated facilities, release membership, map pins,
graph edges or source records. An operator `link_community` action can link
a screened submission only to an already eligible community source record
and named release. It does not publish intake text or coordinates.

Legacy unreviewed-community browsing requires an eligible published community release and
explicit community context. Keep unreviewed community claims, warnings and
counts separate from the curated project dataset. Preserve original source
origin when evidence is reviewed or promoted.

## Operations and acceptance

- Use bounded fields, escaped text, URL validation, rate/admission caps and
  separate contact storage. No hidden uploads or automatic URL fetching.
- Prioritize privacy/removal; suppress affected public records through the
  [suppression runbook](suppression-runbook.md). Removing intake and suppressing
  its target are different actions.
- Apply configured payload/contact/capability expiry. Authenticated
  `POST /api/private/community/maintenance` needs a verified periodic caller
  for idle cleanup; intake-triggered cleanup alone is not a schedule.
- Retain payload-free decision events. Restricted information must not return
  through restore, historical releases, caches, graph or exports.
- At cutover verify operator access, queue ownership/caps, retention maintenance
  and removal/recovery. Implemented forms alone do not establish staffed operation.
- Test all five kinds, bug persistence, target links, status isolation/revocation,
  malformed inputs, admission limits and no automatic curated-data mutation.

The authenticated review queue supports query-bound cursor pagination, literal
title/label/public-username search, submission-type/status filters and oldest or
newest ordering. Private notes, body text and contact data are not searched.
Filtered matching counts are separate from the global pending count. Per-case
decision history is authenticated, paginated and payload-free, including after
content removal. It records action/reason/time, system/operator role and the
configured operator ID/label when known. It never guesses historical attribution
or exposes this history through public contribution or tracking responses.

## Reviewed community posts

`#/community` is the public Community hub, with a link to the
existing intake tasks. `#/community/contributions/:id` is a stable public page;
the facility Contributions tab queries the same published versions, scoped to
its facility and dataset. The legacy factually unreviewed community-release
browser remains separately labeled at `#/community/unreviewed`; old claim links
retain their release context.

General, evidence, facility and text-reply submissions with recorded `publication_consent` can use
the reviewed workflow. New forms select posting by default; contributors can
uncheck it. Permission is not inferred for older submissions. Optional title, additional
source links and private supporting notes extend existing evidence intake.
Private notes and contact details are not fields in a public version.

Public contributions can include an optional proposed username, up to 40 Unicode
characters. It is a display name, with no authenticated identity, uniqueness,
account or contributor-history claim. The moderator separately approves, edits
or removes the public username in the version preview. A blank approved name
displays as Anonymous; contact email never supplies a public identity. Screen
proposed names for private contact or identifying information alongside the text.

An operator prepares and previews
the exact public title, explanation, links, observation date and scoped factual
review outcome/summary and confirms privacy and public-posting checks. The
authenticated publish endpoint records screening and publication in one
transaction. Failed approval leaves any prior public version unchanged.
Outcomes are corroborated, inconclusive
or disputed; publication does not approve a facility database change, create
release membership or change map counts.

Public versions have a stable contribution ID. Evidence retains a facility/source-record
anchor. New-facility posts have no dataset anchor and carry only moderator-approved
name, country and locality alongside the reviewed text; submitted coordinates,
location notes and contact details never enter public versions. Source visibility
for anchored evidence is rechecked through the live suppression-aware
public projection on every list/detail read, including historical datasets.
Re-screening a published submission hides it until a new version is approved.
The operator's private approved-version endpoint remains available for retained
held/declined/re-screened versions, including source-hidden versions. It returns
only approved projection fields, never private notes/contact or raw intake.
Revision drafts load this last approved wording regardless of moderation status;
failure to load it blocks approval, preventing restoration of removed wording.
The unchanged submitted original remains separately visible for review.
Ordinary revisions append a version. Explicit restriction/removal withdraws the
contribution and erases all public version payloads in the same transaction;
current suppression also hides public links in tracking responses.

Review snapshots protect ordinary moderation and publication against stale
operator decisions. Approval requires the exact reviewed snapshot plus privacy
and public-posting confirmations. An exact retry of a still-current successful
approval returns the same result without another version, audit pair or status
email. Changed payloads/operators, stale snapshots and superseded/hidden results
conflict instead of overwriting. Private retry metadata follows approved-version
erasure and contains no raw request or credential. Urgent protective erasure can
still proceed without a review token. These protections do not create accounts,
server-stored drafts, hosted permissions or a maintenance scheduler.

Replies attach to an existing public root topic and are text-only (up to 2,000
bytes). They enter the restricted queue and do not appear or increase the public
reply count until privacy-screened and explicitly published. Lists of topics
exclude replies; thread reply lists are oldest-first and paginated. A reply's
dataset/source eligibility follows its parent. Holding or re-screening a topic
hides all replies, including direct links. Restricting/removing a topic atomically
withdraws and erases approved reply versions, proposed usernames and private
reply payloads (including pending replies), deletes reply contacts, and revokes
reply tracking access. Payload-free system events record the cascade. Removing
one reply leaves the parent and other replies available. No public write shortcut
or automatic publication is introduced.

Visitors can privately report an eligible Community post or reply through the
same intake endpoint, selecting privacy, abuse, incorrect information or other.
The report stores a target ID and the visitor's explanation, not a copy of the
reported content. It shares contact separation, bounded fields, capacity limits,
tracking and retention. Reports cannot be screened into publication or linked
to a dataset. Resolution is an operator decision recorded without a payload;
resolving a report does not suppress its target. Operators can separately use
existing hide/restrict/remove actions after review. Privacy-first queue ordering
prioritizes active privacy reports and location-removal requests. Reports and
reporter details never appear on public threads or in public counts.

Operators can close and reopen an eligible root thread. Closure prevents new
reply submissions, including requests from stale clients, while retaining
approved replies and allowing review of replies already received. The closure
flag does not replace source suppression or publication eligibility. Changes
have private, attributed, payload-free history events.

The private operations-health endpoint exposes aggregate queue age/counts,
retained email-job outcomes and successful cleanup timestamps only. Historical
email outcomes remain unknown when not recorded. Explicit and opportunistic
cleanup are distinguished; neither alone demonstrates a functioning scheduler.
This feature does not install or verify a periodic maintenance caller.

Routine private-intake expiry removes private payload/contact/receipt data
without erasing an independently approved public version. A held/re-screened
submission cannot be republished by expiry. Exceptional removal remains
available after expiry.

General posts receive privacy/content review with a `not_applicable` factual
outcome; publication is permission to display a discussion, not an evidence finding.
They support the same moderated replies, reports, removal and thread controls.
An optional country scopes regional discussions; untagged discussions remain global.
They do not appear on facility pages or mutate the curated dataset.

The approved operating periods are 180 days from submission for private payload
and tracking. New, explicitly disclosed status/follow-up email permissions and
confirmed public-reply follows last until opt-out. The maintainer approved this
separation on 2026-12-07. Migration 139 preserves existing contact/follow deadlines;
older clients without `email_consent_version=until-opt-out-v1` still receive bounded
contact retention. Approved public versions have no routine expiry.
After private payload expiry, an opted-in contact retains only the minimal
submission reference/status needed for moderator follow-up, not its raw claim or
tracking credential. Each email permission is independent: opting out of one
does not revoke the other, and no address or pending mail remains once both end.
The approved global caps are 200 new submissions per UTC database day and 2,000
waiting/held submissions. Moderators see a warning in the last 30 days before
private payload expiry. Migration 132 extends retained pre-launch contacts and
receipts; erased payloads and explicitly revoked credentials remain erased.

Each contributor email has an explicit unsubscribe link. Its independent HMAC
capability travels in the fragment and a POST body; it only revokes that
submission contact and cancels recipient mail, not tracking or publication.
Opening a link alone does not change preferences. No newsletter, promotional
mail is introduced. Existing contributors are not enrolled in thread subscriptions.

Confirmed thread follows are a separate, default-off capability. New public-post
and reply forms show a checked follow option only after email follow-up is enabled
and an address is entered. Visitors can uncheck it independently of status emails.
Activation requires an explicit mailbox confirmation. Pending requests expire
after 24 hours; newly confirmed subscriptions continue until unsubscribe,
erasure or provider suppression. Legacy confirmed permissions keep their
original deadline without extension from passive delivery or repeated confirmation.
A retained private receipt and opted-in contact can request a fresh confirmation.
One confirmed subscription per mailbox/thread prevents duplicate delivery.

Only newly approved replies generate notices, grouped over ten minutes. Private
notes, raw submissions and reply bodies are excluded from thread email. Send-time
checks enforce current source/thread/reply visibility and subscription consent.
Unsubscribe erases that follow and its jobs without changing the public post,
tracking or separate status-email contact. Removing/restricting an originating
submission or root erases affected follows/jobs; routine intake expiry does not
erase an independently confirmed follow or approved public version. Signed
provider complaints/bounces cancel both email permissions for the affected mailbox. Completed
jobs clear message bodies immediately; notification/event metadata expires within
seven days, and pending work remains bounded by subscription and retry expiry.
Subscribers, their addresses and the threads they follow remain restricted.
No visitor account or public follower history is created.

`UEC_COMMUNITY_PUBLIC_ENABLED` controls public access. Apply migrations 123–133 and
the restricted-role grants in the production runbook before enabling it. No
direct public write, upload, account or contributor-history endpoint is added.
Reply intake uses `kind=reply` and the same stable contribution/version model.
The invoker-only visibility function requires the restricted role's table grants;
it does not grant the serving role access to intake or contact data.

Acceptance: `pipeline.tests.e2e.test_reviewed_contributions` requires the built
API and an explicitly assigned disposable v0 copy. It checks publication,
private-field isolation, revisions, pagination, retention and live suppression.

Accounts and contributor history may be considered later through
[the sole roadmap](../PRODUCT-READINESS.md).
Do not reintroduce an accounts-provider proposal or a separate feature roadmap.

## Experimental encrypted inbox

The separate `uec-openpgp-inbox-v1` relay is default-off and startup rejects
enablement in production. Its current scope is synthetic local testing on a
verified disposable V0 copy. Existing intake/status remains unchanged and is
not end-to-end encrypted. No hosted encryption subscription is required.

The client uses pinned OpenPGP.js to encrypt and sign messages. The relay stores
opaque armor, public keys, hashed access credentials, type/status and timing,
never a private key or recovery export. Relay framing and author metadata do
not verify signatures: clients must validate full fingerprints against parsed
keys, independently pin the reviewer key, and verify signed case/message/author
context before displaying content. Identical authenticated history re-reads
are allowed; conflicting message IDs are rejected. Recovery from an old backup
does not establish freshness or prevent server history rollback.

Recovery is a local encrypted file plus a separate random recovery secret. Its
encrypted contents may include the independent API access secret; that secret
is not the decryption key. Neither recovery material nor private keys belong
in URLs, email, server storage or logs. Email alerts and attachments are not
implemented. No intake creates or publishes facility/release/graph records.

Inbox access expires after configured receipt days. Removal/expiry erases
ciphertext, keys and the access hash; minimal case/event metadata is purged
after configured retention days following removal. New accepted secure writes
opportunistically apply expiry; idle enforcement still requires maintenance.
Transport metadata remains visible. A compromised browser or delivered client
can access plaintext/keys; the prototype does not establish anonymity or an
unconditional hosting-blind guarantee. Production requires separate integration
review, reviewer-key custody/bootstrap, role grants and operational acceptance.
