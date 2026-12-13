# API

Interactive documentation: `http://localhost:8000/api/docs` (OpenAPI 3: `/api/openapi.json`).
All routes are versioned under `/api/v1`. Errors use one envelope:

```json
{"error": {"code": "not_available", "message": "Analysis not produced yet: …"}, "request_id": "3f2a…"}
```

`not_available` (HTTP 404) means the analysis has not been computed — clients must show that, not a default value.

## Authentication

```bash
curl -X POST localhost:8000/api/v1/auth/login -H 'content-type: application/json' \
     -d '{"email":"admin@terramind.local","password":"<TM_ADMIN_PASSWORD>"}'
# → {"access_token": "...", "token_type": "bearer", "expires_in": 3600, "user": {...}}
curl localhost:8000/api/v1/auth/me -H "Authorization: Bearer <token>"
```

Roles: `viewer` (read), `analyst` (+ jobs, reports), `admin` (+ users, audit log). All GET routes are public.

## Main routes

| Method & path | Description |
|---|---|
| `GET /health` | DB / storage checks, version, data mode |
| `POST /auth/login`, `GET /auth/me`, `POST /auth/users` (admin) | accounts |
| `GET /datasets`, `/datasets/{id}`, `/datasets/{id}/provenance`, `/datasets/sources` | catalog, provenance graph, connectors |
| `GET /regions`, `/regions/geojson`, `/regions/at?lon&lat`, `/regions/{id}` | regions (+ latest indicators) |
| `GET /maps/layers`, `/maps/layers/{id}/image.png`, `/maps/layers/{id}/value?lon&lat`, `/maps/vector/{id}` | map layer registry, rendered rasters, point values |
| `GET /flood/areas`, `/flood/{area}/manifest`, `/flood/{area}/report`, `/flood/{area}/inspect?lon&lat` | flood case study, experiment report, pixel inspection with SHAP |
| `GET /fire/summary`, `/fire/detections`, `/fire/regions/{id}/weather` | FIRMS detections and fire weather |
| `GET /drought/summary`, `/drought/indicator-map?indicator&month`, `/drought/regions/{id}`, `/drought/forecast-benchmark` | SPI, temperature anomalies, forecasting benchmark |
| `GET /land-degradation/areas`, `/land-degradation/{area}` | NDVI trend screening |
| `GET /models`, `/experiments` | model registry and runs |
| `GET /jobs/kinds`, `POST /jobs` (analyst), `GET /jobs`, `/jobs/{id}` | background jobs |
| `GET /insights` | evidence-bound insights (+ list of unavailable evidence) |
| `POST /reports` (analyst), `GET /reports`, `/reports/{id}` | structured reports |
| `GET /monitoring/system`, `/monitoring/audit` (admin) | platform health, audit log |
| `GET /metrics` | Prometheus metrics |

Every scientific payload contains `origin` (`observed | derived | model | synthetic`) and source dataset ids.
