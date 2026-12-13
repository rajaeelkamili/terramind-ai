# User guide

## Reading the platform

Every number carries an **origin badge**:

| Badge | Meaning |
|---|---|
| **observed** | a measurement or detection from an external source (satellite detection, reanalysis/station-based product) |
| **derived** | computed from observations by a documented method (water masks, NDVI, SPI, trends) |
| **model** | output of a trained model, with its validation shown alongside |
| **synthetic** | generated test/demo data — never a real observation |

Important distinctions the interface keeps apart:

* *Flood susceptibility* (model) ≠ *flood forecast*; *observed inundation* (satellite) ≠ *prediction*.
* *FIRMS detections* are thermal anomalies at satellite overpass — they include agricultural burning and industrial heat, not only wildfires. Fire weather is not a fire prediction.
* *SPI* measures how unusual precipitation was; it is not a drought-impact assessment.
* A *declining NDVI trend* is a screening signal, not a diagnosis of desertification.

## Modules

| Module | What you can do |
|---|---|
| **Overview** | national picture: SPI-3 by region, FIRMS detections, flood study area, insights, data freshness |
| **Global Risk Map** | toggle raster and vector layers, opacity, basemap, cross-fade comparison, month slider for SPI/temperature anomalies, click anywhere to read values from every active layer |
| **Flood Intelligence** | the Lake Iriqui (Sept 2024) case study: optical and radar observations, out-of-fold susceptibility map with pixel inspection (inputs by modality, missing inputs, SHAP contributions), the multimodal ablation and fusion experiments, calibration, fold-level metrics, pipeline status and limitations |
| **Fire Intelligence** | 7-day FIRMS map and attributes, detections per day, Hot-Dry-Windy fire-weather history per region |
| **Drought Intelligence** | regional SPI-3/SPI-12 map and ranking, region history, precipitation forecasting benchmark |
| **Land Degradation** | NDVI trend class / Theil–Sen slope maps for the Drâa oases, NDVI and VCI by year, bare-soil drift check |
| **Satellite Explorer** | side-by-side or cross-fade comparison of any two processed raster products, acquisition metadata |
| **Temporal Analysis** | per-region precipitation, SPI, temperature anomaly, annual totals and daily fire weather (`/temporal?region=<id>`) |
| **AI Insights** | deterministic statements with their evidence and sources; list of what cannot be stated |
| **Data Sources** | connectors (with credential status), the dataset catalog and each dataset's provenance chain |
| **Model Laboratory** | model registry with maturity levels, fusion study summary, job submission, experiment runs |
| **Reports** | generate printable region or flood-area reports; follow background jobs |
| **System Monitoring** | API/database/worker health, data freshness, audit log (admin) |
| **Settings** | sign in, language, data mode, API access |

Keyboard: `Ctrl + K` opens global search (regions, layers, datasets, modules).

## Roles

Anyone can browse. Analysts can start jobs (ingestion, experiments) and create reports; admins can also
create users and read the audit log. The first admin comes from `TM_ADMIN_EMAIL`/`TM_ADMIN_PASSWORD`.

## Demo mode

`python scripts/bootstrap.py --mode demo` generates a synthetic flood basin and trains the models on it
so the interface can be explored offline. All of it is marked **synthetic**; it says nothing about Morocco.
