// A complete, invented API: every analysis has run. No value here is an environmental measurement.
import { FIXTURES } from './app'

export const BOX = [-7, 30.5, -6.5, 31]
const layer = (id: string, title: string, over = {}) => ({
  id, title, domain: 'flood', kind: 'raster', origin: 'derived', category: 'observation', description: 'Test area', units: 'u', palette: '', vmin: 0, vmax: 1,
  bounds: BOX, period: '2001', source_datasets: ['d1'], caveat: '', image_url: `/${id}.png`, discrete: null,
  legend: { palette: [[0, '#000000'], [1, '#ffffff']], vmin: 0, vmax: 1, units: 'u', discrete: null }, ...over,
})
export const LAYERS = [
  layer('flood.demo.flood_label', 'Test water', { legend: { palette: [[0, '#000000'], [1, '#ffffff']], vmin: 0, vmax: 1, units: '', discrete: { 0: 'dry', 1: 'wet' } } }),
  layer('flood.demo.pre_ndvi', 'Test greenness', { category: 'input' }),
  layer('flood.demo.susceptibility', 'Test susceptibility', { category: 'susceptibility', origin: 'model' }),
  layer('land.oasis.ndvi_slope', 'Oasis — slope', { domain: 'land_degradation' }),
  layer('land.oasis.trend_class', 'Oasis — trend', { domain: 'land_degradation', caveat: 'Test caveat' }),
  layer('shared.regions', 'Test regions', { domain: 'shared', kind: 'vector', bounds: null, image_url: null }),
  layer('fire.firms', 'Test hotspots', { domain: 'fire', kind: 'vector', origin: 'observed', bounds: null, image_url: null }),
  layer('drought.spi3', 'Test SPI', { domain: 'drought', kind: 'vector', bounds: null, image_url: null }),
]
export const area = { key: 'demo', name: 'Test basin', event: 'Test event', event_date: '2001-03-01', bbox: BOX, bounds_wgs84: BOX, origin: 'real', resolution_m: 20, steps: {}, has_model: true, created_at: '2001-03-01', references: [] }

const metrics = (pr_auc: number, brier = 0.1) => ({ n: 1000, prevalence: 0.05, threshold: 0.5, precision: 0.4, recall: 0.6, f1: 0.48, roc_auc: 0.8, pr_auc, brier, iou: 0.3 })
const evaluation = (pr_auc: number, over = {}) => ({
  pooled_oof: metrics(pr_auc), fold_mean_std: { pr_auc: { mean: pr_auc, std: 0.02 } }, folds: [{ fold: 1, ...metrics(pr_auc) }, { fold: 2, ...metrics(pr_auc) }],
  calibration: { ece: 0.123, bins: [{ bin: 0, mean_predicted: 0.1, observed_frequency: 0.05, count: 900 }, { bin: 1, mean_predicted: 0.9, observed_frequency: 0.6, count: 1234 }] },
  modalities: ['satellite', 'geospatial'], ...over,
})
export const floodReport = {
  area: 'demo', origin: 'real', run_id: 'run-test', task: 'test', label_definition: 'Test label', limitations: ['Test limitation'], runtime_s: 1,
  data: { valid_pixels: 1000, positive_pixels: 50, prevalence: 0.05, features: { satellite: ['f_ndvi'], geospatial: ['f_slope'] } },
  validation: { scheme: 'Test blocks', block_km: 5, n_folds: 2, threshold: 'train folds' },
  baselines: { topographic_heuristic: evaluation(0.11) },
  ablation: {
    satellite: { modalities: ['satellite'], logistic_regression: evaluation(0.21), xgboost: evaluation(0.31) },
    'geospatial only': { modalities: ['geospatial'], logistic_regression: evaluation(0.22), xgboost: evaluation(0.32) },
  },
  fusion: { 'early (XGBoost)': evaluation(0.412), 'late (stacking)': evaluation(0.35, { modality_weights: { satellite: 1.25, geospatial: 0.5 } }), 'attention (torch)': evaluation(0.3, { modality_weights: { satellite: 0.75 } }) },
  explainability: { method: 'Test SHAP', feature_importance: [{ feature: 'f_slope', modality: 'geospatial', mean_abs_shap: 0.3 }, { feature: 'f_ndvi', modality: 'satellite', mean_abs_shap: 0.1 }], modality_importance: { satellite: 0.1, geospatial: 0.3 } },
  block_size_sensitivity: { model: 'Test model', n_folds: 2, results: {
    '5 km': { satellite: { pr_auc: 0.4, pr_auc_fold_std: 0.01, roc_auc: 0.8, f1: 0.4, iou: 0.3 }, other: { pr_auc: null, pr_auc_fold_std: 0, roc_auc: null, f1: null, iou: null } },
    '10 km': { satellite: { pr_auc: 0.275, pr_auc_fold_std: 0.01, roc_auc: 0.8, f1: 0.4, iou: 0.3 } },
  } },
}
export const manifest = {
  bounds_wgs84: BOX, area: { references: ['Test reference'] }, grid: { width: 10, height: 20, transform: [20], crs: 'EPSG:32629' },
  steps: {
    post_event_water: { status: 'ok', seconds: 3, water_area_km2: 41.5, coverage: 0.9, dates: ['2001-03-05'] },
    pre_event_satellite: { status: 'ok', scenes_read: 4 }, sentinel1: { status: 'ok', post: { dates: ['2001-03-06'], otsu_threshold_db: -17.25 } },
    cross_sensor_agreement: { status: 'ok', s1_water_km2: 39.5, iou_s2_vs_s1: 0.81 }, meteorology: { status: 'failed', error: 'Test failure' },
  },
}
export const pixel = {
  inside: true, lon: -6.7, lat: 30.7, pixel: { row: 1, col: 1, size_m: 20 }, missing_inputs: ['f_ndvi'],
  observations: { post_event_water: 1, pre_event_water: 0, newly_inundated: 1, post_event_sar_water: null },
  model: { model_version: 'test-1', run_id: 'run-test', in_sample_probability: 0.9, out_of_fold_probability: 0.654, base_logit: 0, note: 'Test note',
    top_contributions: [{ feature: 'f_slope', modality: 'geospatial', value: 1, shap_logit: 1.5 }, { feature: 'f_ndvi', modality: 'satellite', value: null, shap_logit: -0.75 }] },
}

const spi = (value: number | null, cls: string | null = 'test class') => ({ value, month: '2003-12', class: cls })
const months = [2001, 2002, 2003].flatMap((y) => Array.from({ length: 12 }, (_, m) => `${y}-${String(m + 1).padStart(2, '0')}`))
const series = months.map((month, i) => ({ month, precip_mm: i, spi3: i === 5 ? null : (i % 5) - 2, spi12: i < 11 ? null : (i % 3) - 1, t_anom: 0.1 }))
const drought = (v: number, arid = 0) => ({ latest_month: '2003-12', spi3: spi(v), spi12: spi(v / 2), temp_anomaly_c: 1.25, unreliable_months_fraction_spi3: arid, annual_precip_mm: { 2001: 10, 2002: 20 }, series })
const fire = (pct: number) => ({ hdw_last7_mean: 12.5, hdw_percentile_in_record: pct, record: { start: '2001-01-01', end: '2003-12-31', days: 1000 }, series: months.map((m, i) => ({ date: `${m}-01`, hdw: i, t_max: 1, rh: 1, wind: 1 })) })
const hotspot = (lon: number, lat: number, region_id: string | null, at: string, over = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { region_id, frp: 7.5, acq_datetime: at, acq_date: at.slice(0, 10), daynight: 'D', ...over } })

export const FULL: Record<string, unknown> = {
  ...FIXTURES,
  '/maps/layers': LAYERS, '/flood/areas': [area, { ...area, key: 'second', name: 'Second basin', has_model: false }],
  '/flood/demo/report': floodReport, '/flood/demo/manifest': manifest, '/flood/demo/inspect': pixel,
  '/drought/summary': {
    generated_at: '2004-01-05', origin: 'derived', method: 'Test drought method', limitations: ['Test drought limit'], source_datasets: ['d1'],
    national_series: months.map((month, i) => ({ month, spi12_mean: i < 11 ? null : (i % 3) - 1, regions: 2 })), regions: { alpha: drought(-1.52, 0.5), beta: drought(0.75) },
  },
  '/drought/regions/alpha': drought(-1.52, 0.5), '/drought/regions/beta': drought(0.75),
  '/drought/indicator-map': (p: string) => ({ month: /month=([\d-]+)/.exec(p)?.[1] ?? months.at(-1), values: { alpha: -1.52, beta: 0.75 }, available_months: months }),
  '/drought/forecast-benchmark': {
    task: 'Test forecast task', split: {}, best_model: 'method A', interpretation: 'Test interpretation', mae_skill_vs_climatology: { 'method A': 0.125, 'method B': 0 },
    metrics: { 'method B': { n: 10, mae: 9, rmse: 12, bias: 1 }, 'method A': { n: 10, mae: 7.5, rmse: 10, bias: -1 } },
  },
  '/fire/summary': {
    generated_at: '2004-01-05', origin: 'derived', method: 'Test fire method', limitations: ['Test fire limit'], source_datasets: ['d2'],
    firms: { acquired_at: '2004-01-05T06:30:00Z', detections: 3, by_region: { alpha: 2 }, by_sensor: { TEST: 3 }, by_day: { '2004-01-03': 1, '2004-01-04': 2 }, frp_total_mw: 22 },
    regions: { alpha: fire(35), beta: fire(91) }, susceptibility_model: { status: 'none', reason: 'Test reason' },
  },
  '/fire/regions/alpha/weather': fire(35), '/fire/regions/beta/weather': fire(91),
  '/fire/detections': { type: 'FeatureCollection', acquired_at: '2004-01-05T06:30:00Z', features: [
    hotspot(-7, 31, 'alpha', '2004-01-03T10:15:00Z'), hotspot(-7.01, 31.01, 'alpha', '2004-01-04T23:45:00Z', { daynight: 'N' }), hotspot(-5, 33, null, '2004-01-04T01:00:00Z', { frp: null }),
  ] },
  '/land-degradation/areas': [{
    key: 'oasis', generated_at: '2004-01-05', origin: 'derived', area: { key: 'oasis', name: 'Test oasis', bbox: BOX }, bounds_wgs84: BOX, years: [2001, 2002, 2003], method: 'Test land method',
    area_km2: { study_area: 1200, analysed_vegetated: 150.5, persistent_decline: 12.5, greening: 8.25 }, interpretation_caveats: ['Test land caveat'],
    ndvi_mean_by_year_vegetated: { 2001: 0.2, 2002: 0.3 }, bare_soil_median_ndvi_by_year: { 2001: 0.05 }, vci_mean_by_year_vegetated: { 2001: 40, 2002: 60 },
  }],
  '/datasets': [
    { id: 'd2', name: 'Second set', domain: 'fire', origin: 'derived', source: 'Test source', source_url: '', source_key: null, format: 'csv', license: 'Test licence', acquired_at: '2004-01-05T00:00:00Z', observation_start: null, observation_end: null, bbox: null, spatial_resolution: '1 km', crs: 'EPSG:4326', files: [], parents: ['d1'], processing: [{ name: 'test step', params: { a: 1 }, at: '' }], quality: { checked: true }, status: 'ok', notes: 'Test notes' },
    { id: 'd1', name: 'First set', domain: 'drought', origin: 'observed', source: 'Test source', source_url: 'https://example.test', source_key: null, format: 'tif', license: 'Test licence', acquired_at: '2004-01-05T00:00:00Z', observation_start: '2001-01-01', observation_end: '2003-12-31', bbox: BOX, spatial_resolution: '1 km', crs: 'EPSG:4326', files: Array.from({ length: 8 }, (_, i) => `f${i}.tif`), parents: [], processing: [], quality: {}, status: 'ok', notes: '' },
  ],
  '/datasets/d2/provenance': { nodes: [{ id: 'src', name: 'Origin service', kind: 'source' }, { id: 'd1', name: 'Parent node', kind: 'dataset', origin: 'observed' }, { id: 'd2', name: 'Focus node', kind: 'dataset', origin: 'derived' }], edges: [['src', 'd1'], ['d1', 'd2']] },
  '/datasets/sources': [
    { key: 'a', name: 'Open service', provider: 'P', homepage: 'https://example.test', license: 'L', auth: 'none', credentials_configured: true, meta: { description: 'Test description', notes: 'Test connector note' } },
    { key: 'b', name: 'Closed service', provider: 'P', homepage: 'https://example.test', license: 'L', auth: 'api_key', credentials_configured: false, meta: { description: 'Test description' } },
  ],
}

export const analyst = { id: 1, email: 'analyst@example.test', full_name: 'Test Analyst', role: 'analyst', is_active: true }
