# Website user and operator manual

Until Every Cage helps learners, researchers and activists explore documented
animal-use infrastructure and inspect the evidence behind records. The map is a
discovery tool; sources, dates, location precision and release context make it
useful for research. Coverage is incomplete, and a record is not a count of
animals or a guarantee that a facility is operating today.

This manual explains the working interface and routine moderation. The
[frontend guide](../frontend/README.md) owns detailed UI behavior;
[contribution rules](../governance/user-submitted-data.md) own the data contract;
[operations](production-operations.md) owns configuration and recovery;
[ethics policy](../ETHICS.md) governs publication. Product/source readiness stays
in [the roadmap](../PRODUCT-READINESS.md) and
[source inventory](../source-status.json), not this manual.

## Public navigation

Routes below follow the site origin, for example
`https://untileverycage.onrender.com/#/map` before domain cutover.

| Destination | Purpose |
| --- | --- |
| `#/` | Introduction, sourced examples, coverage totals, links to map/data/guides |
| `#/map` | Map, database search, filters and facility popups |
| `#/records/<id>` | Full record, evidence and available related information |
| `#/community` | Approved public General, Facility and Evidence posts/replies |
| `#/contribute` | Posts, facility/evidence suggestions and private problem reports |
| `#/contribute/bug` | Website bug report |
| `#/contribution-status` | Track a submission using its saved private link |
| `#/database/downloads` | Published dataset CSV downloads and reuse guidance |
| `#/database/api` | API examples, explorer and public specification |
| `#/about` | How to use, Reports, Contribute and FAQ sections |
| `#/email-preferences` | Email confirmation and unsubscribe actions from an email link |
| `#/contribution-review` | Credential-protected operator queue |

Language and Settings are in the shared header. About's section buttons reveal
the guides; its Reports section explains APHIS reports and their limitations.
Private preview/database tools are developer surfaces, not public navigation.

## Explore the map and records

1. Open **Map**, then **Search map**. Search a facility name or place, or select a
   suggested country, state or activity. Text search waits briefly after typing;
   submitting commits immediately. The search covers the selected dataset, not
   just the current visible pins.
2. Use country, source, activity/type and location filters as needed. Selections
   within one dimension are alternatives; different dimensions combine. Clear
   filters when a search becomes too narrow. Area/radius scopes limit eligible
   located records; they cannot establish membership from a municipality anchor.
3. Open a result or click a pin. Numbered geographic clusters expand as you zoom;
   shared-location pins can contain several records. The count is records,
   not animals or necessarily distinct premises. Use **Open full record** in the
   popup for the complete page.
4. Distinguish source-reported, approximate and unmapped locations. Approximate
   previews use a street map and their indicated area. Brazil municipality pins
   show records associated with a locality, with a red administrative boundary;
   they do not disclose individual facility coordinates. Their records can still
   correctly say **Unmapped**. Area selections stay open through camera movement
   and scrolling until the popup's X is used, or relevant context changes.
5. On the full record, read the facility details and biography, then the available
   **Location**, **Classification**, **Source**, **Reports**, **Connections** and
   contribution sections.
   Tabs depend on available evidence. Source facts and project interpretation are
   different; an inferred connection is not an established organizational fact.
   Follow the original links and dates before citing a claim. A missing name or
   unclassified activity means the public record does not supply that information.
6. Use the interface's record/map sharing actions so the selected release and
   permitted map context travel with the link. Returning to the map preserves its
   context where available. Search text and form drafts are not durable bookmarks.

Settings contains basemap/terrain, clustering, pin appearance and dataset history.
The current default pin size is 92%; saved preferences can differ. Map credits
start collapsed and expand on demand. Keyboard focus, language choices and
reduced-motion behavior are supported; use the search list when map navigation
is inconvenient.

### Loading and troubleshooting

The compact loading pill describes active work such as tiles, records and index
preparation. Some percentages are animated estimates; they do not measure
database completion. A separate warning pill can appear above it. Retry the
specific failed task when offered; for an expensive search, narrow the country,
activity or text rather than repeatedly launching the same broad request.

Settings → **Debug** exposes tuning and diagnostics, including cache use, map
population and timings. Copy the diagnostics when reporting a map issue. Browser
caches and warming are performance aids, not proof that all records are loaded
or that the current eligibility check succeeded. A release-validation failure
can deliberately hide pins instead of displaying stale data.

If a problem persists, use **Report a problem → Website bug** and provide steps,
browser/device and the public page link. Do not include credentials, private
tracking links or private contributor information in a public report.

## Download and use data

In **Data → Downloads**, choose the project dataset/release and optionally a
country/source, then **Download CSV**. No-result combinations can disable the
download. A separate community dataset choice appears only when such a release
is available. Public posts and a community dataset are different products.

Retain original source references, observation dates, release IDs and uncertainty
when sharing findings. Government origin, factual review, privacy screening,
project approval and publication are separate properties. Project compilation
and code licenses do not replace the rights/attribution of individual sources
or map providers; read the Data page's reuse terms.

For scripts, use **Data → API** and the
[public API contract](../api/v2-contract.md). Read-only examples:

```text
GET /api/v2/releases
GET /api/v2/locations?profile=official&release_id=<release-id>&limit=20
GET /api/v2/locations/<facility-id>?profile=official&release_id=<release-id>
GET /api/v2/locations.csv?profile=official&release_id=<release-id>&country_code=BR
HEAD /api/v2/locations.csv?profile=official&release_id=<release-id>&country_code=BR&availability=true
```

Follow `meta.next_cursor` as the next `cursor`, preserving the release/profile
and filters. The CSV endpoint without a limit returns all eligible matching
rows; use a country/source filter for a bounded download. Availability checks
do not generate the CSV. Do not assume coordinates exist for every result or
that a city reference belongs in an exact-distance analysis.

## Contribute, follow and report

Choose **General post**, **New facility** or **Evidence**, and provide relevant
context and public supporting links. A record's contribution action keeps its
target attached. Supported post types offer public posting, selected initially;
clear that choice to keep the submission private. Submission alone never
publishes it. Usernames are optional display labels, not verified identities.
Attachments/uploads and user accounts are not provided.

For **Correction**, **Duplicate**, **Privacy / removal** or **Website bug**, use
**Report a problem**. Include the affected public link and requested change.
Keep sensitive evidence private; do not include worker identities, residential
locations, credentials or targeting information in a public post. Privacy
requests can also go to `untileverycageproject@protonmail.com`.

### Email and tracking

- **Email for follow-up** is optional. Entering it with the disclosed consent
  allows submission-status updates and private moderator messages. It stays
  private. This is not an account or login.
- For an eligible public post/reply, entering an email reveals **Subscribe to
  public replies to this post**, checked by default. It is a separate permission
  and requires mailbox confirmation. Private reports do not offer this option.
- Save the actual private tracking link shown after submitting. Use **Track a
  submission** and paste that link; its reference number alone cannot authorize
  access. The fragment contains a secret: do not share it or put it in tickets.
  There is no lost-link recovery. Closing/reloading can discard unsent drafts.
- Private payloads and tracking access expire 180 days after submission. Approved
  public versions have no routine expiry. Newly disclosed status-email consent
  and confirmed post subscriptions continue until opt-out, erasure or provider
  suppression; older consents retain their original deadlines. The two email
  permissions can be stopped independently using the email preference links.
- A post must be approved before it appears publicly; replies also need review.
  A closed thread stops new replies. Public reporting does not immediately hide
  another person's post or alter the curated facility database.

The live capability endpoint advertised intake, reports, reviewed replies,
status email and thread subscriptions during this review. Feature flags can
change. A capability flag is not evidence of successful mailbox delivery;
older documentation saying subscriptions are not enabled must not override the
actual service response or be treated as a delivery test.

## Operators: access and daily work

Use `#/contribution-review` on the intended HTTPS origin. Receive a separate
operator token through the project's private secret channel, enter it and choose
**Open review queue**. Never put it in a URL, code, screenshot, chat or browser
storage. The panel holds it in page memory; **Close queue** clears credentials,
loaded cases and drafts. Verify the displayed private operator label.

Tokens have the same review authority; these are not separate permission tiers
or visitor accounts. Named credentials attribute decisions privately. Only
operators explicitly configured with a public moderator name can author staff
posts/replies. An unauthenticated private endpoint returning 404 is intentional.

At the beginning of a review session:

1. Open **Operations health**: check pending cases, privacy reports, email
   outcomes/budget and maintenance completion. Provider acceptance does not
   prove delivery; opportunistic cleanup is not proof of a working scheduler.
2. Start with **Privacy reports first**. Filter by status/type and paginate as
   needed. Title/public-username search is not a search of private notes or email.
3. Select a case. Read **Submitted version**, evidence/dates, location context,
   private supporting notes and decision history. Keep private content out of
   public drafts. Prioritize credible ongoing exposure before routine content.

### Approve a public post or reply

1. Confirm consent for public posting and wait for publication context to load.
   If revising an existing public post, start from the approved version, not
   unredacted intake. A context failure blocks approval; use **Retry publication
   context** rather than bypassing the check.
2. Use **Edit public version** to make the exact public wording safe and clear.
   Review names, text and URLs for personal information, threats, harassment and
   targeting. Facility posts can publish approved name/country/locality, never
   submitted precise coordinates or private location notes.
3. For Facility/Evidence claims, select **Supported**, **Not confirmed** or
   **Conflicting evidence**, with a scoped **Review note**. General posts/replies
   use content review. Privacy screening is not factual endorsement.
4. Complete **I checked this submission for privacy and harmful content** and
   **I approve this submission for public posting**.
5. Choose **Preview post/reply**. Inspect exactly what readers will see, including
   links and the review note. Then **Approve and publish contribution/reply**.
   Edits invalidate relevant preview/check state; preview the final wording.
6. Verify the public thread and intended attribution. This publishes only the
   approved Community version; it does not add/edit a curated facility, pin,
   connection, release membership or map total.

A stale-review conflict preserves the draft but blocks action. **Reload latest
review** intentionally discards that draft/check state. An ambiguous publication
failure retains its exact request for retry; do not make a different parallel
approval that could duplicate/conflict with it. Consult the operator UI and
decision history before deciding whether another action is necessary.

### Other review actions

| Action | Effect and limit |
| --- | --- |
| Mark as reviewed | Private screening; does not publish a private case or change its target facility |
| Keep for later | Holds the case; previously public topic/replies become hidden while retained |
| Decline | Removes public visibility while retaining the private case for reconsideration |
| Email contributor | Queues a private message only where contact permission allows it; not a public reply |
| Mark resolved / Reopen report | Changes the report, not the reported post or facility |
| Hide reported post for review | Separate reversible hold of the post/replies; does not resolve the report |
| Close thread / Reopen thread | Stops/resumes new reply intake; approved replies remain visible |
| Delete submission → Delete permanently | Irreversible erasure; root removal also erases descendant reply data/public versions/tracking; deleting only a reply leaves the parent/other replies |
| Advanced link | Links an already screened eligible community release claim; does not publish raw intake or approve curated data |
| Write a post or reply | Creates an operator-authored private draft; normal preview/approval still applies |

Deletion requires deliberate authorization and the UI's confirmation. Prefer a
hold while a decision is uncertain, but do not preserve harmful personal data
merely for convenience. Public **Moderator** authorship is not a verification
badge. Decision history retains safe action/actor/reason/time metadata; legacy
unknown attribution stays unknown.

### Privacy and curated-data corrections

Resolving a report or deleting its submission **does not suppress the target
facility**. For a residential address, wrong property or harmful exposure, follow
the [suppression runbook](../governance/suppression-runbook.md) promptly and assign
an authorized maintainer. Check current/historical pages, map, API, downloads and
caches. Follow the separate
[private removal procedure](../governance/private-data-removal-runbook.md) for
retained protected material. Use restricted case IDs and minimal audit metadata;
do not copy the harmful payload into incident logs. Only an explicit documented
review can lift a restriction. Escalate legal/preservation questions rather than
inventing policy during moderation.

## Developers and service operators

The application is Rust/Axum in `src/`, Svelte in `frontend/`, compiled to the
container's `static/` output. The active public map follows `App.svelte` →
`DesignLab.svelte` → `Field.svelte` → `MapSurface.svelte`; retained legacy static
JavaScript is not the V2 implementation target.

Start with [development](../development.md): run `python scripts/dev.py --json
doctor` before local services, and `python scripts/dev.py baseline` before
claiming real-data acceptance. Use the approved v0 disposable development copy
for write tests; never mutate the frozen reference or production as a test.
Keep real rows, addresses, geometry, secrets and private contacts out of commits
and test output. Use the relevant unit/browser checks and required CI, scaled
to the change; synthetic tests do not replace required real-data acceptance.

For code releases, push the authorized integrated revision to `eli/v2`, wait for
required CI, then confirm that exact revision is live in Render. Check readiness
and a real map/search/record journey afterward. Dataset activation, schema
changes and privacy decisions have separate procedures; an application deploy
does not approve new data. The [launch checklist](launch-plan.md) covers the
separate domain transition.

For re-downloading sources, updating location evidence and publishing a later
dataset, use the [data refresh runbook](data-refresh-runbook.md). It explains
the separate private acquisition, review, release and production-database steps.

Keep secrets in the deployment secret store. Public serving and Community
runtime database credentials are separate. Issue/revoke/rotate operator tokens
through the documented server configuration, not database rows or public UI;
keep email preference-signing secrets stable unless deliberately invalidating
old links. Configure public origin/CORS, email site URL and maintenance caller
as described in [configuration preflight](production-operations.md#configuration-preflight).

### Operational checks and recovery

| Check | What to verify |
| --- | --- |
| `/health/live` | Process responds; this alone does not establish database readiness |
| `/health/ready` | Database/schema/startup gates pass before public traffic |
| `/api/community/capabilities` | Advertised public features; not successful delivery or moderation staffing |
| Private Operations health | Queue/backlog, active reports, bounded email outcomes/budget, cleanup timestamps |
| Render metrics/events/logs | Repeated 5xx/timeouts, restarts, memory/CPU/database pressure and deploy revision; inspect safe aggregate data |
| Retention caller | Scheduled successful completion, including quiet periods; intake-driven cleanup alone is insufficient |
| Backup/restore | A usable backup and a verified isolated restore with current restrictions replayed |

The existing retention job calls the private maintenance endpoint daily; check
its actual schedule and successful completion in Render. Email sending shares
bounded budgets (documented defaults 90 attempts/day and 2,700/month), prioritizes
contributor messages and can defer/retry. Use private health and provider evidence
to distinguish queueing, provider acceptance, suppression and actual delivery.
Do not silently increase limits or repeatedly resend mail to diagnose a queue.

For outages, record safe timestamps, revision, release identity and aggregate
failures, then use [incident response](production-operations.md#incident-response).
For regressions, use [rollback](production-operations.md#rollback). For recovery,
restore into an isolated target, replay current restrictions, pass the manifest/
readiness gates, and verify before serving; never overwrite the only good copy
or disable privacy/TLS checks to make a restore start.

This manual was prepared from current code, public read-only checks and the
canonical contracts. No production submission, moderator decision, outbound
email, confirmation/unsubscribe change or maintenance run was made during the
review. Those actions need the appropriate authorized rehearsal; they must not
be reported as tested merely because their controls or feature flags exist.
