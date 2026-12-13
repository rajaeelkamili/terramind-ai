# Seeds

There is intentionally **no hand-written seed data** (no invented regions, indicators or metrics).
Reference data is loaded from real, provenance-tracked files at API start-up and after each job by
`backend/app/services/sync.py`:

* roles (`viewer`, `analyst`, `admin`) and the bootstrap admin from `TM_ADMIN_EMAIL` / `TM_ADMIN_PASSWORD`;
* data sources from the connector registry;
* datasets from `data/catalog.json`;
* regions from `data/regions/morocco_adm1.geojson` (geoBoundaries);
* monthly indicators from `artifacts/regional/drought.json`;
* model versions from experiment reports in `artifacts/`.

To populate those files run `python scripts/bootstrap.py --mode real` (or `--mode demo` for a synthetic,
clearly labelled dataset).
