# Scientific methodology and results

This document describes what each module computes, how it is validated, and the results actually
obtained in this build (13 December 2026; Sentinel-2 results recomputed on 16 December after a radiometric
correction, see §4). Numbers are copied from the run artefacts in `artifacts/`
(also served by the API). Nothing here is a forecast unless explicitly stated.

## 1. Flood module (priority)

### Case study
**Lake Iriqui basin**, Drâa-Tafilalet / Souss-Massa (bbox −6.85, 29.62, −6.15, 30.00). An extratropical
cyclone on 7–8 September 2024 brought exceptional rain to the north-western Sahara and refilled the
usually dry Lake Iriqui. Analysis grid: 100 m, UTM 29N (687 × 437 pixels).

### Task definition — what the model is and is not
*Event-conditioned flood susceptibility*: given pre-event and static information, estimate which pixels
became newly inundated during **this** event. It answers "where did/could this event inundate land", is
evaluated on spatially held-out land, and is **not** a forecast of a future flood.

### Labels (weak, observation-derived)
`flood_label = post-event water AND NOT pre-event water`, where water = Sentinel-2 L2A MNDWI > 0 after SCL
cloud masking. Post-event composite: 29 Sep – 12 Oct 2024 (16 scenes, 100 % coverage); pre-event:
June–August 2024 median (20 scenes, 100 % coverage). Post-event imagery is used **only** for labels,
never as model input. A Sentinel-1 RTC VV water mask (Lee filter + Otsu) is produced as an independent
cross-check, not as ground truth.

### Inputs by modality
| Modality | Features |
|---|---|
| satellite (pre-event) | Sentinel-2 bands red/NIR/SWIR1/SWIR2, NDVI, NDWI, MNDWI; Sentinel-1 VV (dB) |
| meteorological | NASA POWER event-month total and max daily precipitation (IDW of 0.5° cells); CHIRPS v3.0 event-month total (0.05°) |
| geospatial | Copernicus DEM elevation, slope, aspect (sin/cos), log flow accumulation, distance to drainage, height above drainage (approx.), depression depth, relative elevation (2 km); ESA WorldCover class fractions (constant classes are dropped automatically) |
| historical | Sentinel-2 surface-water frequency and maximum MNDWI in Jan–Apr of 2018–2023 (pre-event years only) |

### Validation design (leakage control)
* **Spatial block cross-validation**: 5 km × 5 km blocks, 5 folds, blocks assigned greedily so folds have
  similar numbers of positives. Every metric is computed on blocks the model never saw.
* Training on a class-rebalanced subsample (all positives + ≤ 4× negatives, ≤ 60 000 pixels); **test folds are never subsampled** (natural prevalence).
* Decision threshold = max-F1 on a natural-prevalence validation sample drawn from the training blocks (held out from fitting), never on the test fold.
* Metrics: pooled out-of-fold PR-AUC (primary — robust to the ~1 % prevalence), ROC-AUC, F1, precision,
  recall, IoU of the thresholded map, Brier score, reliability diagram and expected calibration error,
  plus mean ± SD across folds.
* Baselines: a no-training topographic rank heuristic (low HAND + flat), and logistic regression next to XGBoost for every ablation.

### Experiments
1. **Modality ablation** — satellite → +meteorological → +geospatial → full (+historical), plus geospatial-only and meteorological-only.
2. **Fusion strategies** on all modalities — early fusion (XGBoost on concatenated features), late fusion
   (per-modality XGBoost, mean of probabilities; and stacking with a logistic meta-learner trained on
   inner out-of-fold predictions), feature-level neural fusion (per-modality encoders → concatenated
   embedding → MLP) and attention fusion (per-modality encoders → softmax attention over modality
   embeddings; a modality that is missing for a pixel is masked out of the attention).
3. **Explainability** — TreeSHAP (XGBoost `pred_contribs`) for global importance by feature and modality, and per-pixel contributions in the inspection panel.

### Results
Run of 16 Dec 2026 (`artifacts/flood/iriqui_2024/report.json`, 1 035 s on CPU). 300 219 valid pixels, 8 622
newly inundated (86.2 km²); **prevalence 2.87 %**, so a random model has PR-AUC ≈ 0.029. All values are
pooled out-of-fold over 5 spatial folds with 5 km blocks; ± is the standard deviation of per-fold PR-AUC.
Re-running identical inputs in another environment moved the XGBoost PR-AUC by up to 0.008: smaller differences are noise.

**Baseline (no training)** — topographic heuristic: PR-AUC 0.291, ROC-AUC 0.944, IoU 0.05.

**Modality ablation**

| Modalities | LogReg PR-AUC | XGBoost PR-AUC | XGB ROC-AUC | XGB F1 | XGB IoU | XGB Brier | XGB ECE |
|---|---|---|---|---|---|---|---|
| satellite (pre-event) | 0.189 | 0.635 ± 0.17 | 0.979 | 0.607 | 0.436 | 0.0231 | 0.023 |
| + meteorological | 0.197 | 0.843 ± 0.23 | 0.991 | 0.764 | 0.618 | 0.0129 | 0.012 |
| + geospatial | 0.822 | **0.987 ± 0.02** | 0.999 | 0.944 | 0.895 | 0.0030 | 0.003 |
| full (+ historical) | 0.823 | 0.987 ± 0.03 | 0.999 | 0.942 | 0.890 | 0.0031 | 0.003 |
| geospatial only | 0.787 | 0.983 ± 0.02 | 0.999 | 0.926 | 0.862 | 0.0048 | 0.005 |
| meteorological only | 0.029 | 0.825 ± 0.24 | 0.978 | 0.736 | 0.582 | 0.0119 | 0.009 |

**Fusion strategies** (all four modalities)

| Strategy | PR-AUC | F1 | IoU | Brier | ECE |
|---|---|---|---|---|---|
| Early fusion (XGBoost, concatenated features) | **0.987 ± 0.03** | **0.942** | **0.890** | 0.0031 | 0.003 |
| Attention fusion (neural) | 0.949 ± 0.12 | 0.876 | 0.779 | 0.0065 | 0.006 |
| Late fusion, stacking | 0.939 ± 0.13 | 0.829 | 0.708 | 0.0066 | 0.005 |
| Feature-level fusion (neural) | 0.920 ± 0.12 | 0.874 | 0.776 | 0.0072 | 0.007 |
| Late fusion, mean of modality models | 0.927 ± 0.13 | 0.836 | 0.718 | 0.0117 | 0.049 |

Learned modality weights — attention: geospatial 0.42, satellite 0.32, meteorological 0.22, historical
0.04; stacking coefficients: meteorological 6.2, geospatial 4.9, satellite 1.9, historical 1.6.
Mean |SHAP| by modality (early fusion): geospatial 8.44, satellite 2.07, meteorological 1.25,
historical 0.43. Top features: depression depth, elevation, event precipitation (POWER), pre-event red,
relative elevation (2 km), historical maximum MNDWI.

**Spatial-validation sensitivity** (XGBoost, pooled PR-AUC as the held-out blocks grow)

| Modalities | 5 km | 10 km | 20 km |
|---|---|---|---|
| satellite | 0.635 | 0.597 | 0.489 |
| + meteorological | 0.843 | 0.784 | 0.687 |
| + geospatial | 0.987 | 0.977 | 0.962 |
| full | 0.987 | 0.980 | 0.960 |
| geospatial only | 0.983 | 0.968 | 0.976 |
| meteorological only | 0.825 | 0.787 | 0.704 |

With 20 km blocks the ~69 × 44 km area holds only a few blocks, so some folds contain almost no flooded
pixels; per-fold SD rises to 0.29–0.45 and only the pooled value is meaningful.

### Interpretation — what the experiment does and does not show
1. **Multimodal ≠ automatically better.** Adding geospatial features is decisive (0.64 → 0.99 PR-AUC);
   adding the historical modality to an already strong model changes nothing (0.987 → 0.987), and its
   SHAP and attention weights are small. Historical water frequency is uninformative here because Lake
   Iriqui was dry in the reference years and the label excludes pre-existing water.
2. **Simple early fusion beat every advanced fusion strategy** on this data. Attention fusion is second
   and gives interpretable weights, but it does not improve accuracy.
3. **Geomorphology dominates**: a closed basin filled. Topography alone (geospatial only, 0.98) explains
   almost all of the result, and holds up with 20 km blocks (0.976). The task is close to "which pixels
   lie in the depression" — easier than flood mapping on rivers or in cities.
4. **Meteorological features act partly as location proxies.** POWER (0.5°) and CHIRPS (0.05°) fields are
   smooth across the area; "meteorological only" reaching 0.83 means XGBoost learned where the rain cell was,
   not a physical rainfall-to-flood relation. That score drops to 0.70 with 20 km blocks, as does
   satellite-only (0.64 → 0.49), which confirms part of their score came from spatial proximity.
5. **Calibration** of the gradient-boosted models is good at natural prevalence (ECE ≤ 0.02, Brier
   ≤ 0.024); the mean-of-modality late fusion is the least calibrated (ECE 0.049).
6. **Weak labels**: S2 and S1 water maps agree only moderately (IoU 0.20; 86 vs 132 km²); radar
   overestimates water on dry sand and in radar shadow, so the optical label was chosen, and it is itself
   unverified. All scores measure agreement with a satellite-derived label, not with field truth.
7. **Generalisation is untested**: one event, one basin. These numbers must not be quoted as the
   accuracy of a Moroccan flood model.


## 2. Drought module

* **SPI-3 / SPI-12** (McKee et al., 1993; WMO-No. 1090): accumulated monthly precipitation per region,
  two-parameter gamma fit per calendar month on 1991–2020 with a probability-of-zero term; months whose
  reference distribution has > 60 % zeros are left undefined rather than reported.
* **Temperature anomaly** vs the 1991–2020 monthly climatology.
* Data: NASA POWER monthly precipitation/temperature at 4 sample points per region (≈ 0.5° reanalysis).
  The latest **complete** month is used; months still in progress are excluded.

Results (latest complete month: **October 2026**): SPI-3 is "severely dry" in Tanger-Tétouan-Al Hoceïma
(−1.83) and "moderately dry" in Rabat-Salé-Kénitra (−1.42); Drâa-Tafilalet is "moderately wet" (+1.14);
the other nine regions are near normal. SPI-12 is positive in most regions. Caveat: August–October is the
end of the dry season in northern Morocco, when 3-month totals are small and SPI-3 is sensitive to a
few millimetres; reanalysis precipitation at ~50 km also smooths local extremes.

### Precipitation forecasting benchmark
1-month-ahead monthly precipitation per region; temporal hold-out (train ≤ Dec 2023, test Jan 2024 – Oct
2026; n = 408 region-months).

| Model | MAE (mm) | RMSE (mm) | Bias (mm) | MAE skill vs climatology |
|---|---|---|---|---|
| Climatology (same calendar month) | 19.22 | 33.53 | +1.69 | 0 % |
| Seasonal naive (same month last year) | 21.06 | 43.40 | −6.48 | −9.5 % |
| Persistence (last month) | 21.86 | 41.17 | −0.65 | −13.7 % |
| XGBoost (lags + seasonality + region) | **18.81** | **32.39** | +2.18 | **+2.2 %** |

Interpretation: the machine-learning model is only marginally better than climatology (2 %); monthly
precipitation in Morocco has little month-to-month predictability from local lags. This is reported as an
experiment, not as a forecasting product.

## 3. Fire module

* **Observations**: NASA FIRMS VIIRS (NOAA-20, NOAA-21) and MODIS detections from the public 7-day feeds;
  202 detections in the 7 days to 13 Dec 2026 (VIIRS NOAA-20: 104, NOAA-21: 98), mostly Casablanca-Settat
  (71), Oriental (39) and Souss-Massa (23). Detections are thermal anomalies and include agricultural
  burning and industrial heat sources.
* **Fire weather**: Hot-Dry-Windy index proxy (Srock et al., 2018) = saturation vapour-pressure deficit at
  daily maximum temperature × 2 m wind speed from NASA POWER surface data (the original index uses the
  lowest 500 hPa of the atmosphere), with each region's last-7-day mean expressed as a percentile of its own record.
* **No fire-occurrence model is trained**: labels would require the FIRMS archive (`FIRMS_MAP_KEY`). The
  registry lists it as *unavailable* rather than showing an untrained model.

## 4. Land-degradation module

* Study area: middle Drâa valley oases around Zagora (bbox −5.95, 30.20, −5.65, 30.45), 100 m grid.
* Annual Sentinel-2 L2A median NDVI composites for the same spring window (1 Mar – 30 Apr), 2017–2025.
* Per-pixel Theil–Sen slope and Mann–Kendall test; a pixel is classed *decline* / *greening* when
  p < 0.05, |slope| ≥ 0.005 NDVI/yr and the early (first 3 yrs) and late (last 3 yrs) means agree in direction.
* Trends are assessed only on pixels vegetated at least once (max NDVI > 0.2). The other pixels
  serve as a control: their median NDVI stays between 0.071 and 0.084 over the nine years, without drift.
* **Correction of 16 December 2026.** Earlier results subtracted the Sentinel-2 radiometric offset twice for every
  year except 2017 (Earth Search has already removed it but still declares it). This inflated NDVI from 2018 on:
  it hid declines, created greening and made bare desert drift from 0.079 to 0.136. The superseded figures were
  197.9 km² vegetated, 17.4 km² decline and 32.9 km² greening.

Results: 125.6 km² of the 846.5 km² study area were vegetated at least once; **60.1 km²** show a
significant NDVI decline and **4.5 km²** significant greening. VCI over vegetated pixels was lowest in
2024 (15.0) and 2022 (23.2) and highest in 2017 (67.4). The decline area depends on the first year: 2017 has a
single acquisition date (10 March) and an older processing baseline (00.01); without it, 39.4 km² decline and
2.9 km² green up. With nine annual points the tests have low power and
ignore serial correlation; a decline is a screening signal (drought years, fallowing, bayoud disease, fire
in palm groves, urban growth all produce it), **not a diagnosis of desertification**.

## 5. What is not claimed

* No flood, drought, fire or degradation **forecast** is produced; no real-time alerting is offered.
* Results from one flood event in one basin do not establish transfer to other basins or events.
* No ground-truth (field or manual) labels were available; all flood labels are satellite-derived.
* The U-Net segmentation module foreseen for imagery was not built: with one event and weak labels,
  pixel-wise gradient boosting with spatial CV was the defensible choice in this build.

## References

McKee, T. B., Doesken, N. J., Kleist, J. (1993). The relationship of drought frequency and duration to time
scales. 8th Conf. Applied Climatology. · WMO (2012). Standardized Precipitation Index User Guide, WMO-No. 1090. ·
Kogan, F. N. (1995). Application of vegetation index and brightness temperature for drought detection. ·
Srock, A. F. et al. (2018). The Hot-Dry-Windy Index. Atmosphere 9(7), 279. · Xu, H. (2006). Modification of
normalised difference water index (MNDWI). IJRS 27(14). · Sen, P. K. (1968); Mann (1945); Kendall (1975). ·
Lundberg, S. M. et al. (2020). From local explanations to global understanding with explainable AI for trees. ·
Roberts, D. R. et al. (2017). Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure. Ecography 40.
