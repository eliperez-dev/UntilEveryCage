# Brazil source reconnaissance

[source-status.json](source-status.json) owns readiness and release membership.
This page owns source research and methods; it does not approve publication.

## Current research observations — 2026-12-06 UTC

The selected SIF registered cohort is already published. This investigation
analyzed a separate upstream snapshot and bounded public API samples, then built
a local-only municipality-reference pilot, followed by the full-cohort reference
candidate on a verified disposable v0 copy.
It made no fresh-source import, external geocoder request or release change.
The existing registered adapter retains private address components,
supplies no coordinates, and has no active private address-geocoding profile.

Row-free metadata, hashes, headers and diagnostics are in the existing
[Brazil crosswalk](countries/br/v1-field-crosswalk.json), under `latest_research`.
Raw evidence remains ignored in
`data/raw/brazil/research-20261206T083253Z/`. Earlier crosswalk fields and route
observations below retain their historical dates.

### SIF address and municipal reference evidence

MAPA's CKAN API and three CSV downloads returned HTTP 200. Their Last-Modified
date is 2026-12-02. The catalogue declares `cc-by` / Creative Commons Attribution
without specifying a version in the observed licence metadata.

The registered file contains 38,157 activity/occurrence rows under 3,140 SIF
numbers. The existing 19-column schema is unchanged; no malformed rows were
observed. Every group has one consistent normalized street/CEP/municipality/UF
context with nonempty street, municipality and UF; 3,135 have a non-placeholder
eight-digit CEP shape. There are 3,120 distinct address contexts across groups.
These are source identities, not independently verified operating premises.

Rural-road, kilometre, farm or no-number tokens occur in 1,630 groups. A separate
urban-street-plus-numeric-token heuristic matches 1,215. These flags are neither
complementary classes nor geocoder/privacy acceptance decisions.

The [IBGE municipality API](https://servicodados.ibge.gov.br/api/v1/localidades/municipios)
returned 5,571 records. Exact case/accent/punctuation-normalized municipality+UF
matching resolves 3,127 SIF groups; 13 remain unresolved.

The [IBGE 2022 locality reference](https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/)
has 5,596 `Cidade` rows representing 5,570 municipality codes; duplicate city
rows within a code have identical point pairs. Using only these city records,
3,130 SIF groups match unambiguous references and ten remain unmatched. Other
locality categories are excluded. The source CRS is SIRGAS 2000 (EPSG:4674);
the initial grouping analysis used native coordinates. The local pilot below
transforms the reference points to WGS84 without assigning facility coordinates.

This supports investigating labelled coarse municipal-city display. These
points are not facility positions or new live pins. Exact native-SIF comparison
with the retained October 31 public projection found 3,120 shared keys,
23 published-only and 20 fresh-only. Shared keys have no changed normalized
municipality/UF. The internal grouped `source_identifier` is not the native
SIF number: compare `normalized.establishment_id` with `NR_SIF`. This resolves
membership differences, not every changed observation/version or operating
status. Disappearance does not establish closure.

### Export and supplemental-report relationships

The export CSV has 37,567 observations, 2,905 SIF keys and 55 destination
countries. Exactly 2,897 keys match the same-date registered file; eight do not.
There are 241 rows with suspension dates and 1,719 with validity dates, with no
exact duplicate rows observed. Preserve dated country/product authorization
observations; date presence alone does not establish current authorization,
expiry, suspension or operation.

The establishment report has 3,191 rows under 3,146 SIF keys: 3,138 shared with
the registered file, eight absent from it, and two registered keys absent from
the report. It is classification evidence, not a master-list replacement.
Child observations and unmatched keys must not multiply facility counts.

### SISBI pagination, registration states and GIS

The captured public client is dated 2026-12-03. Its establishment service uses
`listar(filters,page,count=100)`, sending `page` and `count`; the visible page
selector passes displayed page minus one. Earlier limit/offset/JSON-filter
probes did not use this contract.

Bounded public GETs used pages 0, 1, 2 and 1094 with `count=10`, the separate
`/sisbi_api/estabelecimentos-sisbi/count`, and a first-page replay. The first
three pages have ten rows and pairwise-disjoint IDs; the last has one row,
matching stable before/after count 10,941. Replay returns the same ordered IDs.
The parameter blocker is resolved; all-page coverage, stable ordering during
a complete capture and recurring reliability remain unverified.

The client labels registration A/P/R as active/pending/draft. The 30-row sample
has 19 A, nine P and two R records. The public `csSituacaoEstabelecimento=A`
count is 4,808; a ten-row filtered sample contains only A. Registration status
is separate from inspection-service state, SISBI equivalence, product scope,
suspension and current operation. Neither count is a publishable plant total.

All 30 sampled records have top-level `idEndereco` and municipality/UF. Three
native `/gis_api/gis/genderecos/{idEndereco}` convenience-sample lookups returned
one finite coordinate pair within a broad Brazil extent and two empty HTTP-200
bodies. This does not establish coordinate coverage, precision or an operating
site; no points were transferred to SIF. Preserve source-native identity and
address lineage.

### Municipality-pin grouping analysis

On the fresh December 2 snapshot, the 3,130 exactly matched SIF groups would
form 1,481 municipality pins keyed by IBGE municipality code. There are 844
one-record pins and 637 multi-record pins. The mean is 2.11 records per pin,
the median one, the 95th percentile six and the maximum 56. Ten SIF groups in
seven unmatched municipality labels remain outside these proposed pins.

The largest groups are Santa Maria de Jetiba/ES (56), Sao Paulo/SP (42),
Bastos/SP (40), Itajai/SC (25) and Santo Antonio do Monte/MG (24). These are
source-qualified SIF registration counts across source activities, not a
slaughterhouse-only count or globally deduplicated premises.

The existing frontend's numbered shared-point pin/member list can inform a
distinct municipality-reference pin. Its stable group is the municipality,
while ordinary zoom clusters may combine neighboring pins. A municipality-wide
highlight needs actual municipality boundaries; the current reference path
creates a fixed 250m-radius area. A one-record municipality still needs the
proposed municipality presentation: the current shared-point list requires at
least two members. Category/source filters must update represented counts.

Detailed distribution, top groups and the ignored full municipality-count
artifact's path/hash are in the crosswalk's
`latest_research.municipality_pin_analysis`. That initial distribution describes
the fresh upstream snapshot, not the published cohort.

### Initial municipality-reference pilot (superseded)

The retained published cohort resolves 3,133 records to 1,482 municipalities:
845 single-record and 637 multi-record pins, with ten unresolved records.
The mean is 2.11 and maximum 56. Its São Paulo group has 44 records, compared
with 42 in the fresh snapshot. The pilot uses existing release membership;
it does not silently substitute the upstream refresh.

Five representative municipalities contain 142 registrations: Santa Maria de
Jetibá/ES (56), São Paulo/SP (44), Bastos/SP (40), Corumbá/MS (1), and Alfredo
Chaves/ES (1). Boundaries were captured from the
[IBGE municipal mesh API](https://servicodados.ibge.gov.br/api/docs/malhas?versao=3),
using period 2022 and intermediate quality. Each response contains one matching
municipal code and Polygon/MultiPolygon geometry. The crosswalk retains URLs,
retrieval times, byte counts and SHA-256 hashes. GeoJSON uses WGS84; city points
are transformed from EPSG:4674 to EPSG:4326 with `pyproj`, longitude first and
no ballpark operation, then checked inside the corresponding boundary.
These are administrative municipalities, including rural territory, rather
than urban footprints or facility uncertainty radii.

`pipeline/sources/brazil/municipality_pilot.py` builds an ignored local asset
from retained evidence. It verifies identical native-SIF membership and
municipality/UF between the published projection and the disposable v0 copy,
then uses that copy's record IDs. `public_projection.py` captures the actual
live-gated public view and current taxonomy in a read-only repeatable-read
transaction, with release/digest/restriction identity and a byte-bound proof.
The builder rejects stale identity, changed bytes and a non-public projection.
The migrated copy passed
`python scripts/dev.py baseline`: 63,601 public records, 48,756 mapped,
14,845 unmapped and 13 sources, with the approved manifest digest. The frozen
reference was read only; migrations and planner-statistics maintenance used
the disposable copy.

That five-municipality implementation used a development-only asset route.
The retained private asset and aggregate evidence describe that initial check;
the normal API-backed implementation below replaces its serving path.

### Full-cohort municipality reference candidate

The candidate represents all 3,133 matched registrations in 1,482 municipalities,
including 845 single-record groups and 637 multi-record groups. The ten
unresolved registrations remain searchable and unmapped. These are SIF
registrations across source activities, not independently deduplicated premises
or a slaughterhouse-only count. No fresh SIF registrations were imported.

One bounded national IBGE request captured 5,570 municipal features for period
2022. Five city references were outside or absent from its simplified polygons.
Four validated against separately captured maximum-detail 2022 boundaries.
Code `5101837` required the separately published
[2025 Mato Grosso municipal mesh](https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_municipais/municipio_2025/UFs/MT/).
The builder selects that polygon by exact `CD_MUN`, verifies its EPSG:4674 CRS,
transforms to WGS84 with longitude first and no ballpark operation, and verifies
containment of the unchanged IBGE city reference. It does not simplify that
shapefile geometry. The mixed boundary vintages and all capture hashes are
explicit in `latest_research.full_municipality_reference_candidate` in the
crosswalk. No reference point was guessed, moved or assigned to a facility.

`pipeline/sources/brazil/municipality_references.py` builds an immutable private
artifact and a row-free review descriptor. Every member is bound to its facility,
source record and already public locality. The normal
`/api/v2/map/municipality-references` route rechecks the live public projection
in a repeatable-read transaction, current taxonomy and text filters. It drops
unavailable or locality-suppressed members and records that already have an
eligible mapped location. Public members contain IDs and category keys only;
the shared list resolves visible names through the existing public detail API.

The normal frontend places coarse member records in the same native `locations`
source as ordinary mapped records. Geographic clusters, expansion and the
existing teal shared-point count pin are shared; singletons keep their normal
category pin. Selection retains actual municipality highlights in approximation
red with a 3px border, below pins. Display anchors use the largest polygon's
centroid with an inside-polygon fallback for concavity/holes; the retained IBGE
city point is unchanged and neither position becomes a facility coordinate.
The record satellite preview fits and highlights the full municipality through
a bounded, live-eligibility-checked member lookup. The heading
uses `6 Records in Manaus AM` and omits the former reference/attribution caption;
geography attribution remains in the API and artifact evidence. Camera
movement neither refetches the references nor replaces their native source.
Desktop/mobile lists and record/back restoration preserve map context.
Area/radius searches hide references; a municipality point cannot establish
exact facility membership in a search area.

This is a private reference candidate based on unchanged approved v0 membership,
not a new published dataset. Normal public requests receive no unapproved groups.
The loopback proxy uses a server-only preview token. Promotion accepts an
optional reference descriptor only after explicit privacy, reuse-rights and
geometry decisions with actor, method and evidence references; preparation
leaves all three pending and publication ineligible. The component participates
in immutable manifest verification and must be prepared for an intended new
release, never added to the frozen historical v0 manifest. Current source
readiness and next actions remain owned by `docs/source-status.json`.

### Implementation sequence supported by the research

1. Compare exact SIF identities/versions with the released cohort, then assess
   shared coarse-locality enrichment from the pinned IBGE reference. Keep
   unresolved groups unmapped and document CRS, precision, attribution and review.
2. Build bounded SISBI acquisition with page/count, beginning/end count and
   first-page rechecks, all-ID coverage/uniqueness checks and explicit source
   states. Preserve product/capacity observations and exact source-key links.
3. Add exports as a separate dated observation lane after resolving unmatched
   keys and authoritative validity/suspension semantics.
4. Assess a small street-address pilot only after a source profile, permitted
   provider transfer and query/privacy screening exist; handle rural/no-number
   and mixed-use uncertainty separately.

Current runtime health, source acquisition defaults and named release decisions
remain separate. Detailed response metadata and aggregate evidence are in the
crosswalk; the source inventory owns current next actions.

## Historical routes and schema observations — September 2026

### MAPA / SIF

The [MAPA SIF page](https://www.gov.br/agricultura/pt-br/assuntos/inspecao/produtos-animal/sif) links the public SIF establishment, export, establishment-report, and statistical routes. The [MAPA open-data catalog](https://dados.agricultura.gov.br/dataset/servico-de-inspecao-federal-sif) identifies the responsible unit as DIPOA/SDA, reports monthly update frequency, UTF-8 encoding, a last-update timestamp of 2 September 2026 03:26 BRT, and displays a Creative Commons Attribution link. That catalog-level indication is recorded as source evidence, not a blanket conclusion about every field, downstream use, personal-data handling, or project publication permission.

The current identity-relevant CSV resources were:

- [Estabelecimentos Registrados no SIF](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/97277e92-264a-4dc0-9aea-f87b8ea93798/download/sigsifestabelecimentosregistradosnosif.csv)
- [Estabelecimentos Nacionais Habilitados](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/fcb7f87d-0092-4a52-a44b-b3550747b4c2/download/sigsifestabelecimentosnacionais.csv)
- [Relatório de Estabelecimentos](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/7d02af92-e3cf-4ae4-af8a-0dad334ffdfa/download/sigsifrelatorioestabelecimentos.csv)

The [registered-establishment dictionary](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/c01a51a6-033e-4470-8c31-63998c0eaa38/download/estabelecimentosregistradosnosif.pdf) names the observed fields: CNPJ, legal/trade name, SIF, reservation/registration dates, process number, situation, address, neighborhood, CEP, municipality, UF, telephone, email, product name, category/class, occurrence date, and occurrence description. The observed file is semicolon-delimited UTF-8 and preserves source values as strings. Its `SITUACAO` was `A` for all 24,174 captured rows; that is an observation of this snapshot, not a claim that every SIF facility is active outside it.

The [export-authorized dictionary](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/36ba4d24-d828-4f58-a01c-dd8f1dede1e1/download/listasdeestab.nacionaishabilitados.pdf) names country, area, establishment, SIF, UF, municipality, product, validity date, habilitation-occurrence date, and suspension date. It is naturally one-to-many by SIF, country, and product. It should be modeled as dated authorization evidence, not joined into a single establishment row by lossy aggregation.

The catalog and live download behavior observed from this environment was HTTP 200 for GET. The two CSV responses had `Content-Type: text/csv`, ETags, and `Last-Modified: 2 Sep 2026` headers. The raw downloads are ignored and their hashes/sizes are listed below.

### e-SISBI / SISBI-POA

MAPA's [e-SISBI documentation](https://www.gov.br/agricultura/pt-br/assuntos/defesa-agropecuaria/suasa/manuais-e-tutoriais-do-e-sisbi/e-sisbi) says the public access function exposes information about inspection services, establishments, and products registered in services that are integrated or not integrated into SISBI-POA. The [SISBI-POA page](https://www.gov.br/agricultura/pt-br/assuntos/defesa-agropecuaria/suasa/sisbi-1) explicitly distinguishes an active service `Situação SISBI` from establishment and product status, so those states must not be collapsed.

The public application [SGSI establishment route](https://sistemasweb.agricultura.gov.br/sgsi/app/estabelecimentos) is a JavaScript client. Its public bundle exposed these service bases and route families:

| Service | Observed route | Role |
| --- | --- | --- |
| SISBI API | `https://sistemasweb.agricultura.gov.br/sisbi_api/estabelecimentos-sisbi` | Establishment records; separate `/count` route returned `10541`. |
| SISBI API | `https://sistemasweb.agricultura.gov.br/sisbi_api/produtos-sisbi` | Product registrations; `/count` route exists in the client route map. |
| SISBI API | `https://sistemasweb.agricultura.gov.br/sisbi_api/estabs-capacidades` | Capacity/species/category records. |
| SISBI API | `https://sistemasweb.agricultura.gov.br/sisbi_api/servicos-inspecao` | Inspection-service records and status/scope context. |
| GIS API | `https://sistemasweb.agricultura.gov.br/gis_api/gis/genderecos/{idEndereco}` | Coordinate lookup by address identifier. |

Bounded GETs returned `application/json; charset=UTF-8` and HTTP 200. The establishment, capacity, and product list routes returned 10-item arrays by default in this observation; the route did not return a documented page object. Repeated GET responses advertised `Cache-Control: no-store, must-revalidate, no-cache, max-age=0` and no ETag/content length. HEAD requests to the three SISBI list routes returned HTTP 403 while GET succeeded, so acquisition must test the actual method used by the public client. The GIS route returned HTTP 200 with a 106-byte JSON object containing `idEndereco`, `dsTipo`, `nrLongitude`, and `nrLatitude`; the establishment payload carries `idEndereco` but not a complete flat address.

Observed establishment keys include `idEstabSisbi`, `nrProcesso`, `nrRegistro`, `csEstabelecimento`, `csSituacaoEstabelecimento`, `situacaoExclusao`, `dtRegistro`, `idEndereco`, `sgUf`, `nmMunicipio`, `nome`, `tipoEstabelecimento`, and nested `servicoInspecao` and `pessoa`. The nested legal-person object exposes `nrCnpj`, `nmRazaoSocial`, and `nmFantasia`; the service object exposes service ID, UFs, name, status/suspension fields, and address references. Capacity records link `estabSisbiClassificacao` to an establishment and expose category, area, species, capacity type, and `qtCapacidade`. Product records expose product registration/name, commerce and SISBI codes, establishment, standardized product references, active/suspension fields, seal, and scope status.

The public route proves current access and shape, not a stable API contract. A bounded paging test (2026-10-20) found that the standard `limit`/`skip`, `limit`/`offset`, and JSON `filter` object query styles did not advance the public establishment list: subsequent requests returned the same first-page ID set. The list defaults to 10 rows, while count endpoint values have varied between captures (10,541 earlier; 10,728 later). Do not extrapolate these values into a facility count or attempt a full acquisition until a documented or empirically observable page/count reconciliation contract exists. Code lists, status/effective-date meaning, and terms remain separate review questions. Do not assume an `idEstabSisbi`, `nrRegistro`, status code, or GIS point is lifetime-stable or publication-eligible.

MAPA's [service description for SISBI-POA](https://www.gov.br/agricultura/pt-br/assuntos/defesa-agropecuaria/suasa/perguntas-e-respostas-decreto-12-408-2025-e-o-sisbi/perguntas-e-respostas-sisbi) distinguishes SIM, SIE, SIF, and SISBI-POA: SISBI-POA is a standardisation/equivalence system, not a fourth inspection level. The [Planalto text of Decree 9.013/2017](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2017/decreto/d9013.htm) places interstate/international establishments under SIF, while establishments under state, district, or municipal services may execute interstate inspection when their service equivalence is recognized. The [current MAPA service page](https://www.gov.br/pt-br/servicos/solicitar-adesao-de-servico-de-inspecao-estadual-municipal-e-consorcio-publicos-municipais-ao-sisbi-poa) confirms that states, municipalities, and municipal consortia can seek equivalence. Model inspection level and SISBI equivalence as separate dimensions.

### Trase as secondary evidence

The current [Trase Brazil facilities page](https://trase.earth/open-data/datasets/brazil-facilities) is labeled 2026, covers 2025, reports a 1 January 2026 update, and describes a compilation from federal, state, and municipal inspection registries. Its published GeoJSON schema includes company, inspection number, IBGE municipality code, inspection level, state, status, municipality, longitude/latitude, commodity, source, export countries, facility types, capacity units/value/text, facility ID, and unique ID.

The [Trase methodology](https://resources.trase.earth/data/facilities-data/Brazil_slaughterhouses_facilities_methods_2025_07.pdf) says its SISBI inputs included establishments, products, capacities, addresses, and geolocation; its SIF inputs included registered facilities and export-approved facilities. It states that SISBI records were joined by `ID_SISBI`, SIF records by `NR_SIF`, addresses were geocoded using the SISBI GIS API or Google Maps fallback, and the cleaned source families were transformed to a common schema and concatenated. It also states that Trase constructs an ID as `<inspection_level>_<cnpj>_<inspection_number>_1` and does not guarantee lifetime uniqueness after ownership/CNPJ changes.

The captured Trase file had 18,090 features; source values were `SISBI` (10,661), `SIF database` (3,398), and `SIE database` (4,031). Inspection-level values were `SIF` (3,398), `SIE` (9,445), `SIM` (2,778), and `CONSORCIO` (2,454). There were 15,119 distinct `facility_id` values, 18,077 distinct `unique_id` values, and 13 repeated `unique_id` groups. This confirms one-to-many commodity/activity rows and the need for source-local deduplication rules. It does not establish that Trase's source snapshots, cleaning, geocodes, status, or classifications are identical to today's MAPA state.

The Trase page says charts, graphics, maps, and other representations on its platform may be used under CC BY 4.0, while commercial data use should be discussed with Trase. That wording is not treated as blanket permission to redistribute the downloaded raw dataset or its personal/precise location fields. Any project reuse needs a terms/privacy review and explicit attribution/citation.

## Identity, scope, and double-counting strategy

Use source-scoped observation keys first and cross-source identity links second:

1. SIF establishment identity: `sif:<normalized NR_SIF>`, with CNPJ, names, dates, address, and category retained as source attributes. SIF export rows are `sif-export:<SIF>:<country>:<product>:<effective/suspension observation>` and are never collapsed into the establishment master.
2. SISBI establishment identity: `sisbi:<idEstabSisbi>` when present. Keep `idServicoInspecao`, `nrRegistro`, CNPJ, and `idEndereco` as separate supporting keys. Products and capacities are child observations keyed to the SISBI establishment; they must not multiply the displayed facility count.
3. Trase identity: `trase:<unique_id>` or an artifact-row key. Treat its `facility_id`, CNPJ, inspection level, and inspection number as secondary evidence. A link to SIF or SISBI is an explicit reconciliation event only when the source identifier matches exactly or a human-reviewed match is recorded; name, CNPJ, address, or coordinates alone must not silently merge records.
4. Inspection level is not the same as SISBI status. Keep `SIF`, `SIE`, `SIM`, and `CONSORCIO` as authority-level values; keep SISBI equivalence/service/establishment/product states separately. A SISBI establishment can be under a state, municipal, or consortium service.
5. Count facilities by a declared unit: source-local establishment IDs for source coverage, and reviewed cross-source entities for a reconciled view. Never sum SIF rows, export-country rows, product rows, capacity rows, Trase commodity rows, or overlapping SIF/SISBI views as if each were a facility.

No closure should be inferred from disappearance, a suspension field should not be interpreted without its date/semantics, and a source status should remain raw alongside any normalized interpretation.

## Privacy and geocoding

The SIF capture contains CNPJ, company names, complete addresses, CEP, telephone numbers, emails, and occurrence text. e-SISBI responses expose CNPJ/legal-person fields, names, address IDs and potentially address objects; the GIS service returns precise latitude/longitude. Some official facility addresses may be mixed residential/business sites or may identify individuals. Under `docs/ETHICS.md`, retain these fields privately for validation, screen residential/private and harmful locations, and do not publish private contacts or precise coordinates by default. A registered office or geocoder match is not proof of an operating site.

Coordinates are a separate enrichment/evidence field. Preserve source provider (`MAPA GIS`, source-supplied, or later geocoder), query/input, retrieval timestamp, precision, result, and review state. Trase's Google-geocoded points are Trase-derived evidence and must not be presented as MAPA coordinates. Do not geocode before a terms/privacy decision; a successful geocode does not grant publication permission. Public projections should prefer municipality or reviewed coarse geometry when precise publication is not justified.

## Artifact provenance and schema inventory

All artifacts below are local and ignored; none is a repository fixture. Retrieval times are UTC. CSV byte sizes are the captured file sizes; API list responses did not provide a content-length header. The `HEAD 403` observation applies to SISBI list routes, while the recorded sample artifacts were captured with GET.

| Artifact | URL / route | Retrieved | HTTP / content type | Bytes | SHA-256 | Response metadata |
| --- | --- | --- | ---: | ---: | --- | --- |
| SIF registered CSV | [MAPA resource](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/97277e92-264a-4dc0-9aea-f87b8ea93798/download/sigsifestabelecimentosregistradosnosif.csv) | 2026-09-16T06:27:27.9394921Z | 200 / `text/csv` | 11,374,764 | `6a9b944ac34f9872b00b32338d5b5f4969c724167d6e2006ec2f71b372538c5a` | ETag `"1788328931.62-11374764"`; Last-Modified 2026-09-02T06:02:11Z |
| SIF export-authorized CSV | [MAPA resource](https://dados.agricultura.gov.br/dataset/062166e3-b515-4274-8e7d-68aadd64b820/resource/fcb7f87d-0092-4a52-a44b-b3550747b4c2/download/sigsifestabelecimentosnacionais.csv) | 2026-09-16T06:27:31.7523210Z | 200 / `text/csv` | 4,864,067 | `7b0540b3f9df244d562495eba07e3be20245219caaebd5d701beba0de636d113` | ETag `"1788328873.14-4864067"`; Last-Modified 2026-09-02T06:01:13Z |
| SISBI establishment sample | [public route](https://sistemasweb.agricultura.gov.br/sisbi_api/estabelecimentos-sisbi) | 2026-09-16T06:34:53.2156653Z | 200 / `application/json; charset=UTF-8` | 25,371 | `33479012c36503b991c8d25f888e2c332bfa91927a8e2adb588e38d4a12902b9` | GET list returned 10 items; no ETag/content length; repeated response `Cache-Control: no-store, must-revalidate, no-cache, max-age=0`; HEAD 403 |
| SISBI capacity sample | [public route](https://sistemasweb.agricultura.gov.br/sisbi_api/estabs-capacidades) | 2026-09-16T06:34:54.3079161Z | 200 / `application/json; charset=UTF-8` | 13,079 | `38f5023812736a691383857e4fcd0c99956ad7ff9606ec9c3097cb2eeab90b40` | GET list returned 10 items; same no-store headers; HEAD 403 observed on list route |
| SISBI product sample | [public route](https://sistemasweb.agricultura.gov.br/sisbi_api/produtos-sisbi) | 2026-09-16T06:34:55.1203410Z | 200 / `application/json; charset=UTF-8` | 35,890 | `2b67d0d56dad29eb68da19c8399edc82c9074a99c7fd15ad7c26c04eda04ea5f` | GET list returned 10 items; same no-store headers; HEAD 403 observed on list route |
| SISBI GIS sample | [public route](https://sistemasweb.agricultura.gov.br/gis_api/gis/genderecos/4836007) | 2026-09-16T06:34:55.9739665Z | 200 / `application/json; charset=UTF-8` | 106 | `72f80b8ac3c9a199cc6ea548bd82e447aca8332f5d1cdfaee659dc3c2912fcb7` | Content-Length 106; no ETag/Last-Modified |
| Trase GeoJSON | [current dataset file](https://resources.trase.earth/data/facilities-data/2026-05-07-br_beef_logistics_map_v6.geo.json) | 2026-09-16T06:28:09.2156309Z | 200 / `application/octet-stream` | 15,888,949 | `11eb5131e0a9379c0bbbff731425726d76db74d8ac21b0356773293c75be32c5` | ETag `"f6e87a7ec515b47c44aa04c533b507cc-2"`; Last-Modified 2026-08-10T14:38:31Z |
| Trase methodology PDF | [methodology](https://resources.trase.earth/data/facilities-data/Brazil_slaughterhouses_facilities_methods_2025_07.pdf) | 2026-09-16T06:27:34.1428599Z | 200 / `application/pdf` | 520,686 | `b506873b2688f218b567d310002a91d1f98d49388982edb73975bb26ecbaa2e9` | Public PDF; methodology says source access dates 2025-03-12/14 |

The hashes above are the captured bytes; they can be regenerated from the ignored files. The machine-readable crosswalk repeats them for automated checks.

## Staged implementation plan

1. **Restricted acquisition contract.** Add a Brazil source-local configuration using the shared bounded acquisition/provenance primitives. Capture URL, retrieval time, HTTP method/status, content type, ETag/Last-Modified when supplied, byte size, SHA-256, catalog/effective date, and schema fingerprint. Keep raw, parsed, normalized, quarantined, and reviewed layers distinct.
2. **Separate adapters.** Implement SIF registered, SIF export authorization, e-SISBI establishments, e-SISBI products, e-SISBI capacities, and GIS lookup as separate evidence families. Preserve all source columns and code values; classify only through reviewed codebooks. Add synthetic tests for repeated activities, missing identifiers, status changes, multilingual text, malformed rows, and mixed residential/business addresses.
3. **e-SISBI pagination blocker.** Keep the source reference-only. The bounded public page probes repeated page one and count endpoint values differed between captures; do not acquire a complete snapshot until MAPA publishes or the public client demonstrates a reliable pagination and count-reconciliation contract. Separately document code-list meanings, effective dates, update cadence, address selection, and terms before any adapter.
4. **Identity/reconciliation.** Use SIF number and `idEstabSisbi` as source-local keys. Store cross-source matches as explicit reviewed links with evidence and confidence; never merge by CNPJ/name/address alone. Keep Trase as a labeled secondary source and compare coverage by exact identifiers and aggregate counts only.
5. **Geocoding/privacy review.** Prefer source-provided MAPA GIS points after privacy screening. Any fallback geocoding must record provider/query/time/precision/review state and third-party disclosure. Suppress precise residential/private or unresolved points and propagate restrictions through caches, exports, previews, and reimports.
6. **Count and release gates.** Report counts separately by source, inspection level, authority, active/status interpretation, and facility-vs-activity unit. Run schema drift, sharp-change, duplicate, state-coordinate, and disappearance checks. Publication remains blocked until terms, privacy, project review, release approval, and authorized-maintainer availability are all documented.

## Open questions requiring assistance

- Obtain an operator-confirmed e-SISBI extraction contract and current codebooks; public JavaScript route names are not an API stability promise.
- Confirm MAPA dataset-specific reuse/attribution and personal-data handling beyond the catalog's displayed CC link.
- Confirm whether SIF registration number reuse, SISBI internal ID lifecycle, ownership changes, and service/establishment status codes have documented historical semantics.
- Decide, with human review, what high-level facility fields and coordinate precision are appropriate for publication under the ethics policy.
- Confirm Trase's raw-data reuse terms for this project's non-commercial/commercial use and retain Trase attribution/citation separately from MAPA attribution.

## Additional federal source families (checked 2026-09-18)

These sources broaden Brazil coverage but do not replace the MAPA establishment sources above. They remain reconnaissance candidates; no raw records were added and no publication permission is implied.

### IBAMA environmental identity and enforcement

IBAMA's [CTF/APP page](https://www.gov.br/ibama/pt-br/servicos/cadastros/ctf/ctf-app/ctf-app), updated 26 August 2026, describes the Cadastro Técnico Federal de Atividades Potencialmente Poluidoras e/ou Utilizadoras de Recursos Ambientais as identifying legal and natural persons subject to environmental control and inspection. The [IBAMA open-data catalog](https://dadosabertos.ibama.gov.br/pt_BR/dataset/?license_id=other-pd&organization=ibama&res_format=XML&tags=Cadastro+t%C3%A9cnico+federeal&tags=Fonte+poluidora) lists a `Unidade Poluidora` dataset in HTML, CSV, XML, and JSON and advertises an API. The catalog's public-domain label is source evidence, not a conclusion that every field is safe or necessary to republish.

The CTF/APP candidate should be modeled as an environmental-registration/legal-entity observation, not as proof of a farm, slaughterhouse, operating status, or animal use. A bounded capture still needs the current schema, record count, identifier lifecycle, update cadence, activity-code interpretation, terms, and privacy review. CNPJ/name/address joins must remain explicit reconciliation events.

IBAMA also publishes [environmental infraction data](https://dadosabertos.ibama.gov.br/pt_PT/dataset/fiscalizacao-auto-de-infracao) and a [PAMGIA ArcGIS service](https://pamgia.ibama.gov.br/server/rest/services/app_dadosabertos/adm_auto_infracao_p/FeatureServer). The service metadata warns that some post-October 2019 infractions appear more than once when associated with multiple points or attributes, which can inflate counts. Model these as dated enforcement observations keyed by the source auto/process identifiers and preserve the source's duplication warning; never count rows as facilities or infer guilt/finality from an open case.

The [SICAR/CAR API documentation](https://www.gov.br/conecta/catalogo/apis/sicar-imovel/imovel.yaml/swagger_view) exposes authenticated lookup by CAR property code, including declared property/environmental-status information. The [SICAR demonstrative API page](https://www.gov.br/conecta/catalogo/apis/api-sicar-demonstrativo) says access requires Conecta onboarding and OAuth. CAR is a rural-property/environmental registry, not an operating-farm directory; precise boundaries and property identifiers require restricted handling and must not be silently joined to facilities.

### CONCEA / MCTI research-animal evidence

The official [CONCEA animal-use report for 2019–2023](https://www.gov.br/mcti/pt-br/composicao/conselhos/concea/paginas/Destaques/relatorio-de-uso-animal-concea-2019_2023-1-1.pdf) reports 11,390,421 animals used in teaching and research nationally: 2,836,470 in 2019, 2,529,322 in 2020, 2,497,074 in 2021, 2,083,743 in 2022, and 1,443,812 in 2023. The report separates 462,502 teaching uses from 10,927,919 research uses. These are aggregate national statistics, not facility records or a denominator for mapping.

The [CIAEP accreditation service](https://www.gov.br/pt-br/servicos/credenciamento-institucional-para-atividades-com-animais-em-ensino-ou-pesquisa), last modified 15 December 2025, states that institutional accreditation is required for institutions producing, maintaining, or using animals in teaching or research. The [Lei 11.794 page](https://www.gov.br/mdic/pt-br/acesso-a-informacao/institucional/atos-normativos/leis/lei-no-11-794-de-8-de-outubro-de-2008) describes CONCEA's responsibility to maintain a register of procedures and researchers from CEUA submissions. No stable, public institution-level register or export was verified in this reconnaissance. Treat CIUCA/CIAEP as a future regulatory/institution source family only after confirming a public endpoint, identifiers, scope, and privacy terms.

### Corporate identity and animal-scale context

Receita Federal's [open-data repository](https://www.gov.br/receitafederal/dados) documents structured JSON, XML, CSV, ODS, and RDF resources, while its [CNPJ layout documentation](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/convenios-e-transferencias/compartilhamento-de-bases-de-dados-2013-decreto-no-8-789-2016/leiaute-das-bases/dados-da-base-cnpj) describes non-tax-secret legal-entity fields. A current complete CNPJ release, facility-level semantics, update cadence, and safe redistribution boundary remain unresolved. Use CNPJ only as source evidence and a possible join key, never as proof that a legal address is an operating site.

IBGE's [Pesquisa da Pecuária Municipal](https://www.ibge.gov.br/estatisticas/economicas/agricultura-e-pecuaria/9107-producao-da-pecuaria-municipal.html) publishes annual animal stocks and animal-product production through municipal, state, regional, and national tables; the current page describes the 2024 release and SIDRA tabulations. PPM is appropriate for aggregate scale and coverage context, not named farms, establishments, coordinates, or facility counts.

### Reusable infrastructure implications

Brazil reinforces a country-platform design with separate source-family contracts: inspection establishments; dated product/capacity/authorization observations; environmental registrations; enforcement events; authenticated rural-property records; research-institution accreditation; corporate identity snapshots; and aggregate statistics. Each adapter should declare its record unit, source-local identifiers, status/effective-date semantics, duplicate behavior, access/authentication method, terms, privacy class, and count definition. Shared infrastructure should support CSV/XML/JSON/GeoJSON and authenticated APIs while preserving raw, parsed, normalized, quarantined, reviewed, and released layers. Cross-family joins should be explicit, versioned, and reviewable rather than inferred from names, CNPJ, address, or coordinates. This pattern is suitable for scaling beyond 100 countries because it separates reusable evidence mechanics from country-specific authority and code-list semantics.
