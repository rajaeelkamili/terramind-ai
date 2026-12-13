// Typed contracts mirroring backend/app/schemas and the JSON artefacts served by the API.

export type Origin = 'observed' | 'derived' | 'model' | 'synthetic'
export type Modality = 'satellite' | 'meteorological' | 'geospatial' | 'historical'

export interface Health {
  status: 'ok' | 'degraded'
  version: string
  env: string
  data_mode: string
  checks: Record<string, any>
}

export interface User { id: number; email: string; full_name: string; role: 'viewer' | 'analyst' | 'admin'; is_active: boolean }
export interface Token { access_token: string; token_type: string; expires_in: number; user: User }

export interface Dataset {
  id: string; name: string; domain: string; origin: Origin; source: string; source_url: string; source_key: string | null
  format: string; license: string; acquired_at: string; observation_start: string | null; observation_end: string | null
  bbox: number[] | null; spatial_resolution: string; crs: string; files: string[]; parents: string[]
  processing: { name: string; params: Record<string, unknown>; at: string }[]; quality: Record<string, any>; status: string; notes: string
}

export interface DataSource {
  key: string; name: string; provider: string; homepage: string; license: string; auth: string
  credentials_configured: boolean; meta: Record<string, any>
}

export interface ProvenanceGraph { nodes: { id: string; name: string; kind: 'source' | 'dataset' | 'model' | 'output'; origin?: string | null }[]; edges: [string, string][] }

export interface Region { id: string; name: string; level: string; centroid_lon: number; centroid_lat: number; bbox: number[] }

export interface Legend { palette: [number, string][]; vmin: number; vmax: number; units: string; discrete: Record<string, string> | null }
export interface MapLayer {
  id: string; title: string; domain: string; kind: 'raster' | 'vector'; origin: Origin; category: string; description: string
  units: string; palette: string; vmin: number; vmax: number; bounds: number[] | null; period: string; source_datasets: string[]
  caveat: string; legend: Legend; image_url: string | null; discrete: Record<string, string> | null
}

export interface ClassMetrics {
  n: number; prevalence: number | null; threshold: number | null; precision: number | null; recall: number | null; f1: number | null
  roc_auc: number | null; pr_auc: number | null; brier: number | null; iou: number | null
}
export interface EvalSummary {
  pooled_oof: ClassMetrics
  fold_mean_std: Record<string, { mean: number; std: number }>
  folds: (ClassMetrics & { fold: number })[]
  calibration: { bins: { bin: number; mean_predicted: number; observed_frequency: number; count: number }[]; ece: number }
  modality_weights?: Record<string, number>
  modalities?: string[]
  note?: string
}
export interface FloodReport {
  area: string; origin: string; run_id: string; task: string; label_definition: string
  data: { valid_pixels: number; positive_pixels: number; prevalence: number; features: Record<string, string[]> }
  validation: Record<string, any>
  baselines: Record<string, EvalSummary>
  ablation: Record<string, { modalities: string[]; logistic_regression: EvalSummary; xgboost: EvalSummary }>
  fusion: Record<string, EvalSummary>
  explainability: { method: string; feature_importance: { feature: string; modality: string; mean_abs_shap: number }[]; modality_importance: Record<string, number> }
  limitations: string[]; runtime_s: number
  block_size_sensitivity?: { model: string; n_folds: number; results: Record<string, Record<string, { pr_auc: number | null; pr_auc_fold_std: number; roc_auc: number | null; f1: number | null; iou: number | null }>> }
}
export interface FloodArea {
  key: string; name: string; event: string; event_date: string; bbox: number[]; bounds_wgs84: number[]; origin: string
  resolution_m: number; steps: Record<string, string>; has_model: boolean; created_at: string; references: string[]
}
export interface FloodInspect {
  inside: boolean; lon?: number; lat?: number; origin?: string; pixel?: { row: number; col: number; size_m: number }
  observations?: Record<string, number | null>; inputs?: Record<string, Record<string, number | null>>; missing_inputs?: string[]
  model?: { model_version: string; run_id: string; in_sample_probability: number; out_of_fold_probability: number | null; base_logit: number
    top_contributions: { feature: string; modality: string; value: number | null; shap_logit: number }[]; note: string }
}

export interface SpiValue { value: number | null; month: string | null; class: string | null }
export interface DroughtRegion {
  latest_month: string; spi3: SpiValue; spi12: SpiValue; temp_anomaly_c: number | null; unreliable_months_fraction_spi3: number | null
  annual_precip_mm?: Record<string, number>
  series?: { month: string; precip_mm: number | null; spi3: number | null; spi12: number | null; t_anom: number | null }[]
}
export interface DroughtSummary { national_series: { month: string; spi12_mean: number | null; regions: number }[]; generated_at: string; origin: Origin; method: string; limitations: string[]; source_datasets: string[]; regions: Record<string, DroughtRegion> }

export interface FireRegion { hdw_last7_mean: number | null; hdw_percentile_in_record: number; record: { start: string; end: string; days: number }
  series?: { date: string; hdw: number | null; t_max: number | null; rh: number | null; wind: number | null }[] }
export interface FireSummary {
  generated_at: string; origin: Origin; method: string; limitations: string[]; source_datasets: string[]
  firms: { acquired_at: string | null; detections: number; by_region: Record<string, number>; by_sensor: Record<string, number>; by_day: Record<string, number>; frp_total_mw?: number; first?: string; last?: string }
  regions: Record<string, FireRegion>; susceptibility_model: { status: string; reason: string }
}

export interface ForecastBenchmark { task: string; split: Record<string, any>; metrics: Record<string, { n: number; mae: number; rmse: number; bias: number }>; mae_skill_vs_climatology: Record<string, number>; best_model: string; interpretation: string }

export interface LandSummary {
  key: string; generated_at: string; origin: Origin; area: { key: string; name: string; bbox: number[] }; bounds_wgs84: number[]; years: number[]; method: string
  area_km2: Record<string, number>; ndvi_mean_by_year_vegetated: Record<string, number | null>; bare_soil_median_ndvi_by_year: Record<string, number | null>; vci_mean_by_year_vegetated: Record<string, number | null>; interpretation_caveats: string[]
}

export interface ModelVersion {
  id: string; name: string; domain: string; version: string; maturity: string; task: string; algorithm: string; modalities: string[]
  features: string[]; training_datasets: string[]; metrics: Record<string, any>; artifact_path: string | null; run_id: string | null; limitations: string[]
  created_at: string; updated_at: string
}
export interface Experiment { run_id: string; experiment: string; name: string; status: string; params: Record<string, any>; metrics: Record<string, any>; tags: Record<string, any>; started_at: string; finished_at: string }

export interface Job { id: number; kind: string; params: Record<string, any>; status: string; progress: string; result: any; error: string | null; worker: string | null; created_at: string; started_at: string | null; finished_at: string | null }

export interface Insight { type: 'observation' | 'indicator' | 'model_estimate' | 'experiment'; domain: string; title: string; statement: string; evidence: any; source_datasets: string[]; caveat: string; severity: 'info' | 'warning' | 'critical'; region_id: string | null }
export interface Insights { generated_at: string; method: string; insights: Insight[]; unavailable: string[] }

export interface Report { id: number; title: string; scope: string; scope_id: string; content: any; created_at: string }

export interface SystemStatus {
  uptime_s: number; requests_total: number; server_errors_total: number; mean_latency_ms: number | null; jobs: Record<string, number>; jobs_mode: string
  recent_failed_jobs: { id: number; kind: string; error: string; finished_at: string }[]
  data_freshness: { id: string; name: string; acquired_at: string; age_hours: number; stale: boolean }[]; database: string; note: string
}
