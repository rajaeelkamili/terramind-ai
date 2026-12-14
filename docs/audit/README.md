# Technical audit — 14 December 2026

Scope: every API route, every frontend-to-backend call, the main buttons of the 14 pages, the database,
the background worker, the AI models and their data, the Docker services and CI. Each line below says how
it was checked. Nothing is marked "works" without a check that was actually run.

Environment: Docker Compose stack (8 services) on Docker Desktop, Windows 11; GitHub Actions on the
private repository.

## 1. Verdict

| Area | Status | How it was checked |
|---|---|---|
| API — 41 routes | **works** | 94 calls against the running stack, including error cases (401, 404, 422): 94/94 as expected |
| Frontend → API wiring | **works** | every `api()` / `post()` call in `frontend/src` maps to an existing route; 18 URLs crawled with no error state, no stuck loader, no console error |
| Authentication & roles | **works** | wrong password → 401 and "Invalid email or password" in the UI, no token stored; admin login, `/auth/me`, admin-only audit log; job/report creation refused without a token |
| Background jobs (worker) | **works** | `firms_refresh` (17 s) and `regional_analyses` (5 s) run by the worker against real sources; unknown job kind → 422 |
| Reports | **works** | report created for a region (201), unknown region → 404 with a clear message, report opened in the UI |
| Database (PostGIS 3.4) | **works**, 4 tables unused | migration `0001_initial` applied; 12 valid region geometries; 11 592 indicator rows; audit log records logins, failed logins, jobs, reports |
| Flood model | **works** | XGBoost artefact loaded; pixel inspection returns out-of-fold probability (0.998) and SHAP contributions; registry and report agree (PR-AUC 0.986) |
| Other models | as labelled | precipitation forecaster: metrics only, model not persisted; fire susceptibility: registered as `unavailable` (not built); water detectors: thresholds |
| Data | **real** | 13 datasets, 7 observed + 6 derived, 0 synthetic; synthetic generator only used by tests and the labelled demo mode |
| Redis | **works** | used by the API rate limiter (keys present) |
| MLflow | **fixed** (was not connected) | see §2 |
| Prometheus / Grafana | **works** | both API and worker targets up; Grafana health 200, now with a container healthcheck |
| GitHub Actions CI | **works** | 2 runs on `main`, 6 jobs passed each; SonarQube job skipped (no server configured) |
| Buttons (public) | **works** | data-set selection → provenance graph; model selection; report opening; notifications; global search; language switch; layer toggle; map click inspection; thematic lenses |
| Buttons (signed-in) | **not verified in the browser** | "Run experiment", "Create report", job launch: the endpoints they call were verified via the API with the worker, but the click itself was not exercised with a signed-in browser session |

## 2. Problems found and fixed

| # | Problem | Impact | Fix | Verified |
|---|---|---|---|---|
| 1 | MLflow 3 rejected requests from the worker ("Invalid Host header") | **no experiment ever reached MLflow**; failure only visible as a worker log warning | `--allowed-hosts` on the MLflow server (`docker-compose.yml`) | a new job appears in MLflow (3 → 4 runs) |
| 2 | Runs made before the server was reachable were never sent | MLflow empty although 3 runs exist | idempotent `mirror_to_mlflow` (tag `terramind_run_id`) + `python -m ai_engine.common.tracking sync-mlflow` | 3 runs mirrored; second call mirrored 0 (no duplicates) |
| 3 | Nested metrics (e.g. `pooled_oof.pr_auc`) were dropped; keys with `+ ( )` rejected | MLflow runs had no usable metrics | recursive flattening, per-segment key cleaning | flood run: 174 metrics, e.g. `…xgboost.pooled_oof.pr_auc` |
| 4 | `/health` ignored Redis and MLflow | outages invisible | both reported when configured (non-fatal) | `redis: ok`, `mlflow: ok`; unreachable MLflow reported, status stays `ok` (test) |
| 5 | Grafana had no healthcheck | `docker compose ps` could not show its state | `wget /api/health` healthcheck | `healthy` |
| 6 | Region names shown as slugs ("tangier-tetouan-al-hoceima", "Beni Mellal Khenifra") in notifications, insights, report titles and pages | wrong/unaccented official names | backend `analytics.region_name()`; frontend names read from `/regions` | "Rabat-Salé-Kenitra", "Béni Mellal-Khénifra" on pages and in new reports |
| 7 | Risk Map unusable below ~900 px: legend panel covered the layer panel and the map | no map visible on narrow screens | panels stack top/bottom | screenshot at ~400 px wide |
| 8 | Lens buttons had no accessible name when their label is hidden | screen readers announced "button" | `aria-label` + `title` | names read from the DOM |
| 9 | 404 page titled "Overview" | misleading tab title | "Page not found" | checked |
| 10 | Risk Map "temporal analysis" link was a plain `<a>` | full app reload | router `Link` | — |

Regression tests: `backend/tests/test_audit_fixes.py` (4 tests). Python suite: 63 passed. Frontend: 14 passed,
type-check and production build pass.

## 3. Simulated, incomplete or not connected — still open

These are **not** fixed and are stated so nobody mistakes them for working features.

* **Four empty database tables** — `meteorological_observations`, `satellite_observations`, `risk_results`,
  `geographic_features` are defined by the schema but no pipeline writes them and no route reads them. Results
  are served from versioned JSON/GeoTIFF artefacts; only regions, datasets, indicators, models, experiments,
  jobs, reports, users and audit logs live in PostgreSQL.
* **Fire susceptibility model** — not built; registered as `unavailable`. The fire page shows fire *weather*
  (Hot-Dry-Windy index) and *observed* FIRMS detections, not a fire-risk prediction.
* **Flood intelligence** — one case study (Lake Iriqui, Sept 2024). No national flood map.
* **Land degradation** — one study area (Middle Drâa oases).
* **Regional climate** — each region's monthly series is the mean of 4 sampled NASA POWER points
  (~0.5° reanalysis), not station data and not an area-weighted mean. The fire-weather percentile uses a
  ~13-month reference record.
* **Precipitation forecaster** — benchmark metrics only (skill +2.2 % MAE over climatology); the model is
  not saved and not served.
* **Synthetic data** — exists only for tests and `--mode demo`; every output then carries the `synthetic` badge.
* **Credentialed sources** — CDSE and FIRMS map-key connectors are listed but need credentials in `.env`;
  public FIRMS feeds and open STAC catalogues are used instead.
* **Signed-in UI actions** — verified at the API level only (see §1).
* **Phones** — below ~400 px the top bar overflows; the platform is designed for desktop analysts.
* **Not deployed** — Terraform never applied, Kubernetes manifests never applied to a cluster, Jenkins never
  run, SonarQube never run (no servers). They are validated statically only.
* **CI warnings** — GitHub reports that several actions still target Node.js 20; non-blocking today.

## 4. Re-running this audit

```bash
docker compose up -d --build                     # all 8 services must report healthy
docker compose exec worker python -m ai_engine.common.tracking sync-mlflow
pytest                                           # 63 tests
cd frontend && npm run lint && npx tsc -b && npx vitest run && npm run build
```
