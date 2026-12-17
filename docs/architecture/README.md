# Architecture

The [Svelte shell](../../frontend/src/app/App.svelte) owns navigation. For map
changes, follow [DesignLab](../../frontend/src/design-lab/DesignLab.svelte) to
[Field](../../frontend/src/design-lab/variants/field/Field.svelte) for search and
filters, and [MapSurface](../../frontend/src/design-lab/components/MapSurface.svelte)
for rendering and camera behavior. The [frontend specification](../frontend/README.md)
records the approved user-visible behavior and copy.

[Rust/Axum](../../src/main.rs) serves the compiled frontend and the public API
from the same origin. The API reads approved, release-scoped projections from
PostgreSQL/PostGIS. The [pipeline](../../pipeline/ONBOARDING.md) prepares those
projections from private source snapshots and reviewed handoffs.

| Need | Owner |
| --- | --- |
| Registry, descriptors and adapter organization | [Country source platform](country-source-platform.md) |
| Acquisition, facility/evidence kinds and normalized handoff | [Source lifecycle](source-lifecycle.md) |
| Refresh history, artifacts, retries and health | [Source operations](source-operations.md) |
| Graph entities and fields | [Graph dictionary](graph-data-dictionary.md) |
| Location and precision semantics | [API location contract](api-location-contract.md) |
| Private import | [Database import](database-import-contract.md), [disposable importer](disposable-candidate-import.md) |
| Activation transaction and recovery | [Release activation](release-activation-defects.md) |
| Artifact integrity | [Manifest verification](release-manifest-verification.md) |
| Recorded rights/licence decisions | [Source rights](source-rights-decisions.md) |
| Migration reference | [V1/V2 reconciliation](v1-v2-reconciliation.md) |
| Architecture rationale, not a new implementation plan | [Graph ADR](adr-graph-foundation.md), [map ADR](adr-map-visualization-platform.md) |
| Wire shapes | [API index](../api/README.md) |
| Map and API performance | [Performance references](../performance/README.md) |

Source identities live in [the machine registry](../../pipeline/source_registry.json);
source readiness lives only in [source-status.json](../source-status.json).
Source research and mappings are indexed under [countries](../countries/README.md).
The [archive](../archive/README.md) indexes dated evidence.
For restrictions, contributions, and visitor privacy, see the
[governance references](../governance/README.md).
