# TerraMind AI — Multimodal Environmental Risk Intelligence Platform (MOROCCO)

TerraMind AI combines satellite imagery, meteorological records, terrain/land-cover data and
historical observations to monitor and study environmental risks in Morocco — **flood** (priority
module), **wildfire**, **drought** and **land degradation**. Its research core is an honest experimental
answer to one question: *does multimodal fusion actually help, and by how much, on spatially held-out land?*

> **Scientific integrity.** Every value is tagged `observed`, `derived`, `model` or `synthetic`, with its
> source datasets. Missing analyses are reported as *not available*, never filled in. Flood susceptibility is
> not a forecast; FIRMS detections are not predictions; a vegetation decline is not automatically desertification.


## What is in the box

| Area | Contents |
|---|---|
| Data engineering | connectors (Earth Search STAC, Planetary Computer, NASA POWER, NASA FIRMS, CHIRPS v3.0, geoBoundaries, Copernicus Data Space*, Morocco GeoHub*), validation, CRS/grid alignment, cloud masking, terrain hydrology, SAR processing, COG output, provenance catalog |
| AI engine | spatial block cross-validation, metrics (IoU, Dice, P/R/F1, ROC-AUC, PR-AUC, Brier, ECE, MAE/RMSE), early / late (mean, stacking) / feature-level / attention fusion, modality ablation, TreeSHAP, SPI, fire-weather index, forecasting benchmark, Theil–Sen + Mann–Kendall trends |
| Backend | FastAPI `/api/v1` (OpenAPI at `/api/docs`), JWT + RBAC, PostgreSQL/PostGIS (Alembic), background worker, Redis rate limiting, Prometheus metrics, audit log |
| Frontend | React + TypeScript + Vite + MapLibre — 14 modules: Overview, Global Risk Map, Flood, Fire, Drought, Land Degradation, Satellite Explorer, Temporal Analysis, AI Insights, Data Sources, Model Laboratory, Reports, System Monitoring, Settings |
| DevOps | Docker Compose (frontend, backend, worker, PostGIS, Redis, MLflow, Prometheus, Grafana), GitHub Actions CI (lint, tests, PostGIS integration, audits, secret scan, optional SonarQube, image builds), manual-only staging workflow |

\* implemented, requires credentials or operator layer selection; not exercised in this build.

## Quick start

**Docker**
```bash
cp .env.example .env          # set TM_SECRET_KEY, TM_ADMIN_PASSWORD, POSTGRES_PASSWORD, GRAFANA_ADMIN_PASSWORD
docker compose up -d --build
docker compose exec backend python scripts/bootstrap.py --mode real    # or --mode demo (synthetic, offline)
```
Web app http://localhost:8080 · API docs http://localhost:8000/api/docs · MLflow http://localhost:5000 ·
Prometheus http://localhost:9090 · Grafana http://localhost:3000

**Local (no Docker)** — Python 3.12, Node 24
```bash
pip install -r backend/requirements-dev.txt
cd frontend && npm ci && cd ..
python scripts/bootstrap.py --mode real
cd backend && python -m uvicorn app.main:create_app --factory --port 8000
cd frontend && npm run dev     # http://localhost:5173
```
SQLite and in-process jobs are used automatically when no database URL is configured.

**Tests**: `ruff check . && pytest` and `cd frontend && npm run lint && npx tsc -b && npx vitest run && npm run build`.

## Build status (22 December 2026)

| Check | Result |
|---|---|
| Python lint (ruff) | passes |
| Python tests (data, AI, API, security) | 134 passed, 1 skipped (neural fusion, needs PyTorch) |
| Frontend type-check, lint, unit tests, production build | pass (139 tests; lint 0 errors) |
| Alembic upgrade / downgrade on SQLite; API smoke test | pass |
| `docker compose config` with `.env.example` | valid |
| `docker compose up --build` — all 8 services healthy (PostGIS, Redis, API, worker, web, MLflow, Prometheus, Grafana) | pass — migrations applied on PostGIS 3.4, 12 region geometries stored, Prometheus scraping API + worker, Grafana dashboard provisioned, experiment runs mirrored to MLflow |
| Technical audit — 41 API routes (94 checks), worker jobs, database, models, pages | pass after 10 fixes — see [docs/audit](docs/audit/README.md) |
| CI workflow on GitHub | pass on every pull request; its SonarQube job is skipped, the analysis runs in Jenkins |
| Terraform (AWS) `fmt` + `validate` | pass — the full EKS version was never applied; a reduced version (one server with k3s) ran in an AWS lab |
| Kubernetes overlays rendered + kubeconform strict schema check | pass — `overlays/local` is deployed on the kind cluster; `overlays/aws` was not |
| Jenkins pipeline | runs on every push to `main`, up to the deployment on the local three-node Kubernetes cluster (kind) |

Main result: on the Lake Iriqui 2024 case study, early-fusion XGBoost reaches PR-AUC 0.987 under 5 km spatial
block CV (prevalence 0.029), but topography alone reaches 0.983, the historical modality adds nothing, and
no advanced fusion strategy beat early fusion. See [docs/scientific_methodology](docs/scientific_methodology/README.md).

## Documentation

* [Architecture](docs/architecture/README.md) · [Datasets & sources](docs/datasets/README.md) ·
  [Scientific methodology & results](docs/scientific_methodology/README.md) · [API](docs/api/README.md) ·
  [DevOps](docs/devops/README.md) · [User guide](docs/user_guide/README.md) ·
  [Technical audit](docs/audit/README.md) · [Visual identity](docs/design/README.md)

## Repository layout

```
terramind-ai/
├── frontend/              React app
├── backend/               FastAPI app, worker, tests
├── ai_engine/             models, fusion, evaluation, analyses
├── data_engineering/      connectors, validation, geospatial processing, pipelines, provenance
├── database/              Alembic migrations, seeds
├── infrastructure/        Dockerfiles, nginx, Prometheus/Grafana, Terraform (AWS), Kubernetes (Kustomize)
├── Jenkinsfile            Jenkins CI/CD pipeline (AWS: ECR + EKS)
├── docs/
├── scripts/               bootstrap (real / demo), smoke test, dev launchers
├── tests/                 data & AI unit tests
├── .github/workflows/     CI and manual staging deploy
├── docker-compose.yml  .env.example  pyproject.toml
```

## Licences of data

Copernicus Sentinel data (free, full and open), Copernicus DEM, ESA WorldCover (CC BY 4.0), NASA POWER and
FIRMS (NASA open data), CHIRPS (public domain, cite CHC), geoBoundaries ADM1 for Morocco (ODbL). Basemaps:
Esri World Dark Gray Canvas, EOX Sentinel-2 cloudless 2016 (CC BY 4.0). Attribution is shown on every map.
