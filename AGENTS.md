# Repository operating guide

Start at the [README](README.md#maintainer-guides) and read the guide for the
task. The [data policy](docs/ETHICS.md) governs evidence, privacy, and
publication. The [project roadmap](docs/PRODUCT-READINESS.md) owns product
readiness. [Source status](docs/source-status.json) owns source readiness.

Follow [Development](docs/development.md) for local setup and tests, and run
`python scripts/dev.py --json doctor` before starting database-backed local
services. Trace the active UI through the [architecture guide](docs/architecture/README.md).

## Approved real-data development baseline

Use **v0 — Early Access** for all future data-backed development and new
integration/feature acceptance tests. Its aggregate identity and expected
counts live in `pipeline/contracts/development-baseline.json`; follow
[the v0 baseline workflow](docs/development.md#approved-v0-development-baseline).
Run `python scripts/dev.py baseline` before claiming real-data readiness.
The frozen reference database is not a writable test target: use a verified
disposable copy for migrations and mutating tests. Do not silently substitute
synthetic or legacy V1 data when v0 is unavailable. Retain synthetic unit and
negative-case tests, but they do not replace the required v0 acceptance run.
Never commit real rows or include them in test output. Keep current privacy
restrictions effective in historical releases and restored copies.

Preserve existing and untracked work. Do not commit private source rows,
addresses, coordinates, credentials, or geocoder responses. Keep changes scoped
and report verification and evidence limits.

## Working agreement

Use one integration branch, currently `eli/v2`; worker branches use
`eli/<feature>`. Keep at most five total worktrees. Give workers exclusive paths
and follow [the coordination contract](docs/operations/parallel-agent-workflow.md).
Plan, implement, integrate, test and clean up. Use focused local checks for
small edits; do not repeatedly rebuild or run unrelated suites. Report actual
CI/deployment states, and monitor active workers until completion or a blocker.

Update the existing owner for a durable fact. Keep source URLs, field mappings,
and rights evidence with the source. Preserve historical evidence and frozen
contracts as references. Keep assignments and progress in the conversation.
Preserve the maintainer's wording and layout in the
[frontend specification](docs/frontend/README.md).
