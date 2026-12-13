# Architecture

TerraMind AI is a monorepo with four Python packages/apps and one web app:

```
data_engineering/   connectors → validation → geospatial preprocessing → pipelines → provenance catalog
ai_engine/          evaluation (metrics, spatial CV) · multimodal fusion · flood / drought / fire / forecasting / land models
backend/app/        FastAPI API (/api/v1), auth/RBAC, DB models, job queue + worker, services that read pipeline outputs
frontend/           React + TypeScript + Vite + MapLibre GL web app (14 modules)
database/           Alembic migrations (PostGIS geometry columns, triggers, GiST indexes)
infrastructure/     Dockerfiles, nginx, Prometheus + Grafana provisioning
```

## Data flow

```
 open-data services                      pipelines (data_engineering/pipelines)          outputs
 ──────────────────                      ──────────────────────────────────────          ───────
 Earth Search STAC (S2 L2A, Cop-DEM) ─┐
 Planetary Computer (S1 RTC, WorldCover)┤   flood_event.py  → UTM grid (100 m)          data/flood/<area>/layers/*.tif (COG)
 CHIRPS v3.0, NASA POWER              ─┤                     cloud mask, indices, terrain  data/flood/<area>/stack.npz + manifest.json
 geoBoundaries ADM1, NASA POWER       ─┼─ regional.py     → 12 regions, monthly/daily      data/regions/*.csv|geojson
 NASA FIRMS (public 7-day feeds)      ─┤                     climate, FIRMS points
 Earth Search STAC (S2 L2A)           ─┘  vegetation.py   → annual NDVI composites          data/vegetation/<area>/
                                                     │
                                every step writes a DatasetRecord → data/catalog.json (provenance)
                                                     │
 ai_engine (experiments / analyses)  ← reads stacks/series ─────────────────────→ artifacts/  (reports, maps, models, runs)
                                                     │
 backend: startup + after each job, services/sync.py mirrors catalog, regions, indicators, models into PostgreSQL
          rasters stay as files (COG) and are rendered to PNG tiles on demand (services/layers.py)
                                                     │
 frontend: React Query → /api/v1/* ; MapLibre image sources for rasters, GeoJSON sources for vectors
```

**Large rasters never go into the database.** The DB stores metadata, indicators, model registry,
jobs, reports, users and audit logs; rasters live as Cloud-Optimized GeoTIFFs in `TM_DATA_DIR` /
`TM_ARTIFACTS_DIR` (mounted volumes in Docker; swap for object storage in production).

## Backend

* `app/main.py` – application factory: JSON logging with request ids, Prometheus metrics (`/metrics`),
  rate limiting (Redis-backed when `TM_REDIS_URL` is set, in-memory otherwise), security headers, CORS,
  uniform error envelope `{"error": {"code", "message"}, "request_id"}` — stack traces are logged, never returned.
* `app/core/security.py` – bcrypt password hashing, JWT (HS256) access tokens, roles `viewer < analyst < admin`.
  Reading is public; submitting jobs and creating reports requires `analyst`; user management and the audit log require `admin`.
* `app/services/jobs.py` – a database-backed job queue. In Docker the `worker` service claims jobs
  with `SELECT … FOR UPDATE SKIP LOCKED` (PostgreSQL) so several workers can run safely. For local
  development without Docker, `TM_RUN_JOBS_INLINE=true` runs jobs in a thread pool inside the API.
  Long-running ingestion and model training never block HTTP requests.
* `app/services/analytics.py` – reads the JSON/GeoTIFF outputs; raises `NotAvailable` (→ HTTP 404,
  code `not_available`) when an analysis has not been produced, so the UI shows an explicit state instead of invented values.
* `app/services/insights.py` – deterministic, evidence-bound insight statements and structured reports. No language model is used; every statement carries its evidence object and source dataset ids.

### Database schema (PostgreSQL + PostGIS)

| Table | Purpose |
|---|---|
| `users`, `roles` | accounts and RBAC |
| `regions` (+ `geom` MultiPolygon, GiST) | ADM1 regions; `/regions/at` uses `ST_Contains` on PostGIS |
| `geographic_features` (+ `geom`) | additional vector features (e.g. GeoHub imports) |
| `data_sources`, `datasets` | connectors and the provenance catalog (licence, acquisition/observation time, resolution, CRS, quality, processing steps, parents) |
| `satellite_observations`, `meteorological_observations`, `environmental_indicators` | observation metadata and region × month indicators (SPI, temperature anomaly…) |
| `model_versions`, `model_experiments` | model registry (maturity, metrics, limitations) and experiment runs |
| `analysis_jobs` | job queue |
| `risk_results`, `reports` | stored results and generated reports |
| `audit_logs` | logins, failed logins, job submissions, report creation, user creation |

Migrations: `alembic -c database/alembic.ini upgrade head` (the Docker backend runs this at start).
SQLite is supported for development/tests (tables created directly, Shapely replaces PostGIS for point-in-polygon).

## Frontend

React 19 + TypeScript + Vite; routing with lazy-loaded modules; TanStack Query for data; MapLibre GL
with key-free basemaps (Esri World Dark Gray Canvas, EOX Sentinel-2 cloudless 2016). Every value shown is accompanied by
an **origin badge** (observed · derived · model · synthetic). Loading, empty, error and "not available" states
are explicit. Navigation strings are translatable (EN/FR); scientific text stays in English until reviewed.

## Extending to a new risk domain

1. Add connectors (subclass `BaseConnector`, declare `ConnectorInfo`) and a pipeline that writes COGs + `DatasetRecord`s.
2. Add the model/analysis in `ai_engine/<domain>/`, evaluated with `ai_engine/evaluation` (spatial/temporal splits).
3. Register outputs in `backend/app/services/analytics.py`, `layers.py` and `sync.py`; add routes in `api/v1/domains.py`.
4. Add a feature page in `frontend/src/features/<domain>/` and a nav entry in `app/Shell.tsx`.
