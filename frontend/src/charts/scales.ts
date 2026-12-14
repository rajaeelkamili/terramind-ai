// Shared colour scales — the map, legends, heatmaps and charts all read from here, and the backend raster palettes
// (backend/app/services/layers.py) use the same stops, so one value has one colour everywhere.
// Diverging = two hues + a neutral grey midpoint readable on both parchment and the obsidian map:
//   terracotta (dry / decline) ↔ grey ↔ mineral teal (wet).
// Heat = one hue (terracotta), dark → light, for 0–100 percentiles drawn on the dark map.
export const DIVERGING_RAMP: [number, string][] = [[0, '#9e3d2b'], [0.25, '#d0845e'], [0.5, '#a9aaa2'], [0.75, '#5fa197'], [1, '#1f6b62']]
export const HEAT_RAMP: [number, string][] = [[0, '#3b2620'], [0.35, '#7e3b26'], [0.7, '#c66b4e'], [1, '#f0b69a']]
/** NDVI trend: clay (decline) ↔ grey ↔ forest (greening). */
export const TREND_RAMP: [number, string][] = [[0, '#9a4a2c'], [0.5, '#a9aaa2'], [1, '#2f6b4f']]
/** Risk classes, identical in maps, charts and legends. */
export const RISK = { critical: '#b84b42', high: '#d77b48', moderate: '#d6ae55', low: '#6c9b78', unknown: '#8c928d' } as const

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
