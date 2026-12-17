# United States source reconnaissance (V2)

Scope/date: private reconnaissance of checked-in V1 material and current primary routes, first observed 2026-09-13 UTC. On 2026-09-24 an authorized bounded browser download of current official FSIS CSVs completed a strict live private E2E with 7,240 observations and 7,240 candidates. No row-level names, contacts, addresses, coordinates, or raw artifacts are retained here. This is not publication approval or recurring runtime health.

## Finding

V1’s “USDA” layer is the FSIS Meat, Poultry and Egg Product Inspection (MPI) Directory, not a generic USDA register. The checked-in `static_data/us/locations.csv` contains 7,101 legacy rows and the older file contains 7,099; this is an inventory comparison, not a validated current-vs-current change. The lab concept is APHIS Animal Care research facilities. APHIS annual-use, inspection-report, and older compiled/scraped artifacts are distinct populations and must not be joined or presented as one dataset.

## Source matrix

| V1 component | Primary route | Evidence / readiness | Caveats and blocker |
|---|---|---|---|
| FSIS establishments/demographics | [FSIS MPI Directory](https://www.fsis.usda.gov/inspection/establishments) and [inspected establishments](https://www.fsis.usda.gov/inspection/fsis-inspected-establishments) | Direct requests to the official CSV routes returned HTTP 403 during 2026-09-17 reconnaissance; an authorized bounded browser download of current official CSVs completed strict live private E2E on 2026-09-24 with 7,240 observations and 7,240 candidates | Weekly replacement; FSIS coverage is not all slaughter/processing sites and state programs are separate; this one-time private result does not authorize publication or imply recurring health |
| APHIS active registrations/licensees | [Animal Care Public Search Tool](https://www.aphis.usda.gov/animal-care/awa-services/usda-animal-care-public-search-tool) | Official active-register workbook acquired through the documented visible route and privately staged as 12,473 candidate-only records across all nine native license classes | Mailing city/state are not operating-site coordinates; no facility merge, public release, or recurring-health claim |
| APHIS research annual use | [Annual Usage Summary](https://www.aphis.usda.gov/awa/research-facility-report/annual-summary), [annual reports](https://efile.aphis.usda.gov/PublicSearchTool/s/annual-reports) | Retained visible-browser FY2025 pages replayed as 994 private annual-report events with 1,988 exact source-identifier evidence links; 927 aliases match candidate facilities and 730 reports have valid species counts | Artifact replay, not recurring live acquisition or national completeness; amended reports may differ; annual events are not a facility master or inspection evidence |
| APHIS inspections | [AWA inspections and annual reports](https://www.aphis.usda.gov/awa/annual-inspection-reports) | Separate public-search/inspection population identified; no verified inspection-event capture | Redactions/changes and FOIA boundary; a registry/status-shaped export is not inspection evidence; absence/presence does not prove operation or violation |

The private candidate successor now contains the unchanged 124,419-member r2
parent cohort plus 12,473 APHIS active-register members: 136,892 members across
16 sources. This is not promotion, a public map, a complete operating-site
directory, or evidence that annual reports or inspections apply to every
registration. Of the retained annual evidence, 927 aliases match candidate
facilities and 730 reports have valid species counts; this remains private
evidence, not an operating-site or inspection assertion.

## V1 aggregate crosswalk

Legacy FSIS activity strings are multi-valued and overlap: Meat Slaughter 1,103; Poultry Slaughter 420; Meat Processing 5,479; Poultry Processing 4,212; Egg Product 157; Imported Product 215. These are string-presence counts, not mutually exclusive totals or current coverage. APHIS annual-use rows are fiscal-year reports, not a laboratory census and not equivalent to inspection rows.

## Safe automation boundary

Acquire only official FSIS downloads or documented APHIS public-search/export workflows with UTC retrieval, effective/publication date, byte size, SHA-256, URL, and adapter/config version. Validate content type, signatures, headers, IDs, dates, coordinates, duplicates, and category vocabulary; quarantine HTML/login responses and sharp changes. Preserve raw/parsed layers separately in ignored restricted staging, keep source values/identifiers, avoid names/phones in logs, and never fuzzy-merge FSIS, APHIS annual reports, and inspections. Suppress personal names, direct contacts, residential/private locations, and precise points where ETHICS.md requires. A successful fetch is not publication approval.

## Historical 2026-09-14 to 2026-09-17 FSIS direct-access finding

The official FSIS MPI Directory route remains the identified source. During
the earlier reconnaissance, ordinary direct and page access to current CSV
links returned HTTP 403. Stale 2025 links were not used. This historical
direct-access finding is superseded as to acquisition by the authorized
2026-09-24 browser download; source rights, privacy, validation, and release
remain separate decisions.

See the current [source-status row](source-status.json) for the private E2E
result and outstanding review gates.

## Blockers and recommendation

No public release follows from a safe private acquisition or E2E. FSIS remains subject to the current source status and source-rights, privacy, review, and release gates. APHIS is a separate UI-mediated evidence family; do not build a laboratory-supplier layer from APHIS records without a separately identified, licensed source. Historical Selenium/compiler code is not production-grade: obsolete selectors, no provenance manifest, quarantine, terms/schema/privacy gates, and unsafe duplicate handling.

## 2026-09-15 recovery slice

## 2026-09-18 state MPI reconnaissance

FSIS identifies 29 cooperative State Meat and Poultry Inspection programs and
10 states with a Cooperative Interstate Shipment (CIS) overlay. State sources
are not a single national directory: they range from dated PDF/XLSX/CSV/HTML
rosters and interactive maps to contact-mediated licensing routes, and many
mix official inspected, CIS, custom-exempt, retail/handler, warehouse,
rendering, and exemption populations. The row-free state route, identifier,
cadence, scale, access, address/coordinate and automation crosswalk is in
[`docs/countries/us/state-mpi-source-recon.md`](countries/us/state-mpi-source-recon.md).
No state roster or CIS workbook was acquired. State coverage remains
documentation-only and publication-blocked; absence from a later list is
`not_observed`, not closure.

The private implementation is in `pipeline/sources/us/`. FSIS now has a bundle adapter and refresh command with a sanctioned operator-assisted capture contract: one directory export plus the supplemental demographic export are reconciled only by exact source-native IDs/numbers, and source-provided coordinates, slaughter species/activity fields, processing fields, size, and inspection attributes remain private pending review. APHIS now has one adapter with explicit `registrations`, `annual_reports`, and `inspections` profiles. All three APHIS populations remain observations, not a laboratory or facility master, and no identity merge with FSIS is performed.

The row-free V1 inventory and field/category crosswalk is [`docs/countries/us/v1-field-crosswalk.json`](countries/us/v1-field-crosswalk.json). It records 7,101 rows and 269 columns, maps identity/location/contact/administrative/slaughter/processing/inspection-system/derived fields, and records overlapping legacy field-presence counts. Since no authorized current FSIS artifact was available, current-versus-V1 reconciliation remains blocked; the existing exact-key crosswalk reports `not_observed`, never closure.

Focused adapter, lifecycle, registry, status, and contract tests pass. The official APHIS active-register workbook has a strict private candidate-only import; retained FY2025 annual pages have private evidence ingestion only. Neither result creates a public release, operating-site coordinates, an APHIS/FSIS facility merge, inspection evidence, or a recurring-health claim. Publication remains blocked pending all applicable rights, privacy, coverage, review, and release gates.

## 2026-09-18 US real-data proof boundary

The official MPI page was re-observed in the normal in-app browser. It showed
`Last Updated: Sep 14, 2026`, the directory-by-name CSV, directory-by-number
CSV, and establishment-demographic CSV, plus a Tableau dashboard updated
`9/14/2026 2:30:33 PM`. The dashboard's aggregate count export showed 7,241
establishments. This is a current aggregate observation only; it is not a
replacement for the row-level CSV bundle.

The two direct CSV routes still returned HTTP 403 to a bounded read-only
request. No access-control bypass was attempted. The current-source manifest
therefore remains `not_captured`, and current row-level totals, current
coordinates, current species/activity distributions, and current-vs-V1
identity continuity remain `not_observed` rather than zero or closure
evidence.

For continuity and private pipeline proof only, the retained legacy FSIS
directory plus demographic snapshot was rerun through the bundle adapter. It
contained 7,099 directory rows and 7,105 demographic rows; 7,089 demographic
rows matched exact source-native IDs/numbers, 16 were orphaned, and 3 had
identity conflicts. The private lifecycle produced 7,096 normalized rows and
19 quarantined rows (`conflicting_demographic_identity`: 3,
`unmatched_demographic_identity`: 16). The run kept raw, parsed, normalized,
quarantined, and handoff layers separate, retained SHA-256/byte provenance,
disabled geocoding, and kept `release_state=not-created`,
`publication_state=private-candidate`, and publication blocked. These numbers
describe the retained legacy snapshot, not the September 2026 source.

The bundle join now indexes exact native keys before reconciliation, and the
handoff records both the importer-verifiable directory artifact and the
separate bundle/file provenance. This fixes the real-bundle candidate handoff
path without changing identity semantics or publication gates.

The disposable candidate runner reached the test-only preview after the full
first import, confirming that candidate rows were not visible through the
ordinary public profile. Its row-level replay and teardown exceeded the
practical execution window, so the import evidence is recorded as partial;
no database or release was retained, and no public promotion occurred.
