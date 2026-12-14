// Shared colour scales — the map, legends, heatmaps and charts all read from here, and the backend raster palettes
// (backend/app/services/layers.py) use the same stops, so one value has one colour everywhere.
// Diverging = two hues + a neutral basalt-grey midpoint, tuned for the basalt map:
//   infrared clay (dry / decline) ↔ grey ↔ glacial cyan (wet).
// Heat = one hue (infrared), dark → light, for 0–100 percentiles drawn on the dark map.
export const DIVERGING_RAMP: [number, string][] = [[0, '#d8613c'], [0.25, '#e9a07a'], [0.5, '#7e8079'], [0.75, '#7cc7c9'], [1, '#2fa4b5']]
export const HEAT_RAMP: [number, string][] = [[0, '#3a1a12'], [0.35, '#8c2f1c'], [0.7, '#e2643a'], [1, '#ffc89e']]
/** NDVI trend: iron clay (decline) ↔ grey ↔ vegetation green (greening). */
export const TREND_RAMP: [number, string][] = [[0, '#d06a3e'], [0.5, '#7e8079'], [1, '#7dbf6a']]
/** Risk classes, identical in maps, charts and legends. */
export const RISK = { critical: '#e5484d', high: '#f08a3b', moderate: '#e3c24c', low: '#78c08e', unknown: '#7c7f78' } as const

export function rampColor(ramp: [number, string][], t: number) {
  const x = Math.max(0, Math.min(1, t))
  for (let i = 1; i < ramp.length; i++) {
    if (x <= ramp[i][0]) {
      const [p0, c0] = ramp[i - 1], [p1, c1] = ramp[i]
      const k = (x - p0) / (p1 - p0 || 1)
      const a = [1, 3, 5].map((j) => parseInt(c0.slice(j, j + 2), 16)), b = [1, 3, 5].map((j) => parseInt(c1.slice(j, j + 2), 16))
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`
    }
  }
  return ramp[ramp.length - 1][1]
}

/** SPI / anomaly on a fixed −2..+2 domain (WMO "severely dry" .. "very wet"). */
export const spiColor = (v: number) => rampColor(DIVERGING_RAMP, (v + 2) / 4)
