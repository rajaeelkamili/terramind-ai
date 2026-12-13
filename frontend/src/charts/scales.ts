// Shared colour scales. Diverging = two hues + neutral grey midpoint (dry ↔ wet); heat = one hue, dark → light
// on the dark surface, for 0–100 percentiles. The map, legends and heatmaps all read from here.
export const DIVERGING_RAMP: [number, string][] = [[0, '#c8743a'], [0.25, '#8a5a3c'], [0.5, '#3b4757'], [0.75, '#2a6db0'], [1, '#338ced']]
export const HEAT_RAMP: [number, string][] = [[0, '#2a1d17'], [0.35, '#7a3a1c'], [0.7, '#d0621f'], [1, '#ffb27a']]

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
