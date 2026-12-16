# Datasets and data sources

All data below were **actually downloaded** by the pipelines in this repository (December 2026). Each
download is recorded in `data/catalog.json` (also browsable in the *Data Sources* page) with source URL,
licence, acquisition time, observation window, resolution, CRS, quality checks and processing steps.

## Ingested datasets

| Dataset id | Content | Source | Resolution | Observation window | Origin |
|---|---|---|---|---|---|
| `shared.regions.adm1` | 12 administrative regions of Morocco (incl. southern provinces) | geoBoundaries gbOpen (ODbL) | vector, simplified | 2017 | observed |
| `shared.climate.monthly` | monthly precipitation, temperature, humidity, wind per region (mean of 4 sample points) | NASA POWER (MERRA-2 / CERES) | 0.5° × 0.625° | 1991-01 → 2026-11 | observed (reanalysis) |
| `shared.climate.daily` | daily T max, RH, wind, precipitation per region | NASA POWER | 0.5° × 0.625° | last ~13 months | observed (reanalysis) |
| `fire.firms.recent` | active-fire detections, last 7 days | NASA LANCE FIRMS public feeds (VIIRS NOAA-20/21, S-NPP, MODIS) | 375 m / 1 km | rolling 7 days | observed |
| `flood.iriqui_2024.post_water` | post-event water mask (MNDWI > 0) | Sentinel-2 L2A (Earth Search) | 100 m | Sept–Oct 2024 | derived |
| `flood.iriqui_2024.pre_s2` | pre-event median composite (bands, NDVI, NDWI, MNDWI) | Sentinel-2 L2A | 100 m | June–Aug 2024 | derived |
| `flood.iriqui_2024.s1_water` | SAR water mask (VV, Lee filter, Otsu) | Sentinel-1 RTC (Planetary Computer) | 100 m | late Sept 2024 | derived |
| `flood.iriqui_2024.terrain` | elevation, slope, aspect, flow accumulation, HAND approximation, depressions | Copernicus DEM GLO-30 | 100 m | 2011–2015 | derived |
| `flood.iriqui_2024.worldcover` | land-cover fractions | ESA WorldCover 2021 (CC BY 4.0) | 100 m (from 10 m) | 2021 | observed |
| `flood.iriqui_2024.chirps` | event-month precipitation | CHIRPS v3.0 (UCSB CHC) | 0.05° | Sept 2024 | observed (satellite–station blend) |
| `flood.iriqui_2024.power` | event rainfall total and daily max | NASA POWER | 0.5° (IDW to grid) | Sept 2024 | observed (reanalysis) |
| `flood.iriqui_2024.historical` | historical water frequency and max MNDWI, pre-event years | Sentinel-2 L2A annual composites | 100 m | Jan–Apr 2018–2023 | derived |
| `land.draa_zagora.ndvi_annual` | spring NDVI median composites | Sentinel-2 L2A | 100 m | 2017–2025 (Mar–Apr) | derived |

## Connectors

| Connector | Auth | Status in this build |
|---|---|---|
| NASA POWER | none | used |
| Earth Search STAC (AWS Open Data) | none | used (Sentinel-2 L2A COGs, Copernicus DEM) |
| Microsoft Planetary Computer STAC | none (anonymous SAS token) | used (Sentinel-1 RTC, WorldCover) |
| NASA FIRMS | public feeds: none; archive: `FIRMS_MAP_KEY` | 7-day feeds used; archive needs a key |
| geoBoundaries | none | used |
| CHIRPS (UCSB CHC) | none | used (v3.0 — the v2.0 monthly GeoTIFFs are no longer served) |
| Copernicus Data Space Ecosystem | `CDSE_USERNAME` / `CDSE_PASSWORD` | implemented, not exercised (no credentials) |
| Morocco GeoHub | none | implemented for operator-selected layer imports; no layer imported yet |

### Getting credentials (optional)

* **FIRMS MAP_KEY** – request at <https://firms.modaps.eosdis.nasa.gov/api/map_key/>; set `FIRMS_MAP_KEY` in `.env`.
* **Copernicus Data Space** – free account at <https://dataspace.copernicus.eu/>; set `CDSE_USERNAME`, `CDSE_PASSWORD`.

Credentials are read from the environment only and never written to the catalog, logs or API responses.

## Preprocessing

* CRS validation and reprojection to a per-study-area UTM grid (`EPSG:326xx`); all layers aligned to one `GridSpec`.
* Sentinel-2: SCL cloud/shadow/snow mask (classes 0, 1, 3, 8, 9, 10), scale from STAC `raster:bands`;
  the baseline ≥ 04.00 offset (−0.1) is applied only if the pixels still carry it — Earth Search declares it but
  has already removed it, Planetary Computer keeps it — and an undecidable scene stops the run
  (`data_engineering/preprocessing/radiometry.py`); reflectance clamped to ≥ 1e-4 before index computation,
  coverage-driven compositing (scenes added until ≥ 95 % of the grid is observed).
* Sentinel-1 RTC: linear → dB, Lee speckle filter, Otsu threshold for water.
* DEM: depression filling (priority flood), D8 flow accumulation, Euclidean HAND approximation.
* Resampling: averages for continuous variables, mode for categorical (land cover), bilinear for coarse climate grids.
* Outputs written as Cloud-Optimized GeoTIFFs (DEFLATE, internal tiles, overviews) with provenance tags.

## Synthetic data

`ai_engine/common/synthetic.py` generates a **synthetic** flood stack for tests, CI and demo mode
(`python scripts/bootstrap.py --mode demo`). It is written to `data/flood/synthetic_demo`, its manifest
has `"origin": "synthetic"`, and every API response, map layer, report and model entry derived from it is
labelled *synthetic*. It is never mixed into real analyses.
