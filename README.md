# Until Every Cage is Empty

An independent, open-source map of the infrastructure of animal exploitation.

[Original website](https://untileverycage.org/) ·
[V2 on Render](https://untileverycage.onrender.com/)

## Start here

Use the [pinned Node version](frontend/.node-version). From the repo root, run:

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open [the local fixture map](http://localhost:5173/v2-preview/#/map?f1a=field).
It uses built-in sample records and needs no database. Use the port printed by
Vite if 5173 is already in use. Run the frontend unit tests with
`npm --prefix frontend test`. For work backed by published data, follow
[Development](docs/development.md#approved-v0-development-baseline).

The [Svelte frontend](frontend/src/app/App.svelte) owns the pages,
the [Rust API](src/main.rs) serves the public data, and the
[pipeline](pipeline/ONBOARDING.md) prepares releases. V2 uses MapLibre and
PostgreSQL/PostGIS. The legacy site and its tests live in `static/`.

## Maintainer guides

| Guide | Use it to |
| --- | --- |
| [Project and roadmap](docs/PRODUCT-READINESS.md) | Understand the product, what is live, and what remains |
| [Development](docs/development.md) | Run the app, set up approved data, and choose tests |
| [Architecture](docs/architecture/README.md) | Follow the UI, API, data pipeline, and contracts |
| [Data and sources](docs/countries/README.md) | Find source evidence, status, and the adapter workflow |
| [Operations](docs/deployment/production-operations.md) | Deploy, roll back, restore, or respond to an incident |
| [Data policy](docs/ETHICS.md) | Decide what can be collected, retained, and published |

## Contribute

Use the site's Contribute forms for facility tips, evidence, corrections,
duplicates and privacy/removal requests. Software issues and code contributions
can use [GitHub](https://github.com/eliperez-dev/UntilEveryCage).
Private concerns can be sent to **untileverycageproject@protonmail.com**.
Do not put sensitive evidence or credentials in public issues.

## Licences and credits

Software is [AGPL-3.0-or-later](LICENSE). Project compilation rights use
[CC BY-NC-SA 4.0](DATA_LICENSE); upstream records, dependencies and assets retain
their own terms and attribution. See [source rights](docs/architecture/source-rights-decisions.md)
for scope and recorded decisions.

Counter adapted from [ADAPTT](https://www.adaptt.org/).
Inspired by [Final Nail](https://finalnail.com/).
