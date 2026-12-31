# Source discovery evidence

These country notes retain observed source routes, scope, limitations, and unresolved questions. Check [source status](source-status.json) for readiness and [data policy](ETHICS.md) before collecting or publishing. The [source guide](countries/README.md) links more detailed country references.

Production ingestion uses scheduled, automated retrieval, hashing, validation, provenance, normalization, quarantine, and guarded ingestion. Manual exports can support discovery. Acquisition and publication require the applicable access, privacy, and review decisions.

- [Albania](#al), [Armenia](#am), [Azerbaijan](#az), [Bosnia and Herzegovina](#ba), [Bulgaria](#bg), [Canada](#ca), [Croatia](#hr), [Cyprus](#cy), [Czechia](#cz), [Estonia](#ee)
- [Finland](#fi), [Georgia](#ge), [India](#in), [Kosovo](#xk), [Latvia](#lv), [Lebanon](#lb), [Lithuania](#lt), [Mexico](#mx), [Moldova](#md), [New Zealand](#nz)
- [North Macedonia](#mk), [Romania](#ro), [Serbia](#rs), [Slovakia](#sk), [Slovenia](#si), [Sweden](#se), [Switzerland](#ch), [Turkey](#tr), [Ukraine](#ua)

## AL

### Albania source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Albania has national authority surfaces through the National Food Authority (AKU), National Business Center (QKB), environmental authority, INSTAT, and the government open-data ecosystem.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `al.aku.approved-food` | AKU publishes registers for approved animal-origin food establishments, EU-export establishments, registered retail, primary producers and dairy-farm risk categorization. | Medium: official pages expose downloadable/linked content, but direct file routes and formats need pinning. | Stable file IDs, schema, update cadence, approval IDs, addresses/coordinates, license and privacy. |
| `al.aku.farms-aquaculture` | AKU animal and veterinary surfaces cover primary producers and animal establishments; agriculture/fisheries authority routes are needed for aquaculture permits. | Medium for linked files; low–medium for undocumented interactive registers. | Complete farm/aquaculture coverage, identifiers, coordinates, cadence, terms and privacy. |
| `al.environment-permits` | National environmental permit/licence publication is integrated with the QKB permits/licences/authorizations surface; environmental authority routes remain relevant for permits outside QKB. | Medium after direct query/export contract is verified. | Complete facility coverage, API/export, permit IDs, documents, geometry, license and privacy. |
| `al.qkb.organizations` | QKB exposes Business Register and permits/licences/authorizations search; official guidance says registered data are publicly accessible except restricted personal data, including individuals’ addresses. | Medium–high for authorized public search/API if available; avoid personal-address fields. | API/bulk route, rate limits, cadence, stable identifiers, terms and legal-entity/site matching. |
| `al.instat.statistics` | INSTAT publishes official agriculture, livestock and slaughter statistics and statistical data services. | Medium–high for aggregate tables after table IDs/API routes are pinned. | Exact slaughter/animal-use tables, formats, cadence, revisions, license and aggregate-only handling. |
| `al.aku.inspections-experiments` | AKU animal-welfare page lists a register of institutions breeding/supplying experimental animals and institutions conducting experiments, alongside slaughterhouse and veterinary registers. | Medium if linked files are stable; high privacy sensitivity. | Current file/API, fields, IDs, inspection outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Treat AKU, QKB, environmental and statistical sources as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farm addresses and permit locations are not automatically safe public facility locations; remove or restrict personal-address material and apply privacy/safety review.
- Adapters must fail closed on changed schemas, missing identifiers, personal-address exposure, suspicious count changes, authentication/captcha, and service failures.

#### Official evidence

- [AKU animal-origin food registers](https://aku.gov.al/)
- [AKU animal health and welfare registers](https://aku.gov.al/)
- [QKB Business Register and services](https://qkb.gov.al/en/home-3/)
- [QKB permits, licences and authorizations register](https://qkb.gov.al/en/permits-licenses-authorizations/)
- [QKB privacy policy](https://qkb.gov.al/en/privacy-policy/)
- [INSTAT](https://www.instat.gov.al/en/)
- [Albanian environmental authority](https://akm.gov.al/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin AKU file routes and QKB public/API access, then build deterministic acquisition and validation adapters; 4–8 additional days for environmental permits, aquaculture, experimentation registers and statistical table mapping. Main blockers are undocumented AKU download routes, incomplete aquaculture coverage, uncertain environmental API/export, QKB automation/rate limits, exact INSTAT table IDs, and licensing/privacy/coordinate semantics.

Recommended next country: Kosovo, subject to checking the existing country inventory before delegation.

## AM

### Armenia source reconnaissance

Status: metadata-only reconnaissance; no facility rows, raw exports, coordinates, or personal data were retained.

#### Scope and safety

Armenia is not present in the source registry. This pass covers official food-safety, livestock/farm, environmental, corporate, and statistics discovery only. Fully automated acquisition through validation, quarantine, transformation, and ingestion remains the eventual requirement, but no live acquisition or publication occurs until source contracts, terms, privacy, and safety are verified. Public availability does not establish completeness, current operation, or project approval. Missing or stale records mean not observed, never closure. Do not geocode or retain facility addresses/coordinates during reconnaissance.

#### Candidate inventory

| ID | Authority / scope | Verified route | Format/cadence | Disposition |
|---|---|---|---|---|
| `am.snund.approved-food` | Food Safety Inspection Body; slaughterhouses and food-chain operators, including animal-origin food | [Slaughterhouses](https://snund.am/en/page/operating-slaughterhouses/106), [registry](https://www.snund.am/en/page/registry/109), [requirements](https://www.snund.am/en/page/requirements-for-slaughterhouses/168) | Web pages and advertised registry/download resources; exact file/API, schema, IDs, cadence, terms, and privacy not pinned | Partial; blocked |
| `am.snund.farms-livestock` | Food Safety Inspection Body; food-chain business registration, veterinary controls, livestock-related operators | [FSIB portal](https://www.snund.am/en) and [business registration](https://snund.am/hy/business-registration) | Online services/registry routes; public bulk contract, stable IDs, cadence, location policy, and licensing not verified | Partial; blocked |
| `am.environment-permits` | Armenia environmental authority and permit/register services | [Ministry of Environment](https://env.am/) | Public service discovery only; exact permit API/export, geometry, cadence, license, and privacy not pinned | Partial; blocked |
| `am.e-register.organizations` | Government electronic register of Armenian legal entities | [Electronic Register](https://www.e-register.am/en/) | Search/extract service; full records may require sign-in/payment; authorized API/bulk route, fields, limits, cadence, and personal-address policy unknown | Partial; blocked |
| `am.armstat.livestock-statistics` | Statistical Committee (Armstat); livestock by marz/species/year and agriculture indicators | [PxWeb livestock table](https://statbank.armstat.am/pxweb/en/ArmStatBank/ArmStatBank__6%20Agriculture%2C%20forestry%20and%20fishing/AF-1-2024.px/), [agriculture tables](https://statbank.armstat.am/pxweb/en/ArmStatBank/ArmStatBank__6%20Agriculture%2C%20forestry%20and%20fishing/) | PxWeb supports table selection/query and machine-readable output; exact API contract, revision/cadence, licensing, and suppression rules require pinning | Partial; not run; aggregate-only |
| `am.snund.inspections-experiments` | Food-safety/veterinary inspections and any public animal-experimentation evidence | [FSIB inspection body](https://www.snund.am/en/page/inspection-body/50) | Dated plans/reports and service pages; no stable public experimentation/event master verified | Partial; blocked |

#### Automation and release gates

Before live acquisition, pin the exact official endpoint/download, response format and schema fingerprint, pagination, stable identifiers and lifecycle semantics, freshness/cadence, attribution/license, rate limits, privacy/retention, and location-safety rules. A compliant job would fetch only an authorized snapshot, hash and quarantine it, validate schema/freshness, preserve provenance privately, and ingest only a reviewed safe projection. No raw artifacts or rows belong in this repository. Sensitive location, personal contact, or ambiguous operational data stops the run and is escalated.

#### Recommendation

Armenia is not ingestion-ready. Armstat PxWeb is the lowest-risk next contract because it is aggregate and query-oriented. SNUND facility registers remain blocked until download/API details and terms are confirmed. The electronic legal-entity register may involve authentication or payment and must not be scraped around access controls. Recommend the next unreconned nearby country after inventory check: Azerbaijan.

## AZ

### Azerbaijan source reconnaissance

Status: metadata-only reconnaissance; no facility rows, raw exports, coordinates, operational details, or personal data were retained.

#### Scope and safety

Azerbaijan is not present in the source registry. This pass covers official food-safety, livestock, environmental, corporate, and statistics discovery. Fully automated acquisition through validation, quarantine, transformation, and ingestion remains the eventual requirement, but acquisition is gated until source contracts, access controls, terms, privacy, and regional/conflict safety are verified. Do not bypass authentication, payment, robots, or technical restrictions. Public availability does not establish completeness or current operation; disappearance is not closure. Do not geocode or retain facility locations during reconnaissance.

#### Candidate inventory

| ID | Authority / scope | Verified route | Format/cadence | Disposition |
|---|---|---|---|---|
| `az.afsa.food-subjects` | Azerbaijan Food Safety Agency (AFSA/AQTA); registered food subjects and activities, including animal-origin food | [Food subjects search](https://afsa.gov.az/az/qida-subyektleri), [AFSA portal](https://afsa.gov.az/) | Search service exposes query fields; bulk/API route, schema, stable IDs, cadence, licensing, and privacy not pinned | Partial; blocked |
| `az.afsa.livestock-traceability` | AFSA; animal identification/registration and farm-to-table traceability | [Animal identification notice](https://afsa.gov.az/az/heyvan-saglamligi-ve-bioloji-tehlukesizlik/xeberler/heyvanlarin-identiklesdirilmesi-baytarliq-nezaretinin-effektivliyini-artirir), [AQTIS login](https://hiqs.afsa.gov.az/Airs.Web/Account/Login.aspx) | Electronic system exists; login-protected route and sensitive individual/farm records; no automated access or public export verified | Partial; blocked |
| `az.eco.environment-permits` | Ministry of Ecology and Natural Resources; environmental permits/registers | [Ministry site](https://eco.gov.az/) | Public service discovery; exact permit API/export, geometry, cadence, license, privacy, and safety not pinned | Partial; blocked |
| `az.taxes.organizations` | State Tax Service; commercial legal-entity and taxpayer registration data | [State registration](https://www.taxes.gov.az/en/page/qeydiyyat), [public database](https://taxes.gov.az/en/page/ictimai-aciq-melumat-bazasi) | Search/statistical pages and public database; access, fields, cadence, terms, and personal-data boundaries require verification | Partial; blocked |
| `az.stat.livestock-statistics` | State Statistical Committee; aggregate livestock, slaughter, meat, milk, and fishery indicators | [Agriculture statistics](https://www.stat.gov.az/source/agriculture/?lang=en), [2025 agriculture yearbook](https://www.stat.gov.az/menu/6/statistical_yearbooks/source/agriculture_2025.pdf) | Annual tables/yearbooks; current machine API, table IDs, revision/cadence, licensing, and suppression rules not pinned | Partial; not run; aggregate-only |
| `az.afsa.inspections-enforcement` | AFSA inspections, violations, veterinary control, and any public experimentation evidence | [AFSA portal](https://afsa.gov.az/) | Dated notices/reports and search services; stable event API, retention, privacy, and experimentation coverage not verified | Partial; blocked |

#### Automation and release gates

Before live acquisition, pin the exact authorized endpoint/download, schema fingerprint, pagination/query contract, stable identifiers and lifecycle semantics, freshness/cadence, attribution/license, rate limits, privacy/retention, and location-safety rules. A compliant job would fetch only an authorized public snapshot, hash and quarantine it, validate schema/freshness, preserve provenance privately, and ingest only a reviewed safe projection. Sensitive farm or facility locations, personal contacts, or vulnerable operational details stop the run and are escalated.

#### Recommendation

Azerbaijan is not ingestion-ready. The aggregate State Statistical Committee tables are the lowest-risk candidate. AFSA food-subject search is not an authorization for scraping, and the animal-identification system is login-protected and potentially sensitive. Keep all six candidates blocked/not-run until contracts and safety review are complete. Recommend the next unreconned nearby country after inventory check: Turkey.

## BA

### Bosnia and Herzegovina source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Bosnia and Herzegovina is structurally fragmented: state-level coordination coexists with the Federation of BiH, its cantons, Republika Srpska, and Brčko District. The pipeline must model source authority and coverage by administrative entity, not assume one national register. Production acquisition must be fully automated from source discovery/scraping through validation, normalization, provenance, quarantine, and ingestion; this reconnaissance does not authorize publication or replace maintainer review.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `ba.veterinary.approved-food` | State/entity and FBiH veterinary/food-control authorities publish approval and inspection materials; FBiH’s veterinary inspectorate documents food/feed/farm controls. | Medium–low: national completeness requires federated adapters and entity-level discovery. | State list, entity/cantonal coverage, slaughter categories, stable IDs, addresses/coordinates, cadence, license and privacy. |
| `ba.farm-aquaculture` | FBiH official inspection mandate explicitly covers primary animal production, livestock registrations, feed, aquaculture, fishponds and fisheries; RS/Brčko counterparts must be mapped. | Low–medium: entity portals and documents may be interactive or inconsistent. | All-authority holding/aquaculture exports, identifiers, coordinates, cadence, terms and privacy. |
| `ba.environment-permits` | Environmental permitting is divided among state/entity authorities; FBiH and RS environmental ministries/agencies are relevant, but a unified machine-readable permit register was not verified. | Low–medium until entity-specific public APIs/exports are confirmed. | Complete coverage, document/API routes, permit IDs, geometry, licensing and privacy. |
| `ba.bizreg.organizations` | The state judicial BIZREG portal searches separate registers for Brčko, Federation BiH and Republika Srpska; RNS is described as unique, permanent and unrepeatable. | Medium for browser/query automation; API/bulk contract and rate limits are unverified. | Entity-specific fields, stable endpoints, automation permissions, cadence, terms and registered-office privacy. |
| `ba.bhas.statistics` | Agency for Statistics of BiH and entity statistical offices provide official agriculture/livestock/slaughter aggregates; national/entity dimensions must be preserved. | Medium–high for downloadable statistical tables after table IDs are pinned. | Exact slaughter/animal-use tables, entity coverage, API/download route, revisions, license and aggregate-only handling. |
| `ba.inspections-experiments` | FBiH veterinary/food inspectorates publish control plans and responsibilities; animal-experimentation facility data were not found as a stable public national register. | High for published reports/aggregates; low for facility/event extraction. | Entity/cantonal control events, stable IDs, outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Record `state`, `entity`, `canton`, and `Brčko District` authority scope for every source; never merge records solely by name/address.
- Treat government and entity-level records as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farm addresses, permit locations and cantonal records are not automatically safe public facility locations; apply privacy and safety review before releasing addresses or coordinates.
- Adapters must fail closed on changed schemas, missing identifiers, duplicate cross-authority entities, suspicious count changes, and service failures, retaining the previous validated release.

#### Official evidence

- [FBiH Federal Veterinary Inspectorate](https://fuzip.gov.ba/federalni-veterinarski-inspektorat/)
- [FBiH inspection mandate for agriculture, livestock and aquaculture](https://fuzip.gov.ba/unutrasnja-organizacija/federalni-poljoprivredni-inspektorat/)
- [FBiH veterinary/food control plans](https://fuzip.gov.ba/plan-sluzbenih-kontrola-farmi-imanja-goveda-ovaca-koza-i-dr-u-fbih-za-2025-godinu/)
- [BiH BIZREG federated business-register portal](https://bizreg.pravosudje.ba/pls/apex/f?p=186%3A%3A2313976059615753%3A%3ANO%3A%3A)
- [BIZREG explanation of entity/Brčko registers](https://bizreg.pravosudje.ba/pls/apex/f?p=186%3A20%3A4513352517506%3A%3ANO%3A%3AP20_SEKCIJA_TIP%3AKAKO_RADI)
- [Agency for Statistics of BiH](https://bhas.gov.ba/)

#### Effort and blockers

Initial reconnaissance: approximately 4–7 engineering days to inventory state/entity/cantonal authorities and build source-discovery plus deterministic adapters for the strongest veterinary/statistical routes; 7–14 additional days for environmental permits, BIZREG integration and cross-authority reconciliation. Main blockers are fragmented authority, absence of a verified unified facility register, inconsistent entity/cantonal publishing, unverified public APIs, possible document-only routes, and unresolved licensing/privacy/coordinate semantics.

Recommended next country: North Macedonia, subject to checking the existing country inventory before delegation.

## BG

### Bulgaria source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Bulgaria has authoritative surfaces through the Bulgarian Food Safety Agency (BFSA/BАБХ), the national open-data catalogue, environmental systems, the Registry Agency, and the National Statistical Institute.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `bg.bfsa.approved-food` | BFSA maintains public national registers for approved/registered food and feed establishments; its official material links feed approvals to the European Commission list. | Medium: public register discovery is clear, but direct bulk/API format needs probing. | Current establishment list/API, slaughter categories, stable approval IDs, status, addresses/coordinates, cadence, license and privacy. |
| `bg.farm-aquaculture` | BFSA materials identify official registration/control of livestock holdings; agriculture and fisheries authorities are the likely source for aquaculture permits. | Medium for public files; low–medium where portals are interactive or undocumented. | National farm/holding export, aquaculture permit register, identifiers, coordinates, cadence, terms and privacy. |
| `bg.environment-permits` | Ministry/Executive Environment Agency systems provide environmental authorization and integrated-control workflows; public machine-readable read access is not yet pinned. | Medium after a public API/export is confirmed; otherwise document/browser extraction. | Permit/decision API, national coverage, current public availability, geometry, licensing and privacy. |
| `bg.registry-agency.organizations` | Bulgarian Registry Agency’s Commercial Register exposes EIK-keyed company information and public service surfaces; automated bulk/API contract is not verified. | Medium: likely automatable after endpoint/terms are pinned, but CAPTCHAs/auth may constrain it. | Stable API/query route, fields, rate limits, terms, update cadence and registered-office privacy. |
| `bg.nsi.statistics` | National Statistical Institute publishes official agriculture, livestock and slaughter aggregates and statistical data services. | Medium–high for aggregate tables once table IDs/API contracts are pinned. | Exact slaughter/animal-use tables, API/download route, cadence, revisions, license and aggregate-only handling. |
| `bg.inspections-experiments` | BFSA official-control plans/reports document inspection and enforcement responsibilities; a stable public animal-experimentation facility master was not verified. | High for aggregate reports; low for facility/event extraction until a public route is confirmed. | Public inspection/event data, stable IDs, outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Treat BFSA, registry, environmental and statistical sources as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farm addresses, and environmental work points are not automatically safe public facility locations; apply privacy and safety review before releasing addresses or coordinates.
- Adapters must fail closed on changed schemas, missing identifiers, suspicious count changes, CAPTCHAs/authentication, and service failures, retaining the previous validated release.

#### Official evidence

- [BFSA official registers](https://bfsa.egov.bg/wps/portal/bfsa-web/registers)
- [BFSA official-control programme/report evidence](https://bfsa.egov.bg/)
- [European Commission approved feed establishments](https://food.ec.europa.eu/safety/animal-feed/feed-hygiene/approved-establishments_en)
- [Bulgarian national open-data catalogue](https://data.egov.bg/)
- [Executive Environment Agency / environmental system](https://eea.government.bg/)
- [Registry Agency](https://www.registryagency.bg/)
- [National Statistical Institute](https://www.nsi.bg/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin BFSA registers and any agriculture/aquaculture exports, then build deterministic acquisition and validation adapters; 4–8 additional days for environmental documents, registry integration, and inspection/animal-experimentation coverage. Main blockers are undocumented or interactive BFSA routes, incomplete public farm/aquaculture export verification, uncertain environmental read/API access, possible CAPTCHA/authentication on corporate services, and unresolved licensing/privacy/coordinate semantics.

Recommended next country: Serbia, subject to checking the existing country inventory before delegation.

## CA

### Canada source reconnaissance

Status: sanitized metadata handoff; no facility rows, names, addresses, coordinates, or downloaded artifacts are retained here. Last checked 2026-10-01 UTC. This is not publication approval or a healthy-pipeline claim.

#### Comparison

| Source | Role | Access / coverage | Difficulty |
|---|---|---|---|
| CFIA federally registered/export-eligible meat lists | Slaughter and processing evidence | Official HTML with CSV/XML on some lists; federal/export subsets, not complete domestic coverage | Medium-high |
| Provincial meat-plant datasets | Provincial abattoir/meat-plant coverage | Province-specific open data; Ontario verified | Medium |
| AAFC / Statistics Canada | Livestock, slaughter, farm and production aggregates | Open-data/statistical tables; context only, not facility points | Low for context; unsuitable as facility registry |

#### CFIA

Official guidance: <https://inspection.canada.ca/en/food-safety-industry/food-guidance-commodity/meat-products-and-food-animals>. CFIA distinguishes federally licensed and provincially registered establishments, so a federal list is not complete Canadian coverage.

Verified export-list route: <https://inspection.canada.ca/en/importing-food-plants-animals/food-imports/food-specific-requirements/approved-countries/redirectforeignmeatlist>. It exposes CSV/XML, establishment number, country/program filters, activities, and version information, but primarily lists foreign establishments eligible to export to Canada. Country-specific export lists, such as <https://inspection.canada.ca/en/exporting-food-plants-animals/food-exports/requirements-library/mexico-meat-and-poultry/annex-1>, contain Canadian establishment information but are export-eligibility subsets, not necessarily the domestic federal registry.

Establishment numbers are candidate identifiers; semantics across lists require confirmation. Currency is list-specific. Auth, rate limits, redistribution terms, and complete federal coverage remain unresolved. Names, business addresses, phones, and precise locations require privacy screening.

#### Provincial meat plants

Verified Ontario dataset: <https://open.canada.ca/data/en/dataset/a763088c-018d-48b7-bf47-3027a8c725b8>. It covers provincially licensed meat plants, including abattoirs and processing plants, with plant identifiers, contact fields, coordinates, and animal classes. It is Ontario-only, not national. Other provinces require separate source, terms, identifier, cadence, and adapter review. Confirm current licence/attribution and apply coordinate/contact privacy review before use.

#### Agriculture and Statistics Canada

AAFC livestock/slaughter context: <https://agriculture.canada.ca/en/sector/animal-industry/red-meat-and-livestock-market-3>. Additional farm/statistical context includes <https://agriculture.canada.ca/en/sector/animal-industry/canadian-dairy-information-centre/statistics-market-information/farm-statistics> and the Statistics Canada Business Register overview at <https://www.statcan.gc.ca/en/survey/business/1105>. These support aggregate context and validation, not named farms or facility points; preserve suppression, quality, licence, and privacy notes.

#### Readiness block

| Source | Verification | Acquisition | Adapter / validation | Terms/privacy/publication | Blocker / next action |
|---|---|---|---|---|---|
| CFIA | Bounded retrieval on 2026-10-01 returned 572,928 bytes, SHA-256 `d2f042a43e0dc72460c892c67b60e8d0cacf9a91bd85032862664a6deae0cfef`; no `Last-Modified`, `ETag`, workbook effective date, or publication date. The search page says modified 2023-09-18 and disclaims official sanction. | Parsed 874 rows; 858 accepted/listable, 16 quarantined. Imported 858 private graph candidates to an isolated disposable DB; 0 public rows. The one-time E2E staged a restricted queue for 858 unmapped records; its temporary payload was removed afterward. No geocoder was called. | Implemented partial; current BIFF/XLS capture, schema/provenance checks, queue staging, and focused tests pass | Government-sourced only; distinguish federal registration from export eligibility and provincial coverage; minimize fields | 891 was a prior search-page count and is not independently repeated in the current page view; 874 workbook rows are an artifact count, not complete registry coverage. Confirm source freshness, current terms/attribution, queue provider/privacy review, and separately approved candidate import for any future refresh or release |
| Ontario | Open Government Portal dataset/resource structure verified; current resource is Ontario-only | Private current CSV capture exists in ignored restricted staging; tracked evidence retains only row-free metadata | Implemented partial; bilingual/composite headers, duplicate handling, and privacy-safe normalization tests pass | Confirm current licence/attribution and coordinate/contact privacy | Repair prior-run linkage if delta comparison is needed; assess other provinces separately |
| AAFC/Statistics Canada | Official aggregate sources verified | Not performed | Not implemented/tested | Aggregate role only; table-specific licences/suppression notes required | Select aggregate tables and keep separate from facility totals |

#### Unresolved gaps

Verify the complete CFIA federal registry, verify provinces individually, confirm licences/attribution/rate limits/update cadence/stable identifiers, and make project approval, privacy eligibility, and publication-profile decisions separately from government source origin.

## CH

### Switzerland source reconnaissance

Status: row-free reconnaissance only; no names, addresses, coordinates, exports, or private artifacts are retained. Last checked 2026-09-16.

#### FSVO approved food-business list

The authoritative route is the Swiss Federal Food Safety and Veterinary Office (FSVO/BLV) page [Listen bewilligter Schweizer Betriebe](https://www.blv.admin.ch/de/listen-bewilligter-schweizer-betriebe), with German, French, and Italian equivalents. The search/list route observed at [kwk.blv.admin.ch](https://kwk.blv.admin.ch/bewilligungsliste-de/) exposes approval number, facility/operator naming, address/contact material, status/permission date, and activity/type fields. The FSVO explains that food businesses are reported or approved by cantonal enforcement authorities; animal-origin businesses generally require approval, and slaughter/game-processing businesses are governed separately. This is therefore a federated authority view, not proof of a single uniform national register.

The source broadens adapter requirements beyond a simple CSV: multilingual labels must be preserved beside normalized values; approval numbers and dates are observations with lifecycle semantics; list versions and source-language URLs must be retained; and records must not be deduplicated across activity or export-list views without an explicit identity rule. The page exposes precise business addresses and contacts, so raw evidence remains private and public coordinates/addresses require a separate privacy decision. Government origin is not project review or publication approval.

#### Readiness and future integration plan

| Area | Finding | Next bounded step |
| --- | --- | --- |
| Access/format | Public search/list route observed; no stable bulk/API contract verified | Authorized operator captures one list export/page response and records URL, UTC time, hash, bytes, and visible version/date |
| Coverage/cadence | Federal page links multiple establishment families; canton-fed scope and refresh cadence are unclear | Inventory list families and compare two dated snapshots; disappearance means “not observed” |
| Provenance/rights | FSVO is authoritative source origin; reuse/attribution and list-specific terms are not pinned | Obtain terms decision and preserve source-language page/list URLs |
| Privacy | Addresses, phone/email, and coordinates may be present; mixed-use/residential risk is unresolved | Keep contacts restricted; define field-level release profile and coordinate precision policy |
| Adapter | Requires multilingual raw labels, list-family identity, approval lifecycle, and one-to-many activity observations | Implement deterministic private adapter with schema fingerprint, raw-label preservation, quarantine on drift, and source-version linkage |

Difficulty estimate: high (about 4/5). The hard parts are authorization for reproducible capture, federated coverage, multilingual code/label mapping, and privacy-safe release—not parsing.

No adapter, runtime-health claim, or publication authorization is created by this reconnaissance.

## CY

### Cyprus source reconnaissance

Status: metadata-only; Republic of Cyprus jurisdiction only. No facility rows, raw exports, coordinates, traceability data, operational details, or personal data retained.

#### Territorial scope and safety

This inventory describes sources issued by the Republic of Cyprus and its authorities. It does not claim coverage, authority, or data completeness for northern Cyprus or areas administered by other authorities. Do not silently merge jurisdictions or treat absence from Republic of Cyprus sources as absence elsewhere. Fully automated acquisition-to-ingestion remains required eventually, but acquisition is gated by source contracts, terms, privacy, and safety review. Do not bypass access controls; missing or stale records are not closure; do not geocode during reconnaissance.

#### Candidates

| ID | Authority/scope | Route | Format/cadence | Disposition |
|---|---|---|---|---|
| `cy.vs.approved-food` | Republic of Cyprus Ministry of Agriculture Veterinary Services; approved animal-origin establishments/slaughterhouses | [Approved establishments](https://www.moa.gov.cy/moa/vs/vs.nsf/All/9F6A5DB7308579ACC225764D001D01AF?OpenDocument=&print=), [registered establishments](https://www.moa.gov.cy/moa/vs/vs.nsf/vs14_en/vs14_en) | Dated PDF/HTML documents; exact full set, schema, stable IDs, update cadence, licensing, privacy not pinned | Partial; blocked |
| `cy.vs.farms-livestock` | Republic of Cyprus Veterinary Services and agriculture authorities; livestock holdings/animal identification | [Veterinary Services](https://www.moa.gov.cy/moa/vs/vs.nsf) | Web/service routes; public machine export, IDs, cadence, privacy, and territorial coverage not verified | Partial; blocked |
| `cy.environment-permits` | Republic of Cyprus environmental/EIA and waste-permit authorities | [Department of Environment](https://www.moa.gov.cy/moa/environment/environment.nsf) | Register/service discovery; exact permit API/export, geometry, cadence, license and privacy not pinned | Partial; blocked |
| `cy.companies.registry` | Republic of Cyprus Registrar of Companies and Intellectual Property | [Companies Section](https://www.companies.gov.cy/en/) | eSearch/services and statistics; bulk/API, access terms, stable IDs and personal-data policy not verified | Partial; blocked |
| `cy.cystat.livestock-meat` | Statistical Service of Cyprus; aggregate livestock and meat production | [Production of meat PxWeb](https://cystatdb.cystat.gov.cy/pxweb/en/8.CYSTAT-DB/8.CYSTAT-DB__Agriculture%2C%20Livestock%2C%20Fishing__Livestock/0320031E.px/), [farm survey](https://www.gov.cy/en/economy-and-finance/results-of-the-farm-structure-survey-of-agricultural-and-livestock-holdings-2023/) | PxWeb/table and recurring survey publications; API/query contract, revisions, licensing, suppression not fully pinned | Partial; not run; aggregate-only |
| `cy.vs.inspections-enforcement` | Republic of Cyprus Veterinary Services inspection/enforcement and public animal-use evidence | [Veterinary Services](https://www.moa.gov.cy/moa/vs/vs.nsf) | Reports/services; stable event/experimentation master, retention, privacy not verified | Partial; blocked |

#### Gates

Pin exact authorized endpoints/documents, format/schema fingerprint, stable IDs/lifecycle, freshness/cadence, attribution/license, rate limits, privacy/retention, and Republic-of-Cyprus territorial scope. Hash and quarantine authorized snapshots, validate them, preserve provenance privately, and ingest only a reviewed safe projection. Sensitive locations, personal contacts, or cross-jurisdiction ambiguity stop and escalate.

Cyprus is not ingestion-ready. CYSTAT aggregate tables are the lowest-risk follow-up. Veterinary documents remain blocked until machine contracts, terms, privacy, and territorial completeness are reviewed. Recommend next unreconned nearby country after inventory check: Lebanon.

## CZ

### Czechia source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion retained. Official routes checked 2026-09-16.

#### Decision

Czechia is a medium-effort candidate. The State Veterinary Administration (SVS) publishes registered and approved establishment lists, including EU food, ABP, feed and aquaculture categories; the government and statistical registers provide corporate and aggregate statistics; environmental permits require separate registry work.

#### Source inventory

| Source | Route/findings | Format/cadence/IDs | Privacy/automation |
|---|---|---|---|
| Approved food/slaughter establishments | [SVS registered/approved establishments](https://en.svs.gov.cz/registered-subjects/) | Lists cover EU food, conditional approval, ABP, feed-related, transport and aquaculture; filters and update dates are exposed, exact bulk contract requires capture | Approval number, activity, region and address expected; no coordinates verified. Strong candidate, medium effort; confirm terms/privacy. |
| Farms/intensive/aquaculture | SVS animal registers and [aquaculture list category](https://en.svs.gov.cz/registered-subjects/) | Public aquaculture/animal establishment categories; national intensive-farm export not verified | Treat holdings and locations as sensitive; no inferred rows. Medium/high effort. |
| Inspections/enforcement and experiments | SVS control/animal-welfare surfaces | No stable national public facility-level experiment/enforcement dataset verified | Keep events/annual aggregates separate; high privacy. |
| Environmental permits | Czech environmental permit/document routes require separate verification | Format/API/cadence unresolved | High effort; verify identifiers, geometry, licensing and sensitive sites. |
| Corporate/statistics | [gov.cz statistical registers](https://portal.gov.cz/sluzby-vs/ziskani-zverejnenych-informaci-ze-statistickych-registru-S4953) and Czech Statistical Office | Open CSV/company register exports and official aggregate tables; table/API contracts require pinning | Identity-only corporate crosswalk; aggregate slaughter/animal-use statistics separate. Medium effort. |

#### Gates

First implementation order: SVS approved-establishment exports, then corporate/statistics sources. Require URL/API contract, hash/bytes, timestamps, content type, schema fingerprints, pagination/count checks, stable IDs, category preservation and quarantine on drift. No geocoding or inferred identity authorized.

Blockers: exact SVS file URLs/headers/terms, farm/aquaculture coverage, public inspections/experiments, environmental permit API, corporate access, and privacy/release review. Publication remains blocked pending ethics, rights, privacy, coverage and maintainer approval.

Recommended next country after Czechia: Slovakia, using separate veterinary, farm, environmental, corporate and statistics authorities.

## EE

### Estonia source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion retained. Official routes checked 2026-09-16.

#### Decision

Estonia is a strong medium-effort candidate. The Agriculture and Food Board (PTA) exposes approved/registered food and animal-sector registers; PRIA publishes public animal-register and geospatial establishment data; Keskkonnaamet exposes environmental permit systems; Äriregister provides corporate identifiers; and Statistics Estonia provides PxWeb tables. Approval, farm location, aquaculture, permits, inspections, corporate identity, and statistics must remain separate evidence products.

#### Source inventory

| Source | Official route and findings | Cadence / format / identifiers | Location, terms, privacy, automation |
|---|---|---|---|
| Approved food/slaughter establishments | [PTA registers and datasets](https://pta.agri.ee/riiklikud-registrid-ja-andmekogud) provides notified/licensed food operators and animal-sector lists; EU approved-establishment links are also surfaced | Current list/download formats require capture; approval/registry numbers, operator, activity and address expected | Verify current CSV/XLSX/API and licence. Medium effort; names/addresses need privacy review. |
| Farms and intensive animal sites | [PRIA public data](https://www.pria.ee/registrid/avalikud-andmed) and [spatial-data documentation](https://www.pria.ee/sites/default/files/2024-06/pindalatoetuste_ja_loomade_registri_tegevuskohade_ruumiandmed_25062024.pdf) | Public establishment data include location ID, activity/status, registration number, county/municipality/address, coordinates and species; prior-day data is described | Strong candidate but animal/property data can expose sensitive locations. Verify current download/service, CRS, terms and field suppression; medium/high effort. |
| Aquaculture | PRIA animal-register public establishment data; EU veterinary registers for approved sites | Same register categories include aquaculture establishments; current aquaculture-specific bulk contract unresolved | Keep aquaculture separate from farms/food approvals; no inferred rows. |
| Animal experimentation | PTA/official animal-welfare and research guidance | No public facility master or stable animal-use statistics route verified | High privacy; keep research institutions/protocols aggregated and separate. |
| Inspections/enforcement | PTA register/control surface and official notices | No national row-level inspection/enforcement export verified | Model events separately; absence is not closure. High effort/fragmented. |
| Environmental permits | [Keskkonnaamet permit notices/KOTKAS](https://keskkonnaamet.ee/keskkonnateadlikkus-avalikustamised/raagi-kaasa/lubade-eelnoude-avalik-valjapanek) | KOTKAS contains post-2017 complex permits and post-2020 environmental permits; searchable documents, cadence route-specific | Strong permit evidence candidate but UI/document extraction is high effort. Verify terms, identifiers, geometry and sensitive-site exposure. |
| Corporate identifiers | Estonian commercial register / Äriregister route; current public API contract not verified in this pass | Business registry code is expected stable identifier; format/auth unresolved | Identity-only crosswalk; suppress personal/sole-trader/residential data. Medium effort. |
| Slaughter/animal-use statistics | [Statistics Estonia PM190](https://andmed.stat.ee/en/stat/majandus__pellumajandus__pellumajandussaaduste-tootmine__loomakasvatussaaduste-tootmine/PM190) and [livestock statistics metadata](https://stat.ee/et/metaandmed/21203) | PM190 is monthly slaughter in approved meat establishments; Statistics Estonia open data states CC BY-SA 4.0; PxWeb route/table IDs require pinning | Aggregate only; preserve dimensions/revisions. Low/medium effort. |

#### Automation and gates

First implementation order: verify PTA approved-establishment exports, then PRIA establishment geospatial/public data, corporate IDs, and Statistics Estonia aggregates. Require URL/API contract, hash/bytes, timestamps, content type, schema fingerprints, pagination/count checks, stable IDs, CRS/precision checks and quarantine on drift. No geocoding or inferred identity is authorized.

Blockers: current PTA bulk routes and terms; PRIA current service/download contract and privacy/CRS semantics; aquaculture-specific scope; public research/inspection routes; environmental document extraction; and corporate API access. Publication remains blocked pending ethics, rights, privacy, coverage, and maintainer approval.

Recommended next country after Estonia: Latvia, using separate food, farm/aquaculture, environmental, corporate and statistics authorities.

## FI

### Finland source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion were retained. Official routes checked 2026-09-16.

#### Decision

Finland is a strong medium-effort candidate. The Finnish Food Authority (Ruokavirasto) publishes approved establishments and animal-sector registers; the Finnish Transport and Communications Agency/Environmental Institute provide environmental and geospatial surfaces; PRH/YTJ provides corporate identifiers; and Statistics Finland exposes PxWeb statistics. Aquaculture, farms, approvals, inspections, permits, and statistics must remain separate evidence products.

The required pipeline is fully automated end-to-end: scheduled retrieval, hashing, schema validation, provenance, normalization, privacy/review gates, and guarded ingestion. Browser-only searches/manual exports are reconnaissance fallbacks, not production routes.

#### Source inventory

| Source | Route and findings | Cadence / format / identifiers | Location, terms, privacy, automation |
|---|---|---|---|
| Approved animal-origin establishments/slaughterhouses | [Ruokavirasto approved establishments](https://www.ruokavirasto.fi/en/companies/food-sector/food-establishments/approved-establishments/) and EU approved-establishment context | Authority pages link establishment lists and approval guidance; exact current bulk file/API and section headers require capture | Approval number, operator/site and activity fields expected; address/coordinates unresolved. Verify Finnish/EU reuse terms and mixed-address privacy. Medium effort candidate. |
| Feed and animal-by-products | [Ruokavirasto feed and ABP guidance/register surface](https://www.ruokavirasto.fi/en/companies/feed/) | Register/list formats and cadence require live verification | Keep registration/approval categories separate; no coordinates assumed. Terms and coverage unresolved. Medium/high effort. |
| Farms/intensive agriculture | [Natural Resources Institute Finland (Luke) statistics](https://www.luke.fi/en/statistics) and Finnish agriculture registers | Public statistics are aggregate; a public national intensive-farm facility export was not verified | Farm/property/person data are sensitive. Do not infer facility rows from livestock totals; blocked pending authorized route. |
| Aquaculture | [Luke aquaculture statistics](https://www.luke.fi/en/statistics/aquaculture) and Finnish environmental/geospatial services | Statistics and possible geospatial datasets; current permit/site API not verified | Separate production statistics from licensed sites. Coordinates/terms/API contract unresolved; medium/high effort. |
| Animal experimentation | [Animal Experiment Board / Finnish Food Authority guidance](https://www.ruokavirasto.fi/en/animals/animal-experiments/) | Annual reports/guidance; no public facility master verified | Keep institutions, protocols and locations restricted/aggregated. High privacy and medium/high automation effort. |
| Inspections/enforcement | Ruokavirasto control and food-establishment guidance | Annual/authority reports; no national row-level enforcement API verified | Model observations/events separately from approvals; absence is not closure. High effort/fragmented. |
| Environmental permits/releases | [Finnish Environment Institute](https://www.syke.fi/en-US/Open_information) and environmental permit services | Open environmental datasets/services exist, but a stable national animal-facility permit export was not verified | Verify license, geometry precision, permit identity and sensitive-site exposure. Medium/high effort. |
| Corporate identifiers | [PRH/YTJ open data](https://www.prh.fi/en/uutislistaus/uutiset/2020/P_23520.html) | Organization/business IDs and downloadable/API routes require current access verification | Identity-only crosswalk; suppress personal/sole-trader and residential details. Low/medium effort. |
| Slaughter/animal-use statistics | [Statistics Finland PxWeb](https://stat.fi/en/services/statistical-data-services/statistical-databases) and Luke statistics | Open PxWeb/API or downloads; table IDs, cadence and license need pinning | Aggregate only; preserve dimensions/revisions and do not create facility entities. Low/medium effort. |

#### Automation and release gates

First implementation order: verify Ruokavirasto approved-establishment exports, then corporate ID crosswalk and statistics; treat aquaculture/environment as separate adapters. Require URL/API contract capture, hash/bytes, timestamps, content type, schema fingerprints, pagination checks, stable IDs, category preservation, CRS/precision checks, and quarantine on drift. No geocoding or inferred identity is authorized.

Open blockers: current bulk routes and exact schemas for approved food/feed/ABP lists; national farm/intensive-site scope; aquaculture permit/site API; inspection/enforcement and environmental permit exports; research-facility privacy; and source-specific licensing. Publication remains blocked pending ethics, rights, privacy, coverage, and maintainer approval.

Recommended next country after Finland: Estonia, with separate food, agricultural, environmental, corporate and statistics routes.

## GE

### Georgia source reconnaissance

Status: metadata-only reconnaissance; no facility rows, raw exports, coordinates, or personal data were retained.

#### Scope and safety

Georgia is not yet in the source registry. This pass covers official food-safety, farm/livestock, environmental, corporate, and statistics discovery only. Fully automated acquisition through validation, quarantine, transformation, and ingestion remains the eventual requirement; no automation may acquire or publish facility-level data until the source contract, terms, privacy, and publication review are complete. A public list is not proof of current operation or completeness. Missing or stale records are recorded as not observed, never inferred as closure. Do not geocode or retain addresses/coordinates during reconnaissance.

#### Candidate inventory

| ID | Authority / scope | Verified route | Format/cadence | Disposition |
|---|---|---|---|---|
| `ge.nfa.approved-food` | National Food Agency (NFA); registered slaughterhouses and recognized animal-origin food operators | [Registered slaughterhouses](https://nfa.gov.ge/Ge/Page/List%20of%20Slaughterhouses%20Registered%20in%20Georgia), [recognition guidance](https://nfa.gov.ge/Ge/Page/Guidelines%20for%20Recognition), [veterinary-control registers](https://www.nfa.gov.ge/Ge/Page/Veterinary%20Control) | Periodically updated downloadable files are advertised; exact URL, format, schema, stable ID, cadence, terms, and privacy policy not pinned | Partial; blocked |
| `ge.nfa.farms-livestock` | NFA primary-production controls, livestock identification/registration, feed and recognized primary-production operators | [Primary production control](https://nfa.gov.ge/Ge/Page/Primary%20production%20control) and [NFA English portal](https://www.nfa.gov.ge/en) | Linked lists/registers and electronic services; bulk/API contract, scope, cadence, IDs, and location-sensitivity not verified | Partial; blocked |
| `ge.nea.environment-permits` | National Environment Agency; environmental permits and related public environmental information | [NEA official site](https://nea.gov.ge/) | Public services/register routes require endpoint and export verification; format, cadence, geometry, license, and privacy not pinned | Partial; blocked |
| `ge.napr.organizations` | National Agency of Public Registry; entrepreneur and legal-entity identifiers | [NAPR](https://www.napr.gov.ge/) | Online extracts/services are discoverable; authorized bulk/API access, fields, fees, rate limits, cadence, and personal-address policy not verified | Partial; blocked |
| `ge.geostat.slaughter-statistics` | National Statistics Office of Georgia; aggregate livestock slaughterhouse, meat-production, and related agricultural indicators | [Geostat agriculture](https://www.geostat.ge/en/modules/categories/755/section-5-livestock-poultry-and-beehives), [slaughterhouse survey](https://www.geostat.ge/en/single-news/3781/survey-results-for-livestock-slaughterhouses-elevators-and-cold-storage-facilities-2025) | Recurring quarterly/annual publications, often PDF/XLS; table IDs, machine API, revision policy, and suppression rules not pinned | Partial; not run; aggregate-only |
| `ge.nfa.inspections-experiments` | NFA veterinary/food-control findings and any public animal-experimentation evidence | [Veterinary control](https://www.nfa.gov.ge/Ge/Page/Veterinary%20Control) | Dated control results and registers are published as resources; stable event API, retention, privacy, and experimentation coverage not verified | Partial; blocked |

#### Automation and release gates

Before live acquisition, pin the exact official download/API route, schema fingerprint, pagination, stable identifiers and lifecycle semantics, observed cadence/freshness, attribution/license, rate limits, privacy/retention terms, and whether facility locations may be retained. A compliant job would fetch only an authorized public snapshot, hash and quarantine it, validate schema/freshness, preserve source provenance privately, and ingest only a reviewed safe projection. No raw artifacts or facility rows belong in this repository. Any sensitive location, personal contact, or ambiguous operational record stops the run and is escalated.

#### Recommendation

Georgia is not ingestion-ready. The lowest-risk next step is an aggregate-only Geostat adapter contract; NFA facility lists should remain blocked until the download links and publication terms are captured and safety-reviewed. NAPR and NEA should be treated as separate services, not silently joined to NFA records. Recommend the next unreconned nearby country only after checking the orchestrator inventory.

## HR

### Croatia source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Croatia has a useful official open-data surface for animal-origin establishments, aquaculture permits, environmental permits, business identity, and aggregate statistics.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `hr.approved-food` | National CKAN catalogue exposes an approved animal-origin food-establishment register as a public WEB resource, and related registered-establishment data as XLS. | Medium: catalogue discovery can be automated; WEB/export contract needs probing. | Stable direct URL, schema, update cadence, approval IDs, address/coordinate semantics, license and privacy. |
| `hr.aquaculture-permits` | CKAN exposes the Ministry aquaculture permit register as XLS and states the ministry maintains and publishes it under the Aquaculture Act. | Low–medium: scheduled XLS retrieval and hash/version tracking are plausible. | Direct resource URL, schema, cadence, identifiers, coordinates and terms. |
| `hr.environment-permits` | National CKAN lists environmental permit/decision registers, including integrated environmental conditions. | Medium–high: CKAN metadata/resources are machine-discoverable, but documents may require extraction. | Current publisher, complete animal-facility coverage, document/API route, geometry, licensing and privacy. |
| `hr.business-register` | Croatian Court Register provides a public API surface with MBS, OIB, status, company, registered office/address and legal form; registration is required. | Medium: REST XML/JSON ingestion is automatable after account credentials are provisioned. | Credentials/quotas, terms, legal-person-only matching and address-use policy. |
| `hr.statistics` | Croatian Bureau of Statistics publishes official statistical registers and data services; CKAN includes business-register time series. | Low–medium for aggregates: table/API identifiers and revision metadata must be pinned. | Slaughter and animal-use table IDs, API contracts, cadence, licensing and aggregate-only handling. |
| `hr.inspections-experiments` | State Inspectorate and Ministry/official statistical surfaces identify control and animal-experimentation responsibilities. | High for reports/aggregates; low for facility-level extraction until a public register is confirmed. | Public facility/event route, stable IDs, publication scope, privacy and retention constraints. |

#### Compliance and ingestion notes

- Treat catalogue metadata as government-sourced evidence, not project approval or proof of current operation.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, coordinates, IDs, licensing, and privacy decisions explicitly. A missing source snapshot means “not observed,” not closure.
- Facility addresses and coordinates require privacy/safety screening; corporate registered offices are not automatically operating sites.
- Candidate adapters should fail closed on changed schemas, missing IDs, suspicious count changes, and inaccessible resources, retaining the previous validated release.

#### Official evidence

- [Croatian CKAN agriculture organization](https://data.gov.hr/ckan/en/organization/ministarstvo-poljoprivrede?_tags_limit=0&publisher_type=public_sector&tags=poljopriveda)
- [Approved animal-origin food establishments dataset](https://data.gov.hr/ckan/en/dataset/upisnik-odobrenih-objekata-u-poslovanju-s-hranom-za-zivotinje)
- [Aquaculture permits dataset](https://data.gov.hr/ckan/hr/dataset/registar-dozvola-u-akvakulturi)
- [Sanitary food-register guidance](https://inspektorat.gov.hr/ustrojstvo-77/7-sektor-sanitarne-inspekcije/evidentiranje-i-vodjenje-registra-subjekta-i-pripadajucih-objekta-u-poslovanju-s-hranom-iz-nadleznosti-iz-nadleznosti-sanitarne-inspekcije/431)
- [Court Register public API](https://sudreg-data.gov.hr/ords/r/srn_rep/vanjski-srn-rep/home)
- [Croatian Bureau of Statistics publishing programme](https://dzs.gov.hr/usluge/objavljivanje/program-publiciranja-2026/2439)

#### Effort and blockers

Initial source reconnaissance: approximately 2–4 engineering days to pin the approved-food and aquaculture routes, build deterministic acquisition/validation adapters, and produce sanitized fixtures; 3–7 additional days for environmental-document extraction and inspection/animal-experimentation coverage. The main blockers are unstable or undocumented resource URLs, undefined refresh cadence, possible registration/authentication for the Court Register API, and unresolved privacy/licensing/coordinate semantics.

Recommended next country: Romania, subject to checking the existing country inventory before delegation.

## IN

### India accountability-source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, personal data, or production ingestion artifacts are committed. Checked 2026-09-17 against `AGENTS.md` and `docs/ETHICS.md` (policy v1.0, reviewed 2026-09-12).

#### Why India

India is not represented by a country adapter or existing `country-recon-in.md`. It is a high-value accountability graph candidate because food-business licensing, corporate identity, environmental compliance, and national livestock statistics are administered by different authorities. The sources can support relationships among a regulated premise, its legal entity, applicable authority, and regional animal-production context without treating an aggregate count as a facility fact.

#### Source assessment

| Source | Evidence and shape | Linkage value | Difficulty/status |
| --- | --- | --- | --- |
| FSSAI FoSCoS | Public Food Safety Compliance System; FSSAI states that FBOs can be searched/verified and the portal exposes licensing/registration statistics. Expected fields: FSSAI number, premise/business name, kind of business, state, validity/status. [Portal](https://foscos.fssai.gov.in/) · [FSSAI FAQ](https://www.fssai.gov.in/upload/uploadfiles/files/FAQs_Licensing_Registration_26_07_2022.pdf) | Primary regulated-premise identifier; join candidate to company name, state and business category | Medium; blocked pending authorized search/export contract, code lists, terms, privacy and rate limits |
| DAHD livestock statistics | Animal Husbandry Statistics division publishes annual Basic Animal Husbandry Statistics and quinquennial livestock census, including species, use, sex/age and state-level production/population. [Official page](https://dahd.gov.in/schemes/programmes/animal-husbandry-statistics) | Independent regional/species context; detects implausible interpretations but cannot identify a facility | Low–medium; not-run pending stable table/download IDs and revision metadata |
| MCA company master | Ministry of Corporate Affairs describes public company/LLP master information, including legal status, incorporation and registered-office fields. [MCA](https://www.mca.gov.in/) · [MCA compendium](https://www.mca.gov.in/Ministry/pdf/Compendium.pdf) | CIN/LLPIN and legal name can corroborate FSSAI operator identity and continuity | High; public lookup is not a verified bulk/API contract; personal/director fields must be excluded |
| CPCB/environmental compliance | CPCB publishes national environmental monitoring/compliance material and technology-provider policy; environmental control is also implemented by State Pollution Control Boards. [CPCB](https://cpcb.nic.in/) · [data policy](https://cpcb.nic.in/upload/thrust-area/DATA-POLICY.pdf) | Permit/consent/monitoring/enforcement edges can connect regulated premises to environmental authority and time | High; no single national facility export verified; state coverage and identifiers unresolved |

#### Accountability graph and sequencing

1. Establish a bounded, authorized FoSCoS observation contract. Preserve FSSAI number, raw status, validity dates, state, business category and source timestamp; do not assume a license proves current operation or animal agriculture.
2. Resolve only organization-level MCA fields needed to corroborate the operator. Keep registered-office addresses distinct from operating premises and never publish director or residential information.
3. Map CPCB and State PCB public routes as separate authority families. A consent, inspection, monitoring record or enforcement action is not interchangeable with an FSSAI license; preserve authority, document, date and status separately.
4. Add DAHD aggregates as a context layer keyed by state/district, species, measure and reference period. Never allocate an aggregate to a named company or reverse-engineer small cells.

#### Provenance, privacy and publication gates

Future acquisition must record URL, retrieval timestamp, HTTP method/status, content type, byte size, SHA-256, supplied publication/effective date, schema fingerprint and adapter/configuration version. Raw, parsed, normalized, quarantined, reviewed and released layers remain separate. Source disappearance is “not observed,” not closure. Schema drift, missing identifiers, CAPTCHA/authentication, suspicious count changes and ambiguous identity matches fail closed into review/quarantine.

FSSAI premises and MCA registered offices may expose personal or mixed residential/business locations; suppress precise addresses and coordinates while privacy status is unresolved. Government origin is not project approval, factual review, current operation or completeness. Publication remains blocked until terms, privacy eligibility, project review, release approval and authorized maintainer availability are separately recorded.

#### Blockers and recommended effort

The main blockers are the absence of a documented public FoSCoS bulk contract, MCA access/rate-limit semantics, the fragmented CPCB/SPCB landscape, and unclear reuse/coordinate rules. A first adapter tranche should take approximately 3–5 engineering days after authorized contracts are pinned; environmental/state expansion is a separate 5–10 day effort. No adapter is built in this reconnaissance.

## LB

### Lebanon source reconnaissance

Status: metadata-only reconnaissance; no facility rows, raw exports, coordinates, traceability data, operational details, or personal data were retained.

#### Scope and safety

This pass covers official Lebanese sources for slaughter/animal-product establishments, livestock and farms, environmental permits/EIA, corporate identity, and aggregate statistics. Lebanon's conflict, displacement, and operational-security context requires heightened safeguards: do not retain or publish facility-level locations, farm/animal traceability, worker or owner information, or details that could increase risk to people or vulnerable operations. Public availability does not establish completeness, current operation, factual accuracy, project approval, or publication eligibility. A missing source record means “not observed,” never closure.

#### Candidate inventory

| ID | Authority / scope | Verified route | Format/cadence | Disposition |
|---|---|---|---|---|
| `lb.moa.approved-food` | Ministry of Agriculture; sanitary registration of poultry/livestock slaughterhouses and animal-origin food factories/warehouses | [Animal-wealth regulatory decisions](https://www.agriculture.gov.lb/Subjects/Animal-Wealth/laws), [Directorate of Animal Resources](https://agriculture.gov.lb/adminstrative-transactions/DirectorateOfAnimalResources) | Arabic web pages and linked decisions/PDFs; no authorized bulk/API contract, stable identifier, cadence, terms, or safe location boundary pinned | Partial; blocked |
| `lb.moa.farms-livestock` | Ministry of Agriculture; health registration of poultry and dairy cattle/sheep/goat farms; farmer registry | [Animal-wealth decisions](https://www.agriculture.gov.lb/Subjects/Animal-Wealth/laws), [2025 farmer-registry summary](https://www.agriculture.gov.lb/Media/News/2025/Summary-Report-%E2%80%93-Farmers-Registry-in-Lebanon) | Web guidance and aggregate announcement; registry fields, export/API, IDs, cadence, licensing, privacy and displacement/safety controls unknown | Partial; blocked; aggregate context only |
| `lb.moe.environment-eia` | Ministry of Environment; environmental review, prior screening/EIA and facility investment controls | [Environment Protection Law 444](https://moe.gov.lb/%D8%A7%D9%84%D9%88%D8%B2%D8%A7%D8%B1%D8%A9/%D8%A7%D9%84%D9%82%D9%88%D8%A7%D9%86%D9%8A%D9%86-%D9%88%D8%A7%D9%84%D8%A7%D9%86%D8%B8%D9%85%D8%A9/%D8%A7%D9%84%D9%82%D9%88%D8%A7%D9%86%D9%8A%D9%86/%D9%82%D8%A7%D9%86%D9%88%D9%86-%D8%B1%D9%82%D9%85-444-%D8%AD%D9%85%D8%A7%D9%8A%D8%A9-%D8%A7%D9%84%D8%A8%D9%8A%D9%8A%D8%A9.aspx), [SEA in Lebanon](https://www.moe.gov.lb/MOE%20Site/SEA/SEA%20in%20Lebanon.htm) | Legal/framework pages; no current public permit register/export, schema, identifiers, cadence, licensing, or safe geometry route pinned | Partial; blocked |
| `lb.justice.companies` | Ministry of Justice; commercial register and company/trader search | [Commercial Register](https://cr.justice.gov.lb/index.aspx) | Interactive search; Beirut joint-stock coverage is explicitly limited; machine route, fees, fields, cadence, terms and personal-address policy unknown | Partial; blocked; do not bypass access controls |
| `lb.industry.food-guide` | Ministry of Industry; licensed food factories, including meat/slaughterhouse activity categories | [Industrial Guide](https://www.industry.gov.lb/IndustrialStatistics/IndustrialGuide) | Web guide and 2022 licensed-factory lists; download/schema/IDs, update cadence, reuse terms, and address safety require review | Partial; blocked |
| `lb.cas.livestock-statistics` | Central Administration of Statistics; aggregate livestock/agriculture indicators | [CAS](https://www.cas.gov.lb/) | Official publications and tables; table/API identifiers, revision cadence, terms and suppression rules not pinned | Partial; not run; aggregate-only |

#### Automation and release gates

Before any live acquisition, pin the exact official endpoint or download, format/schema fingerprint, pagination, stable identifiers and lifecycle semantics, freshness/cadence, attribution/licence, rate limits, access controls, privacy/retention rules, and conflict-sensitive location policy. Any compliant future job must use authorized bounded retrieval, private provenance, quarantine, schema validation, and a reviewed safe projection. No facility rows, raw artifacts, coordinates, traceability or operational details belong in this repository. Stop and escalate on authentication, payment, CAPTCHA, robots restrictions, sensitive material, or ambiguous exposure.

#### Recommendation

Lebanon is not ingestion-ready. CAS aggregate statistics are the lowest-risk follow-up contract. Ministry of Agriculture regulatory pages can support a later assisted metadata review, but establishment/farm acquisition remains blocked pending a safe authorized route and human review. Recommend the next unreconned country only after orchestrator inventory review; do not infer Lebanon coverage from these sources.

## LT

### Lithuania source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion retained. Official routes checked 2026-09-16.

#### Decision

Lithuania is a strong medium-effort candidate. VMVT publishes open machine-readable veterinary-control and food-establishment data; the national open-data portal exposes API/CSV/JSON/JSONL resources; PRIA-equivalent agricultural registers and environmental permit systems provide separate farm/environment evidence; and Statistics Lithuania provides official statistical tables. Approval, farm/aquaculture, permits, inspections, corporate identity, and statistics remain distinct.

#### Source inventory

| Source | Route/findings | Format/cadence/IDs | Privacy/automation |
|---|---|---|---|
| Approved food/slaughter establishments | [VMVT open data/registers](https://vmvt.lrv.lt/lt/atviri-vmvt-duomenys-ir-registrai/atviri-duomenys/) and [open control dataset](https://data.gov.lt/dataset/valstybines-veterinarines-kontroles-subjektai) | Public food/animal-origin registers; dataset offers API, CSV, JSON and JSONL; update cadence varies | Contains subject IDs, approval/registration numbers, activity, address and geolocation. Strong candidate, medium effort; verify current terms and suppress personal/mixed addresses. |
| Farms/intensive agriculture/aquaculture | [PRIA public data](https://www.pria.ee/registrid/avalikud-andmed) is Estonia; Lithuania’s VMVT open animal registers expose herd/control data | Current Lithuanian facility export and farm coordinate contract require capture | Treat animal-holder/property data as sensitive; no inferred farm rows. Medium/high effort. |
| Environmental permits | Lithuanian environmental permit/open-data routes require verification | Format/cadence/IDs unresolved | Keep permits separate; high effort until stable bulk/API route. |
| Animal experimentation | VMVT/official animal-welfare guidance | No public facility master verified | Aggregate and anonymize; high privacy. |
| Inspections/enforcement | VMVT open control dataset includes inspection and subject identifiers, dates, deviations and measures | API/CSV/JSON/JSONL; variable update cadence | Model dated events separately from approvals; medium effort after schema/version validation. |
| Corporate identifiers | Lithuanian JAR/company register route, current public API not verified | Legal-person code expected stable | Identity-only crosswalk; suppress personal/sole-trader/residential data. Medium effort. |
| Slaughter/statistics | Statistics Lithuania official PxWeb tables; VMVT annual control reports | Machine-readable statistical tables; table IDs/cadence require pinning | Aggregate only; preserve revisions/dimensions. Low/medium effort. |

#### Gates

First implementation order: VMVT approved/control API resources, then statistics and reviewed corporate identity links. Require URL/API contract, hash/bytes, timestamps, content type, schema fingerprints, pagination/count checks, stable IDs, category preservation, coordinate CRS/precision checks and quarantine on drift. No geocoding or inferred identity authorized.

Blockers: exact VMVT resource contracts/terms, farm/aquaculture coverage, environmental permits, research facilities, corporate API access and publication/privacy review. Publication remains blocked pending ethics, rights, privacy, coverage and maintainer approval.

Recommended next country after Lithuania: Poland, using separate food, farm, environment, corporate and statistics authorities.

## LV

### Latvia source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion retained. Official routes checked 2026-09-16.

#### Decision

Latvia is a strong medium-effort candidate. The Food and Veterinary Service (PVD/FVS) publishes machine-readable approved/registered enterprise data and many XLSX lists; the Agricultural Data Centre/LDC exposes slaughterhouse and livestock registers; the environmental authority publishes permit datasets; and the official statistics portal provides a machine-readable API. Farm and aquaculture locations require separate privacy treatment.

#### Source inventory

| Source | Route and findings | Cadence / format / identifiers | Location, terms, privacy, automation |
|---|---|---|---|
| Approved food/slaughter establishments | [PVD/FVS registers](https://registri.pvd.gov.lv/en/cr) and [machine-readable enterprise export](https://pakalpojumi.pvd.gov.lv/en/opendata_files/ipvd_object_opendata) | PVD lists animal-origin Sections 0–XV and ABP/feed categories as XLSX; enterprise register offers `ur-csv.zip`, free and machine-readable | Approval/registration IDs, operator/activity/address expected; coordinates unresolved. Strong candidate, medium effort; verify CC/terms and suppress mixed residential addresses. |
| Slaughterhouses | [LDC public slaughterhouse register](https://registri.ldc.gov.lv/en/slaughterhouses) | Public filtered register; exact export/API/cadence unresolved | Separate from PVD approval lists; verify stable IDs, address and terms. Medium/high effort. |
| Farms/intensive agriculture | [LDC registers](https://registri.ldc.gov.lv/) and agricultural statistics | Herd/location register and livestock statistics are exposed; public facility export scope requires verification | Animal-holder/property data can identify individuals and sensitive sites. Do not ingest rows until authorization/privacy review. |
| Aquaculture | Official aquaculture establishment lists are linked through PVD/LDC registers | XLSX/list routes exist but current direct contract unresolved | Treat locations and permits separately; coordinates/terms require capture. Medium effort after contract verification. |
| Environment/permits | [Environmental permits dataset](https://data.gov.lv/dati/dataset/izsniegtas-atlaujas-un-licences) and [VVD registers](https://www.vvd.gov.lv/lv/registri) | Dataset states CC0 1.0; public online registers include permits, environmental decisions and inspections | Strong permit candidate; verify resource schema, cadence, identifiers and geometry. Medium effort. |
| Animal experimentation/inspections | PVD and official veterinary-control surfaces | No stable national public animal-use facility master or row-level inspection API verified | Keep research and enforcement as dated aggregate/events; high privacy and fragmented route risk. |
| Corporate identifiers | Latvian enterprise register route; current public API contract not verified | Registration number expected stable; format/auth unresolved | Identity-only crosswalk; suppress personal/sole-trader data. Medium effort. |
| Slaughter/statistics | [Official Statistics Portal API v2](https://stat.gov.lv/en/api-un-kodu-vardnicas/api-v2) | API supports XLSX, CSV, JSON, JSON-stat2 and PX; max 10,000 cells/request and 30 requests/10 seconds/IP | [Animal production metadata](https://stat.gov.lv/en/meta/21203) and LDC statistics are aggregate. Low/medium effort; preserve table IDs/revisions. |

#### Gates

First implementation order: PVD enterprise/approved XLSX/ZIP routes, environmental CC0 datasets, then LDC slaughter and statistics. Require URL/API contract, hash/bytes, timestamps, content type, schema fingerprints, pagination/count checks, stable IDs, category preservation and quarantine on drift. No geocoding or inferred identity is authorized.

Blockers: PVD list/version semantics and terms, LDC export/API, farm/aquaculture privacy and coverage, research/inspection routes, corporate API access, and environmental resource schemas. Publication remains blocked pending ethics, rights, privacy, coverage and maintainer approval.

Recommended next country after Latvia: Lithuania, using separate food, farm/aquaculture, environmental, corporate and statistics sources.

## MD

### Moldova source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Moldova has a strong national food-safety authority surface through ANSA, supported by environmental, statistical and Public Services Agency systems.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `md.ansa.approved-food` | ANSA publishes authorized animal-origin food units by categories including meat, fish, dairy, eggs, honey, small producers and slaughter-related units. | Medium: official pages expose list links, but direct files/formats and freshness need pinning. | Stable file URLs, schema, cadence, approval IDs, addresses/coordinates, license and privacy. |
| `md.ansa.farms-aquaculture` | ANSA animal-health materials cover authorized veterinary units and animal establishments; official checklists explicitly cover fish farms, cattle, laying hens, broilers and pigs. | Medium for linked files; low–medium for register routes not yet pinned. | Complete holding/aquaculture exports, IDs, coordinates, cadence, terms and privacy. |
| `md.environment-permits` | Moldovan environmental authority and permitting systems publish environmental information and authorization routes; public machine-readable permit export was not verified. | Medium after API/export confirmation; otherwise document extraction. | Public read/API, facility coverage, permit IDs, geometry, licensing and privacy. |
| `md.asp.organizations` | Public Services Agency provides state legal-entity register extracts and contracted Web/ACCES-Web/statistical access; IDNO is the core identifier. | Medium for authorized service integration; fees/contracts and personal data require strict controls. | API/service contract, fees, fields, cadence, legal-entity/site matching and privacy. |
| `md.stat.statistics` | National Bureau of Statistics publishes official agriculture/livestock/slaughter aggregates and statistical data services. | Medium–high for aggregate tables after table IDs/routes are pinned. | Exact slaughter/animal-use tables, formats, cadence, revisions, license and aggregate-only handling. |
| `md.ansa.inspections-experiments` | ANSA publishes risk-based official-control checklists and animal-health materials; public experimental-animal facility master was not verified. | High for published checklists/aggregates; low for facility/event extraction. | Public experimentation register, stable IDs, inspection outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Treat ANSA, ASP, environmental and statistical records as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farmer-household addresses, permit sites and farm locations are not automatically safe public facility locations; suppress personal/household data and apply privacy review.
- ASP’s contracted information services and beneficial-owner fields are not unrestricted ingestion sources; adapters must fail closed unless authorized and privacy-eligible.

#### Official evidence

- [ANSA animal-origin food safety](https://www.ansa.gov.md/siguranta-alimentelor.html)
- [ANSA animal health and welfare](https://www.ansa.gov.md/sanatatea-si-bunastarea-animalelor.html)
- [ANSA control checklists](https://ansa.gov.md/conducerea/liste-de-verificare.html)
- [Public Services Agency business information](https://asp.gov.md/en/servicii/persoane-juridice/informatii-afaceri)
- [ASP electronic information services](https://www.asp.gov.md/ro/servicii/alte-servicii/servicii-informationale-electronice/611)
- [National Bureau of Statistics](https://statistica.gov.md/en)
- [Environmental authority](https://www.mediu.gov.md/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin ANSA lists and build deterministic approved-food adapters; 4–8 additional days for holding/aquaculture, environmental permits, ASP authorization, experimentation registers and statistical table mapping. Main blockers are undocumented ANSA file routes, incomplete aquaculture exports, uncertain environmental API/export, ASP contracts/fees and personal-data fields, exact statistical table IDs, and licensing/privacy/coordinate semantics.

Recommended next country: Ukraine, subject to checking the existing country inventory before delegation.

## MK

### North Macedonia source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

North Macedonia has a comparatively clear national Food and Veterinary Agency (FVA) register surface, alongside environmental, statistical, open-data and Central Registry systems.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `mk.fva.approved-food` | FVA lists approved animal-origin establishments under Regulation 853/2004, including meat, fish, dairy, egg, honey and other categories, plus export-approved and registered operators. | Medium: register pages link documents hosted through Google Drive; scheduled discovery/download is plausible once stable file IDs are pinned. | Direct file IDs, schema, update cadence, stable approval IDs, addresses/coordinates, license and privacy. |
| `mk.fva.farms-aquaculture` | FVA animal-health page lists slaughterhouses, livestock markets, controlled pig holdings and related animal registers; fisheries/aquaculture coverage needs route confirmation. | Medium for linked files; low–medium for interactive or incomplete registers. | Farm/aquaculture export, IDs, coordinates, cadence, terms and privacy. |
| `mk.environment-permits` | Ministry of Environment and Physical Planning is the relevant national authority for environmental permissions and public notices; machine-readable permit route was not pinned. | Medium after API/export confirmation; otherwise document extraction. | Permit API/export, facility coverage, IDs, geometry, license and privacy. |
| `mk.crm.organizations` | Central Registry provides an online distribution system for legal-entity current/historical status and electronic confirmations; terms restrict commercial reproduction without consent. | Medium for authorized paid service; do not scrape or republish outside permitted use. | API/service contract, fees, commercial permission, fields, cadence and registered-office privacy. |
| `mk.stat.statistics` | State Statistical Office publishes official agriculture/livestock and slaughter aggregates and data services. | Medium–high for aggregate tables after table IDs and formats are pinned. | Exact slaughter/animal-use tables, API/download route, cadence, revisions and license. |
| `mk.fva.inspections-experiments` | FVA explicitly lists a register of institutions breeding/supplying experimental animals and user institutions conducting experiments, alongside official control registers. | Medium if linked register files are stable; high privacy sensitivity. | Current file/API, fields, stable IDs, inspection outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Treat FVA and ministry data as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farm addresses and permit locations are not automatically safe public facility locations; apply privacy and safety review before releasing addresses or coordinates.
- The Central Registry’s commercial-use restriction is a hard acquisition/publication gate; adapters must fail closed if authorization or terms are unclear.

#### Official evidence

- [FVA animal-origin food registers](https://fva.gov.mk/mk/registri-hrana-zivotinsko-poteklo)
- [FVA approved establishments register](https://fva.gov.mk/mk/registar-odobreni-objekti)
- [FVA animal-health and welfare registers](https://fva.gov.mk/mk/zdravstvena-zastita-blagosostojba-zivotni-1)
- [Central Registry online distribution system](https://www.crm.com.mk/en/professional-users/lessors/access-to-data-via-the-online-distribution-system)
- [Central Registry commercial-use terms](https://www.crm.com.mk/en/professional-users/accountants)
- [State Statistical Office](https://www.stat.gov.mk/)
- [Ministry of Environment and Physical Planning](https://www.moepp.gov.mk/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin FVA document IDs and build deterministic register adapters; 4–8 additional days for environmental permits, animal-experimentation fields, statistical table mapping and authorized Central Registry integration. Main blockers are Google Drive-backed register links, undefined refresh cadence, unverified farm/aquaculture exports, environmental API uncertainty, Central Registry commercial-use restrictions/fees, and privacy/coordinate semantics.

Recommended next country: Albania, subject to checking the existing country inventory before delegation.

## MX

### Mexico source reconnaissance

Status: sanitized metadata handoff; no row-level records or downloaded artifacts are retained here. Reconnaissance is not publication approval or evidence of a healthy pipeline. Observed 2026-10-25 under `docs/ETHICS.md`.

#### Sources and findings

##### INEGI DENUE

Official documentation: <https://www.inegi.org.mx/servicios/api_denue.html>.

INEGI documents JSON endpoints under `https://www.inegi.org.mx/app/api/denue/v1/consulta/`, including `Buscar`, `Ficha`, `Nombre`, `BuscarEntidad`, `BuscarAreaAct`, `BuscarAreaActEstr`, and `Cuantificar`. Responses may include identification, SCIAN activity, size stratum, administrative location, coordinates, stable `Id`/`CLEE`, geographic keys, and establishment start date.

DENUE is a broad economic directory, not proof of TIF certification, operating status, animal treatment, or completeness. The current INEGI catalog is <https://www.inegi.org.mx/rnm/index.php/catalog/1103>; it documents data to March 2025 and SCIAN 2023. The linked 2025 data dictionary is <https://www.inegi.org.mx/rnm/index.php/catalog/1103/download/34478>, and the official SCIAN lookup is <https://www.inegi.org.mx/app/scian/>. The official download page is <https://www.inegi.org.mx/app/descarga/?ti=6>; its instructions describe broad national files. INEGI's FAQ at <https://www.inegi.org.mx/app/mapa/denue/PreguntasF/PreguntasF.aspx> says selected-result ZIP generation requires CAPTCHA. The API documentation at <https://www.inegi.org.mx/servicios/api_denue.html> requires a registered token; none is available for this work. No national multi-million-row download or CAPTCHA flow was attempted. Animal-agriculture candidates require explicit reviewed SCIAN mapping rather than free-text matching. Precise addresses, coordinates, phones, emails, and websites require field minimization and privacy review before any publication.

##### SENASICA TIF

Official pages: <https://www.gob.mx/senasica/acciones-y-programas/dictaminacion-y-certificacion> and <https://www.gob.mx/senasica/acciones-y-programas/establecimientos-tipo-inspeccion-federal-tif>.

The official pages define TIF facilities as regulated installations where animals may be slaughtered and animal-origin goods processed, packed, refrigerated, or industrialized. A public ArcGIS FeatureServer route was verified at <https://dj.senasica.gob.mx/mapas/rest/services/Hosted/MP_Infraestructura/FeatureServer/0>. Its metadata exposes only `fid`, `estado`, and `municipio`; the layer is named “Establecimientos TIF a nivel estado” and its `fid` is an OID, not a demonstrated stable facility key. Its state-level point geometry is not suitable as facility-level records.

The official certification page is <https://www.gob.mx/senasica/acciones-y-programas/dictaminacion-y-certificacion>; the current directory record is <https://www.gob.mx/senasica/documentos/directorio-de-establecimientos-tif-del-25-de-marzo-de-2022?state=published>. Search indexing showed a directory publication on 2026-09-07 and certification-page update on 2026-06-30. On 2026-10-25, ordinary HTTPS GET to the official directory page returned anti-bot “Challenge Validation” HTML; no challenge was bypassed. The specifically cited 2025 attachment <https://www.gob.mx/cms/uploads/attachment/file/1025388/DIRECTORIO_TIF_03-11-2025.pdf> returned HTTP 404; cited 2024 attachment URLs using IDs 952269 (<https://www.gob.mx/cms/uploads/attachment/file/952269/DIRECTORIO_TIF_21-10-2024.pdf>) and 889291 (<https://www.gob.mx/cms/uploads/attachment/file/889291/DIRECTORIO_TIF_25-03-2024.pdf>) also returned HTTP 404. The current linked artifact's exact attachment URL, schema, stable identifier, scope, cadence, and terms therefore remain unresolved. A secondary 2024 PDF mirror must not substitute for a current official release.

##### DGSIAP/SIAP

Landing pages: <https://nube.agricultura.gob.mx/datosAbiertos/>, <https://nube.agricultura.gob.mx/datosAbiertos/Agricola.php>, and <https://nube.agricultura.gob.mx/datosAbiertos/Pecuario.php>.

These annual municipal/state production series provide agricultural context, not named farms, slaughterhouses, or facility coordinates. The portal describes reuse subject to attribution and continuity/share-alike-style conditions. A bounded 2025 download attempt failed with connection refusal; no bytes, hash, or artifact are claimed.

#### Readiness block (last checked 2026-10-25 UTC)

| Source | Source verification | Private acquisition | Adapter / validation | Terms, privacy, publication | Blocker | Next action |
|---|---|---|---|---|---|---|
| DENUE | Official API docs, 2025 INEGI catalog and data dictionary verified | API not used: no token. National bulk route is broad; selected-result route requires CAPTCHA; neither was used to acquire rows | Not implemented or tested | Free-use terms, field minimization, coordinate policy, and completeness need review | Token required for API; selective download is CAPTCHA-gated; a narrow code set and bounded-size acquisition route still need confirmation | Obtain authorized token or an ordinary direct activity-filtered extract; confirm SCIAN 2023 codes, terms, size, and field handling |
| SENASICA/TIF | Official TIF page listing and ArcGIS metadata verified; current full directory not verifiable | Official landing returns challenge HTML; cited 2025 and 2024 PDF URLs return 404; no artifact captured | Not implemented; GIS layer is state-level with no facility identifier | Government origin only; terms and field privacy unresolved | Need accessible current official attachment plus schema, key, scope, and terms | Retry from normally authorized access or use a current official attachment URL; no challenge bypass or secondary mirror |
| DGSIAP/SIAP | Official landing pages and current release listing verified | Download attempted and blocked; no artifact retained | Not implemented; source is not a facility registry | Aggregate-only role; attribution/continuity conditions need confirmation | Transport failure and no dictionary/hash | Retry from approved environment and capture artifact provenance privately |

#### Open verification gaps

- Confirm DENUE token quotas, terms, reviewed SCIAN 2023 mapping, and a safely bounded acquisition path.
- Obtain the currently linked SENASICA TIF attachment through ordinary access, then verify its schema and compare with the state-level GIS layer.
- Preserve source identifiers and original values; do not infer closure from disappearance.
- Obtain maintainer decisions for privacy eligibility, project approval, and publication profile. Government origin alone does not establish approval.

## NZ

### New Zealand source reconnaissance

Status: reconnaissance only; no row-level records, names, addresses, coordinates, or private artifacts are retained here. This is not publication approval or a healthy live-pipeline claim. Last checked 2026-09-13.

#### MPI approved premises and country listings

Primary routes:

- Register index: <https://www.mpi.govt.nz/food-business/meat-game-processing-requirements/meat-industry-registers-and-lists>
- Country-listing search example: <https://www.mpi.govt.nz/export/export-requirements/country-listing-requirements-for-animal-products/search-for-country-listings/country-listings-page?List=87>

The portal exposes market/product-specific lists of approved or listed premises. Depending on the list, fields may include an MPI identifier, premises name, address, operation/type, product, species, and expiry or audit date. Relevant categories include slaughterhouse, boning/cutting, processing, cold store, and related animal-product operations.

No stable public API or bulk URL was verified. MPI pages returned HTTP 403 during automated retrieval. Lists have market-specific scope, overlapping records, and regular updates. Treat disappearance as “not observed,” not closure. Rights and attribution must be confirmed for the specific download/page. Rural/RD and mixed residential/business addresses require privacy and safety review. Do not infer ownership, residence, welfare status, current operation, or activity beyond the source statement.

#### Stats NZ Agricultural Production Statistics

Primary metadata: <https://datainfoplus.stats.govt.nz/item/nz.govt.stats/a9908d00-4827-46b2-a38a-310c0c75b029>.

The observed latest metadata described **Agricultural Production Statistics: June 2025 (Final)**, identifier `a9908d00-4827-46b2-a38a-310c0c75b029`, version 2, DDI 3.3, version date `2026-04-08T02:42:33.9384122Z`. This is regional aggregate context, not a named-farm or facility-point source. Coverage includes livestock and farm practices; releases distinguish provisional/final results, census years, sample surveys, confidentiality protections, perturbation, suppression, and imputation.

The metadata states CC BY 4.0 with attribution to Statistics New Zealand and restrictions on misuse of government emblems. A stable statistical table API or bulk endpoint was not verified. A bounded metadata JSON fetch failed with connection refusal; no artifact, bytes, or hash are claimed.

#### Readiness block

| Source | Source verification | Private acquisition | Adapter / validation | Terms, privacy, publication | Blocker | Next action |
|---|---|---|---|---|---|---|
| MPI listings | Official routes identified; download/API not verified | Blocked by HTTP 403; no artifact or rows | No adapter or validation | Confirm list-specific terms; screen rural/mixed-use addresses; preserve source origin separately | Portal access, endpoint, licensing, and schema variation | Authorized maintainer confirms permitted route/terms, then stage one bounded artifact with URL, UTC timestamp, hash, size, and version |
| Stats NZ aggregates | Official metadata route and release metadata observed | Local fetch failed; no artifact or hash | No adapter; aggregate data must not become facility points | CC BY 4.0 attribution; protect confidentiality and preserve suppression/perturbation/imputation limits | No verified table/bulk endpoint or reproducible artifact | Confirm official table/API route, privately capture one aggregate artifact, and validate release/version/schema |

#### Safety boundary

Neither source is ready for public facility publication. MPI lists may contain precise premises information and require current terms/privacy review. Stats NZ is a contextual aggregate source and must not be transformed into named farms or facility coordinates. Government origin does not establish project review, approval, or current operation.

## RO

### Romania source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Romania exposes relevant official surfaces through data.gov.ro, ANSVSA/DSVSA veterinary systems, ANPM environmental systems, ONRC corporate data, and INSSE statistics.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `ro.ansvsa.approved-food` | ANSVSA is the competent veterinary authority; national open-data/search surfaces and EU approval frameworks are relevant to approved animal-origin establishments and slaughterhouses. | Medium–high if a stable list/export is confirmed; otherwise portal/browser automation may be required. | Current national list/API, approval IDs, activity/status semantics, addresses/coordinates, cadence, license and privacy. |
| `ro.farm-aquaculture` | Romanian agriculture/open-data catalogues expose agriculture records; ANPM IBIS includes official “Crescătorii”/authorizations surfaces, while aquaculture permit coverage needs authority confirmation. | Medium for catalogued files; low–medium for authenticated or legacy portals. | National farm/holding register scope, aquaculture permit export, stable IDs, coordinates, terms and privacy. |
| `ro.environment-permits` | ANPM’s SIM/eFORM is an official environmental authorization system with operator, work-point, coordinates and authorization fields; ANPM currently reports the integrated system as technically nonfunctional. | Medium once public read access is restored; currently blocked for dependable automated acquisition. | Public read/export API, completeness, document route, current availability, license and geometry semantics. |
| `ro.onrc.organizations` | data.gov.ro publishes ONRC company snapshots as CSV, including registered-office, status and authorized-activity information; the catalogue exposes CKAN API metadata. | High for scheduled CSV snapshots and hash/version tracking. | Current snapshot cadence, field dictionary, OIB/CUI linkage, registered-office privacy and license scope. |
| `ro.insse.statistics` | INSSE is the official statistical authority; Romanian official statistics provide aggregate livestock/slaughter and related animal-use context. | Medium–high for table/API downloads after table IDs are pinned. | Exact current table IDs/API, cadence, revisions, licensing and aggregate-only handling. |
| `ro.inspections-experiments` | ANSVSA/DSVSA and ANPM systems support official control/authorization workflows; a public facility-level animal-experimentation master was not verified. | High for published aggregate reports; low for facility-level extraction until a public route is confirmed. | Public event/facility register, stable IDs, inspection outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Treat government portals and catalogue records as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, operator addresses, farms, and work points are not automatically safe public facility locations; apply privacy and safety review before any coordinates or addresses are released.
- Adapters must fail closed on changed schemas, missing identifiers, suspicious count changes, and authentication/service failures, retaining the previous validated release.

#### Official evidence

- [Romanian national open-data catalogue](https://data.gov.ro/)
- [ONRC company snapshots and CKAN API surface](https://data.gov.ro/dataset?organiza=&organization=onrc&res_format=csv)
- [ANSVSA veterinary portal](https://portal.ansvsa.ro/)
- [ANPM integrated environmental system](https://raportare.anpm.ro/)
- [ANPM system status notice](https://raportare.anpm.ro/irj/servlet/prt/portal/prteventname/Navigate/prtroot/pcd%213aportal_content%212fevery_user%212fgeneral%212fdefaultAjaxframeworkContent)
- [INSSE official statistics portal](https://insse.ro/cms/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin ONRC snapshots and any approved-establishment/aquaculture exports, then build deterministic acquisition and validation adapters; 4–8 additional days for ANPM document/API recovery and inspection/animal-experimentation coverage. Main blockers are the absence of a clearly documented national ANSVSA bulk/API contract, authenticated or legacy environmental systems, ANPM’s reported outage, unresolved update cadence, and privacy/licensing/coordinate semantics.

Recommended next country: Bulgaria, subject to checking the existing country inventory before delegation.

## RS

### Serbia source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Serbia exposes relevant official surfaces through the Ministry of Agriculture/veterinary authority, the national open-data portal, the Statistical Office, environmental authorities, and the Serbian Business Registers Agency (APR).

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `rs.veterinary.approved-food` | Ministry/veterinary authority and EU/official control frameworks cover approved food establishments and slaughterhouses; a stable national bulk/API route was not pinned. | Medium if an official export is found; otherwise interactive/browser acquisition. | Current national list/API, stable approval IDs, status/categories, addresses/coordinates, cadence, license and privacy. |
| `rs.farm-aquaculture` | Serbia’s open-data portal publishes farm aggregates and agriculture resources; aquaculture permit/site coverage needs authority-specific confirmation. | Medium for catalogued CSV/XLS/JSON; low–medium for interactive registers. | Establishment-level farm scope, aquaculture permits, IDs, coordinates, cadence, terms and privacy. |
| `rs.environment-permits` | Environmental permitting is handled through official environmental systems and agencies; a complete public read/export contract was not verified. | Medium after a stable public route is confirmed; otherwise document extraction. | Permit/API route, national coverage, availability, geometry, licensing and privacy. |
| `rs.apr.organizations` | APR provides public browser/web-service access to centralized electronic business registers; bulk/automated access is restricted and some data services are fee-based. | Low–medium: automation must use authorized web services and respect anti-automated-download terms. | API contract, fees, quotas, allowed automation, fields, cadence and registered-office privacy. |
| `rs.stat.statistics` | Statistical Office open-data resources provide machine-readable JSON/CSV APIs with dataset IDs, including livestock/farm aggregates; slaughter table IDs need pinning. | High for official aggregate APIs after table discovery. | Exact slaughter/animal-use tables, cadence, revisions, license and aggregate-only handling. |
| `rs.inspections-experiments` | Official veterinary control plans/reports and relevant authorities provide inspection/enforcement evidence; public animal-experimentation facility master was not verified. | High for published aggregates; low for facility/event extraction until a public route is confirmed. | Public event/facility route, stable IDs, outcomes, animal-use categories, privacy and retention. |

#### Compliance and ingestion notes

- Treat government and open-data records as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farm addresses and permit locations are not automatically safe public facility locations; apply privacy and safety review before releasing addresses or coordinates.
- Adapters must fail closed on changed schemas, missing identifiers, suspicious count changes, unauthorized automation, and service failures, retaining the previous validated release.

#### Official evidence

- [Serbian open-data portal](https://data.gov.rs/)
- [Machine-readable Statistical Office farm dataset](https://data.gov.rs/sr/datasets/broj-gazdinstava-i-grla-stoke-po-vrstama-i-broj-uslovnih-grla-prema-tipu-proizvodnje/)
- [APR data-search terms and access](https://www.apr.gov.rs/registers/media/data-search.1728.html)
- [APR electronic data services](https://www.apr.gov.rs/services/e-data-on-request/status-and-other-business-data.4270.html)
- [Ministry of Agriculture](https://www.minpolj.gov.rs/)
- [Environmental Protection Agency](https://www.sepa.gov.rs/)
- [Statistical Office of the Republic of Serbia](https://www.stat.gov.rs/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin Statistical Office APIs and any veterinary/agriculture exports, then build deterministic acquisition and validation adapters; 4–8 additional days for environmental documents, APR integration, and inspection/animal-experimentation coverage. Main blockers are the undocumented national veterinary establishment route, incomplete farm/aquaculture export verification, environmental read/API uncertainty, APR restrictions/fees on automated access, and unresolved licensing/privacy/coordinate semantics.

Recommended next country: Bosnia and Herzegovina, subject to checking the existing country inventory before delegation.

## SE

### Sweden source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion were retained. Verified against public official pages on 2026-09-16; the slaughterhouse route and reuse-language check was updated 2026-10-20.

#### Decision

Sweden is a viable but medium/high-effort country lane. The strongest first-party candidates are the Swedish Board of Agriculture (Jordbruksverket) slaughterhouse installation table and its linked feed/animal-by-product XLSX lists. Jordbruksverket's quarterly slaughter statistics and the Swedish Environmental Protection Agency's PRTR are useful separate evidence products. A national public master of all food establishments, intensive farms, or research facilities was not verified.

The implementation must remain fully automated from acquisition through validation, provenance, normalization, review gating, and ingestion. Browser-only portals and human-export steps are not production ingestion routes; they are reconnaissance or assisted-capture fallbacks until a stable download/API contract is verified.

#### Primary source inventory

| Source | Authority and route | Cadence / format | Identifiers and location fields | Reuse, privacy, automation decision |
|---|---|---|---|---|
| Slaughterhouse installation numbers | [Jordbruksverket installation-number table](https://jordbruksverket.se/3608.html) | Live HTML table; cadence not stated; no linked machine-readable download verified | Official installation number / former production-site or “SE-number”; slaughtered species and ombuds-reporting flag; no address or coordinates observed in the table | The agency's general open-data policy does not identify this table as an open dataset; source-specific reuse permission is unresolved. Names can identify operators. Do not automate acquisition until a stable route and reuse terms are confirmed. |
| Feed and animal by-product facilities | [Jordbruksverket facility lists](https://jordbruksverket.se/djur/foder-och-produkter-fran-djur/listor-over-anlaggningar-for-foder-och-animaliska-biprodukter-och-darav-framstallda-produkter) | Page says lists are updated continuously; linked XLSX sections I–IX and XI–XIII plus PDF material | Official facility numbers; feed business, storage/transport, processing, incineration, biogas, composting and other categories; address/coordinate columns require header capture | Terms not verified on landing page. XLSX acquisition is the best machine-readable candidate, but category sections must remain separate and names/addresses undergo privacy review. |
| EU exchange / approved-facility context | [Jordbruksverket TRACES guidance](https://jordbruksverket.se/e-tjanster-databaser-och-appar/e-tjanster-och-databaser-djur/anmal-resor-och-handel-med-djur-och-djurprodukter-med-mera-i-traces/traces-for-sandningar-av-djur-foder-och-djurprodukter) | Portal and authority-maintained registrations | Swedish authority validates entries; national facility/register identifiers depend on the linked register | Not a verified public bulk route. High effort and access/session uncertainty; use for provenance/context and reconciliation, never as an extra facility count. |
| Slaughter statistics | [Jordbruksverket slaughter statistics](https://jordbruksverket.se/djur/djurtransportorer-och-slakterier/statistik-om-slaktade-djur-och-klassning) | Weekly reports; published/updated quarterly; XLSX current-quarter and annual/classification files | Aggregate species/quantity/classification; only largest named slaughterhouses with consent, remainder as “Other”; no coordinates | Do not infer national facility coverage from named rows. Medium effort scheduled XLSX ingestion with period/version checks; keep aggregate facts separate from facility entities. |
| Experimental-animal use | [Jordbruksverket permits and approvals](https://jordbruksverket.se/djur/ovriga-djur/forsoksdjur-och-djurforsok/tillstand-och-godkannanden) and [use/statistics guidance](https://jordbruksverket.se/djur/ovriga-djur/forsoksdjur-och-djurforsok/verksamhet-med-forsoksdjur) | Annual Swedish statistics; ALURES summaries from 2021; no stable facility export verified | Facility approvals are described, but a public national facility register was not located; ALURES summaries are anonymized and not a facility master | Sensitive research and animal-use information. Keep separate, anonymized, and aggregate; medium/high effort portal/statistics adapter only after stable route and purpose review. |
| Environmental releases and permits | [Swedish PRTR](https://www.naturvardsverket.se/en/services-and-permits/data-databases-and-applications/the-swedish-pollutant-release-and-transfer-register/) and [environmental document catalogue](https://miljodokument.naturvardsverket.se/) | PRTR annual emissions/transfers; public search; document catalogue is browser-filtered | PRTR covers about 1,300 environmentally hazardous facilities; exact export/API and facility key were not verified. Permit documents may contain local addresses/geometry | Source terms and bulk contract require confirmation. PRTR is medium/high effort; document catalogue is high effort and may have local-coverage gaps. Treat permit/PRTR evidence as separate from food approval. |
| Corporate identity linkage | [Bolagsverket company-information API](https://bolagsverket.se/apierochoppnadata/hamtaforetagsinformation/apiforatthamtaforetagsinformation.3988.html) | API/download products; auth, quotas and exact public access not verified | Organisation number; company name/status/business/address fields; do not ingest board/beneficial-owner data | Identity crosswalk only, never facility proof. Medium effort after access approval; sole-trader and mixed residential address privacy risk. |
| Food controls and approved export subset | [Livsmedelsverket control-system guidance](https://kontrollwiki.livsmedelsverket.se/artikel/593/sveriges-kontrollsystem) and [approved beef-to-Hong-Kong PDF](https://www.livsmedelsverket.se/globalassets/foretag-regler-kontroll/export-import-handel/export/hong-kong/annex-ia_list-of-approved-swedish-establishments-to-export-beef-to-hk_20240614_ol.pdf) | Annual control reporting; cited PDF dated 2024-06-14 | Control reporting is national/aggregate guidance, not a row-level register; export PDF contains approval number/name/address/activity for a destination-specific subset | Useful for schema and authority context only. Do not represent the export subset as Sweden-wide coverage; PDF extraction is brittle and stale for current use. |

#### Verification findings

- **2026-10-20 slaughterhouse route and terms check:** the official page is a live HTML table, last reviewed 2026-09-10; it states the table lists approved slaughterhouses, installation numbers, slaughtered species, and proxy-reporting availability. No downloadable data file or machine-readable endpoint is linked from that page. Jordbruksverket's [open-data catalogue](https://jordbruksverket.se/e-tjanster-databaser-och-appar/ovriga-e-tjanster-och-databaser/oppna-data) says designated open datasets are reusable under CC0 or CC BY, but the slaughterhouse table is not identified there as one of those datasets. Its [copyright guidance](https://jordbruksverket.se/om-webbplatsen/upphovsratt) distinguishes open data from website text/material. Therefore, public visibility alone does not establish reuse permission for this table; acquisition remains blocked pending agency clarification and a stable machine-readable route.

- Jordbruksverket explicitly distinguishes official installation numbers and publishes the slaughterhouse table with species/reporting fields. The table does not supply a national address/coordinate layer.
- The feed/animal-by-product landing page states continuous updates and links multiple XLSX category lists. Primary producers of feed for food-producing animals are registered through county administrative boards, so the page is not evidence of one complete national feed-farm register.
- Livsmedelsverket describes registration and approval responsibilities, but food registration is held in local authority control registers; no national row-level public endpoint was verified.
- Research-facility authorization exists, while published experimental-animal summaries are intentionally anonymized. They cannot support facility-level claims.
- PRTR and environmental documents answer a different question from food approval. They require separate provenance, coverage, and privacy decisions.

#### Automation and release gates

Recommended order: (1) scheduled, bounded retrieval of the Jordbruksverket slaughterhouse HTML and feed/ABP XLSX links; (2) header fingerprint, section, count, and official-number validation; (3) private review of names/addresses and source terms; (4) only then candidate normalization and guarded ingestion. Slaughter statistics and PRTR should remain separate aggregate/evidence pipelines. TRACES, ALURES, Bolagsverket, and the document catalogue are not production bulk routes until access and stable contracts are verified.

Open blockers are the absence of a verified national animal-origin establishment master, unresolved reuse terms for the main Jordbruksverket files, unverified XLSX headers/direct download stability, unknown address/coordinate availability, and lack of a public research-facility register. Publication remains blocked pending ethics, privacy, source-rights, coverage, and release approval.

Recommended next country after Sweden: Ireland, because its official food-safety authority routes approved-establishment evidence across bounded competent-authority lists; it should be treated as a multi-authority lane rather than assumed to have one national feed/farm master.

## SI

### Slovenia source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion retained. Official routes checked 2026-09-16.

#### Decision

Slovenia is a strong medium-effort candidate. UVHVVR publishes approved food/feed registers and animal-sector systems; OPSI exposes agricultural datasets; environmental and statistical portals provide separate permit and slaughter evidence. Farm, aquaculture, experimentation, inspection and corporate data require distinct privacy and access review.

#### Source inventory

| Source | Route/findings | Format/cadence/IDs | Privacy/automation |
|---|---|---|---|
| Approved food/slaughter establishments | [GOV.SI approved food establishment service](https://www.gov.si/zbirke/storitve/odobritev-zivilskega-obrata/) | Official approved-establishment PDF/list routes; current direct file/API and update cadence require capture | Approval numbers, activity and address expected; no coordinates assumed. Medium effort; verify terms/privacy. |
| Feed | [GOV.SI feed business registers](https://www.gov.si/teme/poslovanje-s-krmo/) | Approved/registered lists, current PDF updates | Separate feed categories; PDF extraction brittle; verify reuse and addresses. Medium/high effort. |
| Farms/aquaculture | [OPSI agricultural datasets](https://podatki.gov.si/) and UVHVVR animal registers | Public datasets include animal/holding registers; exact current farm/aquaculture export must be verified | Holding/property/person data sensitive; no facility rows without authorization. Medium/high effort. |
| Inspections/experiments/environment | UVHVVR systems and environmental permit routes | Public control/permit contracts unresolved | Model events/documents separately; high privacy/coverage risk. |
| Statistics/corporate | [Slovenia livestock slaughter PxWeb](https://pxweb.stat.si/SiStatData/pxweb/en/Data/-/H202S.px) and national business register | PxWeb annual slaughter table; corporate identifier route requires verification | Aggregate stats and identity-only crosswalk. Low/medium statistics effort. |

#### Gates

First implementation order: approved food/feed lists, then PxWeb statistics and reviewed agricultural datasets. Require contract capture, hashes/bytes, timestamps, schema fingerprints, stable IDs, category preservation, CRS/precision checks and drift quarantine. No geocoding or inferred identity authorized.

Blockers: exact files/API/terms, farm/aquaculture scope, inspections/experiments, environmental permits, corporate access, and privacy/release approval. Publication remains blocked pending ethics, rights, privacy, coverage and maintainer approval.

Recommended next country after Slovenia: Croatia.

## SK

### Slovakia source reconnaissance

Status: row-free reconnaissance only. No facility rows, raw exports, coordinates, or production ingestion retained. Official routes checked 2026-09-16.

#### Decision

Slovakia is a strong medium-effort candidate. The State Veterinary and Food Administration (ŠVPS/SVFA) publishes current approved food, ABP, veterinary, aquaculture and farm-related lists with dated updates; datasets and regional registers provide additional machine-readable routes. Corporate, environmental and statistical sources require separate verification.

#### Source inventory

| Source | Route/findings | Format/cadence/IDs | Privacy/automation |
|---|---|---|---|
| Approved food/slaughter/ABP | [SVPS approved lists](https://zoznamy.svps.sk/?LANG=EN) and [SVPS datasets](https://svps.sk/datasety/) | Filtered lists expose dated updates; EU food, veterinary, ABP and feed categories; XSL/XLSX/list formats | Approval number, category/activity, town/region and address likely. Strong candidate, medium effort; verify direct downloads, terms and privacy. |
| Farms/aquaculture | SVPS datasets include aquaculture/farm categories and animal registers | Current export/API and coordinate fields unresolved | Treat holdings/owners as sensitive; no inferred rows. Medium/high effort. |
| Inspections/enforcement/experiments | SVPS control and animal-welfare systems | Public route not fully verified | Keep dated events/annual aggregates separate; high privacy. |
| Environment/corporate/statistics | National environmental permit, business-register and statistical portals require route verification | IDs/formats/cadence unresolved | Separate evidence products; identity-only crosswalk and aggregate statistics. |

#### Gates

First implementation order: SVPS approved-list exports, then farm/aquaculture datasets and official statistics. Require contract capture, hashes/bytes, timestamps, content type, schema fingerprints, pagination/count checks, stable IDs, category preservation and drift quarantine. No geocoding or inferred identity authorized.

Blockers: direct file/API contracts, licensing, farm/aquaculture coverage, inspections/experimentation, environmental permits, corporate access and privacy/release review. Publication remains blocked pending ethics, rights, privacy, coverage and maintainer approval.

Recommended next country after Slovakia: Slovenia.

## TR

### Turkey source reconnaissance

Status: metadata-only reconnaissance; no facility rows, raw exports, coordinates, traceability data, operational details, or personal data retained.

#### Scope and safety

Turkey is not present in the registry. Official sources identify approved food/slaughterhouse lists, livestock systems, environmental services, company registration, and recurring animal-production statistics. Fully automated acquisition through validation, quarantine, transformation, and ingestion is required eventually, but acquisition is gated until contracts, terms, privacy, access controls, and safety are verified. Do not bypass authentication, payment, CAPTCHA, robots, or technical restrictions. Missing/stale records are not closure; do not geocode during reconnaissance.

#### Candidate inventory

| ID | Authority / scope | Verified route | Format/cadence | Disposition |
|---|---|---|---|---|
| `tr.tarim.approved-food` | Ministry of Agriculture and Forestry; approved/registered food businesses and slaughterhouses | [Slaughterhouses](https://www.tarimorman.gov.tr/Konular/Hayvancilik/hayvan-refah%C4%B1-kimliklendirme-ve-i%C5%9Fletme-onay/kesimhaneler), [food control](https://www.tarimorman.gov.tr/GKGM/Menu/90/Gida-Ve-Yem-Kontrol) | Official pages advertise lists/searches; exact export, schema, IDs, cadence, licensing, and privacy not pinned | Partial; blocked |
| `tr.tarim.livestock-systems` | Ministry animal registration, HIBS, TURKVET/KKKS and farm/livestock systems | [Livestock services](https://www.tarimorman.gov.tr/HAYGEM/Menu/2/Hayvancilik), [animal systems](https://www.tarimorman.gov.tr/GKGM/Sayfalar/Detay.aspx?TermId=23f6df2f-b835-4924-8e6c-97fc71cb8bee) | Government systems are described; public API/export and sensitivity boundary not verified | Partial; blocked |
| `tr.cevre.environment-permits` | Ministry of Environment, Urbanization and Climate Change; environmental permits/EIA | [Ministry portal](https://csb.gov.tr/) | Service/register discovery only; exact permit/EIA API, geometry, cadence, license, and privacy not pinned | Partial; blocked |
| `tr.mersis.organizations` | Ministry of Trade MERSIS central company registry | [MERSIS login](https://mersis.ticaret.gov.tr/Portal/KullaniciIslemleri/GirisIslemleri) | Account-based service; no automated bulk route verified; do not bypass access controls | Partial; blocked |
| `tr.tuik.animal-statistics` | TurkStat aggregate animal production, slaughter, livestock, and meat statistics | [Animal production 2025](https://veriportali.tuik.gov.tr/en/press/58015), [red meat 2025](https://veriportali.tuik.gov.tr/en/press/58168) | Recurring official releases with metadata; exact API/table IDs, revision policy, licensing, and suppression rules not pinned | Partial; not run; aggregate-only |
| `tr.tarim.inspections-enforcement` | Ministry official controls, food/feed enforcement, and any public animal-use evidence | [Official controls](https://www.tarimorman.gov.tr/Konular/Gida-Ve-Yem-Hizmetleri/Gida-Hizmetleri/Resmi-Kontroller) | Dated notices/services; no stable event or experimentation master verified | Partial; blocked |

#### Automation and release gates

Pin exact authorized endpoints/downloads, formats/schema fingerprints, pagination, stable IDs/lifecycle semantics, freshness/cadence, attribution/license, rate limits, privacy/retention, and location-safety rules before any run. Hash and quarantine snapshots, validate them, retain provenance privately, and ingest only a reviewed safe projection. Sensitive farm/facility locations, proprietor identity, traceability records, or vulnerable operational details stop the run and are escalated.

#### Recommendation

Turkey is not ingestion-ready. TurkStat aggregate releases are the lowest-risk candidate. Ministry lists and livestock systems remain blocked pending machine contracts and safety review; MERSIS must not be scraped around login or payment controls. Recommend the next unreconned nearby country after inventory check: Cyprus.

## UA

### Ukraine source reconnaissance

Status: metadata-only reconnaissance; no facility rows, raw exports, coordinates, or operationally sensitive records were retained.

#### Safety and scope

Ukraine requires heightened review because public registries can expose operational locations during an active war, records can be stale or incomplete because of displacement and temporarily occupied territories, and a missing record does not prove closure. The pipeline must remain fully automated from source discovery/scraping through validation, quarantine, transformation, and ingestion, but automation must stop before acquisition when a source's publication, security, privacy, or terms are unresolved. Do not geocode, publish addresses, retain facility rows, or infer current operational status from an unavailable or stale source. Escalate immediately if a source exposes sensitive facility-level data or if access controls, wartime restrictions, or lawful-use terms are unclear.

#### Candidate inventory

| ID | Authority / scope | Verified route | Format/API and cadence | Conservative disposition |
|---|---|---|---|---|
| `ua.dpss.approved-food` | State Production and Consumer Service (Держпродспоживслужба); registered food-market operators and facilities, including animal-origin food | [Registry and registration guidance](https://dpss.gov.ua/diyalnist/bezpechnist-harchovih-produktiv-ta-veterinarna-medicina/reyestri) and [registration route](https://dpss.gov.ua/diyalnist/bezpechnist-harchovih-produktiv-ta-veterinarna-medicina/dozvoly-ta-reiestratsiia-dlia-biznesu-u-sferakh-veterynarnoi-medytsyny-bezpechnosti-kharchovykh-produktiv-ta-kormiv/derzhavna-reiestratsiia-potuzhnostei) | Interactive search is discoverable; bulk route, schema, stable identifier, update cadence, terms, and privacy controls not pinned | Partial; blocked pending authorized, safety-reviewed export/API contract |
| `ua.farm-aquaculture` | DPSS livestock facilities/operators, including the stated aquaculture registration scope | [Livestock facilities and operators](https://dpss.gov.ua/diyalnist/bezpechnist-harchovih-produktiv-ta-veterinarna-medicina/dozvoly-ta-reiestratsiia-dlia-biznesu-u-sferakh-veterynarnoi-medytsyny-bezpechnosti-kharchovykh-produktiv-ta-kormiv/tvarynnytski-potuzhnosti/derzhavna-reiestratsiia-tvarynnytskykh-potuzhnostei-ta-operatoriv-rynku) | Electronic registration is described; no safe public bulk export/API, cadence, stable ID, coordinate policy, or reuse terms verified | Partial; blocked |
| `ua.environment-permits` | Ministry of Environmental Protection / EcoSystem environmental registers and permits | [Ministry environmental monitoring/open-register background](https://mepr.gov.ua/) | Public web platform and registers are discoverable; exact permit API/export, geometry, cadence, license, and security policy not pinned | Partial; blocked |
| `ua.edr.organizations` | Unified State Register of legal entities and organizations | [National open-data portal](https://data.gov.ua/) | Official catalog is the discovery point; current authorized API/download route, field-level personal-address policy, cadence, and rate limits not verified | Partial; blocked |
| `ua.ukrstat.statistics` | State Statistics Service aggregate livestock, animal-production, and slaughter indicators | [Official livestock series example](https://www.vn.ukrstat.gov.ua/index.php/component/content/article/741/7954--1995-2024.html) and [Ukrstat publications](https://ukrstat.gov.ua/) | Published tables/PDF/HTML; exact current table IDs, machine API, revision/cadence contract, and regional suppression rules not pinned | Partial; not run; aggregate-only candidate |
| `ua.inspections-experiments` | DPSS controls/enforcement and any public animal-experimentation evidence | [DPSS registers and services](https://dpss.gov.ua/diyalnist/bezpechnist-harchovih-produktiv-ta-veterinarna-medicina/reyestri) | No safe, stable public facility/event master verified; reports and control evidence are resource-specific | Partial; blocked; retain only aggregate evidence until authorized |

#### Automation acceptance gates

Before any live run, the orchestrator must pin a stable source URL/API, response format and schema fingerprint, pagination/query behavior, stable identifiers and lifecycle semantics, observed cadence/freshness, attribution/license, privacy and retention rules, and a documented prohibition on sensitive geolocation. A compliant job would acquire only an authorized public snapshot, hash and quarantine it, validate schema and freshness, normalize without exposing rows, and ingest only after the safety and publication gates pass. Failed access, disappearance, or stale data must be recorded as an observation—not converted into a closure or status change.

#### Recommendation

Ukraine is not ingestion-ready. Keep all six candidates publication-blocked and do not create a facility dataset from the interactive DPSS search. A future pass should begin with aggregate Ukrstat tables, then request an authorized, safety-reviewed DPSS metadata/export contract. Any facility-level acquisition should require explicit human approval and a wartime security review.

## XK

### Kosovo source reconnaissance

Status: row-free reconnaissance only; no facility rows, raw exports, or production ingestion artifacts are committed.

#### Scope and automation requirement

Kosovo’s Food and Veterinary Agency (AUVK) provides the clearest national source surface in this round, with approved animal-origin businesses, slaughterhouses, fishponds, feed establishments, animal registration and experimental-animal resources.

#### Strongest candidates

| Source | Verified surface | Automation assessment | Main unresolved items |
| --- | --- | --- | --- |
| `xk.auvk.approved-food` | AUVK publishes category-specific approved-business registers for meat processing/slaughter, cold stores, fish processing, dairy, eggs, honey and other animal-origin foods. | Medium: WordPress download pages are discoverable and can be scheduled, but direct files and freshness need pinning. | Stable file URLs, schema, update cadence, approval IDs, addresses/coordinates, license and privacy. |
| `xk.auvk.farms-aquaculture` | AUVK lists fishpond register resources and explains nationwide animal/holding registration and traceability; livestock sources are distributed through veterinary practices. | Medium for linked files; low–medium for incomplete or field/portal-driven holding data. | Current holding export, aquaculture file, IDs, coordinates, cadence, terms and privacy. |
| `xk.environment-permits` | Kosovo environmental authority/ministry publishes permitting and environmental documents; a stable machine-readable national permit API was not verified. | Medium after route confirmation; otherwise document extraction. | Public API/export, complete facility coverage, permit IDs, geometry, license and privacy. |
| `xk.arbk.organizations` | Kosovo Business Registration Agency (ARBK) maintains the Business Organizations Registry and has online/admin surfaces; current public bulk/API access was not verified. | Low–medium pending an authorized service contract; avoid scripted access to login-only surfaces. | Public API/query route, rate limits, cadence, identifiers, terms and registered-office privacy. |
| `xk.ask.statistics` | Kosovo Agency of Statistics publishes official agriculture/livestock/slaughter aggregates and data services. | Medium–high for aggregate tables after table IDs/routes are pinned. | Exact slaughter/animal-use tables, formats, cadence, revisions, license and aggregate-only handling. |
| `xk.auvk.inspections-experiments` | AUVK publishes official-control summaries and lists experimental-animal institutions among animal-health/welfare registers. | Medium for documents; high privacy sensitivity. | Current experimentation register, stable fields/IDs, inspection outcomes, privacy and retention. |

#### Compliance and ingestion notes

- Treat AUVK, ARBK, environmental and statistical records as government-sourced evidence, not proof of current operation or project approval.
- Preserve source URL, retrieval timestamp, content hash, byte size, supplied publication/effective date, adapter/configuration version, and source values.
- Keep raw, parsed, normalized, enriched, reviewed, and released layers separate. Use synthetic fixtures only; do not commit rows or raw artifacts.
- Represent unavailable cadence, IDs, coordinates, licensing, and privacy decisions explicitly. A source outage or disappearance means “not observed,” not closure.
- Registered offices, farm addresses, permit locations and fishpond sites are not automatically safe public facility locations; apply privacy and safety review before releasing addresses or coordinates.
- Adapters must fail closed on changed schemas, stale files, missing identifiers, personal-address exposure, suspicious count changes, authentication, and service failures.

#### Official evidence

- [AUVK approved animal-origin businesses](https://auvk.rks-gov.net/en/approved-businesses-for-food-of-animal-origin/)
- [AUVK animal health registers](https://auvk.rks-gov.net/shendeti-i-kafsheve/)
- [AUVK veterinary inspection responsibilities](https://auvk.rks-gov.net/kontrolli-i-brendshem/veterinar/)
- [AUVK business information/downloads](https://auvk.rks-gov.net/en/business-information/)
- [Kosovo Business Registration Agency](https://arbk.rks-gov.net/)
- [Kosovo Agency of Statistics](https://ask.rks-gov.net/)
- [Kosovo environmental authority](https://mmphi.rks-gov.net/)

#### Effort and blockers

Initial reconnaissance: approximately 2–4 engineering days to pin AUVK download files and build deterministic approved-food/fishpond adapters; 4–8 additional days for holding data, environmental permits, ARBK access, experimentation registers and statistical table mapping. Main blockers are stale or undocumented AUVK file routes, incomplete holding exports, uncertain environmental/API coverage, ARBK access restrictions, exact ASK table IDs, and licensing/privacy/coordinate semantics.

Recommended next country: Moldova, subject to checking the existing country inventory before delegation.
