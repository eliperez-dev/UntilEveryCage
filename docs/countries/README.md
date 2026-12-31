# Data and sources

**Owner:** source maintainers. Use the [source inventory](../source-status.json)
for readiness, evidence links, and next actions.

To add or refresh a source, find its ID in the
[machine registry](../../pipeline/source_registry.json), check its
[readiness and evidence](../source-status.json), then follow
[pipeline onboarding](../../pipeline/ONBOARDING.md). The
[data policy](../ETHICS.md) governs access, location handling, and publication.

Use the [source-discovery register](../source-discovery.md) for short country
research notes. It keeps the source links, observed access and coverage,
and unresolved questions together. Source readiness and release approvals
remain in their owning records.

## Read the source inventory

Read metadata evidence, acquisition, runtime health, and publication
eligibility independently. `runtime_health: healthy` records the last successful
live refresh, private import, and map-feed check for that scope. Use the dated
run evidence for context. The inventory makes no freshness SLA or recurring
scheduler claim. A historical or private-only blocker applies to its named
cohort. Use the release manifest for current public membership, and keep
private-run counts separate from published counts. Update the existing entry
when evidence changes.

## Country references
Detailed folders below are **Canonical** source specifications, field
crosswalks, terms records, and source-specific pipeline details, or **Reference**
when they describe migration context. JSON manifests and descriptors are
**Generated** only where their producing workflow says so; otherwise the
owning country page identifies their authority.

| Country or family | Start here | Label |
| --- | --- | --- |
| United States | [Country reconnaissance](../country-recon-us.md), [source index](us/README.md) | **Canonical** |
| Australia | [Country reconnaissance](../country-recon-au.md), [source crosswalk](australia/source-crosswalk.json) | **Canonical** |
| Brazil | [Country reconnaissance](../country-recon-br.md), [field crosswalk](br/v1-field-crosswalk.json) | **Canonical** |
| Canada | [Country reconnaissance](../source-discovery.md#ca), [pipeline specification](canada/meat-plants-pipeline.md) | **Canonical** |
| Denmark | [Source pipeline](../../pipeline/sources/denmark/README.md), [classification scope](denmark/denmark-classification-scope.md) | **Canonical** |
| France | [Country reconnaissance](../country-recon-fr.md), [DGAL pipeline](france/dgal-853-pipeline.md) | **Canonical** |
| United Kingdom | [Country reconnaissance](../country-recon-uk.md), [Scotland source assessment](uk/fss-approved-establishments-source-assessment.md) | **Canonical** |
| Netherlands | [Country reconnaissance](../country-recon-nl.md), [NVWA approved-food adapter](nl/nvwa-approved-food-v0.md) | **Canonical** |
| Spain | [Country reconnaissance](../country-recon-es.md) | Research; distinguish regional Catalonia from broader national coverage |
| Germany | [BLtU assessment](../germany-source-assessment.md), [source-owned adapter](../../pipeline/sources/germany/README.md) | Source research and implementation reference |
| Mexico | [Country reconnaissance](../source-discovery.md#mx) | Research; legacy rows are not a fresh V2 pipeline |
| Other countries | [Source-discovery register](../source-discovery.md) and detailed country references | Source research |

Do not create a country packet for a task or copy source facts into a second
status file. Update the relevant country page, descriptor, terms record, or
manifest and point the source status entry to it.
