# Until Every Cage is Empty

Until Every Cage is Empty is an independent, open-source map and public records database documenting where animals are bred, confined, used in research, processed, and slaughtered. It helps activists, journalists, researchers, and anyone curious about this system find facilities and follow the evidence behind each record.

[Live Website](https://untileverycage.org/)

## What you can do

- **Find facilities.** Search by name, place, activity, or record ID. Filter by activity, country, or source. The results list also includes records without a map point.
- **Check the evidence.** See what the source reported, how the location was determined, and whether published connections are exact or inferred. Some U.S. research records link to USDA APHIS annual and inspection reports.
- **Share or download records.** Copy a link to a record in a specific release, browse past releases, download a CSV by country or source, or query the [public API](docs/api/README.md).

The [October 31, 2026 release](docs/PRODUCT-READINESS.md#live-deployment) includes **149,091 records from 22 sources across 33 countries**, with **116,840 mapped records**. Coverage varies by country and activity, and a facility can appear in multiple sources.

<a name="maintainer-guides"></a>

Maintainer guides: [Project roadmap](docs/PRODUCT-READINESS.md) ·
[Development](docs/development.md) · [Architecture](docs/architecture/README.md) ·
[Data and sources](docs/countries/README.md) ·
[Operations](docs/deployment/production-operations.md) · [Data policy](docs/ETHICS.md).

## How it’s built

- **Frontend:** Svelte 5, TypeScript, and Vite. MapLibre GL JS renders the map and clusters points in the browser from a compact, release-specific feed.
- **Backend:** Rust and Axum serve the compiled frontend and the `/api/v2` REST API. PostgreSQL with PostGIS stores the approved releases and supports spatial queries.
- **Data pipeline:** Python tools and source-specific adapters collect and normalize records. The pipeline prepares reviewed releases for the public API.
- **Deployment:** A multi-stage Docker build packages the frontend and API together. The [operations guide](docs/deployment/production-operations.md) covers deployment, rollback, and recovery.

<a name="start-here"></a>

## Run it locally

Use **Node.js 22**. From the repository root on `eli/v2`, run:

```sh
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open the [local sample-data map](http://localhost:5173/v2-preview/#/map?f1a=field). It runs without Rust or a database. Use the port Vite prints if `5173` is busy.

```sh
npm --prefix frontend run check
npm --prefix frontend test
```

For API or database work, use the approved **v0 Early Access** dataset on a disposable PostgreSQL/PostGIS copy. The [development guide](docs/development.md) covers setup and integration tests. The [architecture guide](docs/architecture/README.md) shows where the map, API, and pipeline code live.

## Contribute

Use the [Contribute form](https://untileverycage.onrender.com/#/contribute) to suggest a facility, submit evidence, or report a correction, duplicate, or privacy concern. Community posts and replies are moderated, and changes to the curated dataset go through a separate review. Share public source leads, bug reports, and pull requests on [GitHub](https://github.com/eliperez-dev/UntilEveryCage). For private concerns, email **untileverycageproject@protonmail.com**.

## License and credits

The code is licensed under [AGPL-3.0-or-later](LICENSE) and the project’s data compilation under [CC BY-NC-SA 4.0](DATA_LICENSE). Upstream records retain their own terms. The project was inspired by [Final Nail](https://finalnail.com/), and the landing-page counter was adapted from [ADAPTT](https://www.adaptt.org/).
