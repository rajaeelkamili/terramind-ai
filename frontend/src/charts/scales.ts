// Shared colour scales — the map, legends, heatmaps and charts all read from here (values from theme/tokens.ts),
// and the backend raster palettes (backend/app/services/layers.py) use the same stops: one value, one colour.
import { riskClass, scales } from '../theme/tokens'

/** SPI / anomalies: dry (burnt earth) ↔ plaster ↔ wet (oued blue). */
export const DIVERGING_RAMP = scales.spi
/** Temperature anomaly: cold ↔ plaster ↔ warm. */
export const T_ANOM_RAMP = scales.tAnom
/** Fire-weather percentile. */
export const HEAT_RAMP = scales.fire
/** Fire density. */
export const FIRE_RAMP = scales.fire
/** NDVI trend: decline ↔ stable ↔ greening. */
export const TREND_RAMP = scales.trend
export const NDVI_RAMP = scales.ndvi
/** Descriptive classes — earth tones, never alert red or OK green. */
export const RISK = riskClass

export function rampColor(ramp: readonly (readonly [number, string])[], t: number) {
  const x = Math.max(0, Math.min(1, t))
  for (let i = 1; i < ramp.length; i++) {
    if (x <= ramp[i][0]) {
      const [p0, c0] = ramp[i - 1], [p1, c1] = ramp[i]
      const k = (x - p0) / (p1 - p0 || 1)
      const a = [1, 3, 5].map((j) => Number.parseInt(c0.slice(j, j + 2), 16)), b = [1, 3, 5].map((j) => Number.parseInt(c1.slice(j, j + 2), 16))
      return `#${a.map((v, j) => Math.round(v + (b[j] - v) * k).toString(16).padStart(2, '0')).join('')}`
    }
  }
  return ramp[ramp.length - 1][1]
}

/** SPI on a fixed −2..+2 domain (WMO "severely dry" .. "very wet"). */
export const spiColor = (v: number) => rampColor(DIVERGING_RAMP, (v + 2) / 4)
/** Temperature anomaly on −2..+2 °C. */
export const tAnomColor = (v: number) => rampColor(T_ANOM_RAMP, (v + 2) / 4)

/** SPI chart bands: dry (−1), severe (−1.5), extreme (−2) and wet (+1) thresholds */
export const DRY_WET = [
  { from: -10, to: -2, color: 'var(--drought-a34)', label: 'extremely dry' },
  { from: -2, to: -1.5, color: 'var(--drought-a24)' },
  { from: -1.5, to: -1, color: 'var(--drought-a14)' },
  { from: 1, to: 10, color: 'var(--flood-a14)' },
]
