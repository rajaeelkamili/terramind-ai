// « PISÉ » tokens for code that cannot read CSS variables (charts, MapLibre paints, colour ramps).
// Mirrors src/styles/tokens.css; the backend raster palettes (backend/app/services/layers.py) use the same stops.

export const ground = { plaster: '#FDF8F0', plasterHi: '#FFFDF9', sand: '#F3EAD9', rule: '#E6DCCB', rule2: '#CFC2AB' } as const
export const ink = { 1: '#231D1A', 2: '#4F4741', 3: '#625850' } as const

export type Hazard = 'flood' | 'fire' | 'drought' | 'land'
/** One colour per hazard: `mark` for lines/points/text, `wash` for surfaces. */
export const hazard: Record<Hazard, { mark: string; wash: string }> = {
  flood: { mark: '#1B5A74', wash: '#BFE6F5' },
  fire: { mark: '#9C3519', wash: '#FFD0BC' },
  drought: { mark: '#6F4E00', wash: '#FFE08A' },
  land: { mark: '#356024', wash: '#C9EEB9' },
}
export const ai = { mark: '#463BA8', wash: '#DFD9FF' } as const

const even = (cs: string[]): [number, string][] => cs.map((c, i) => [i / (cs.length - 1), c])
export const scales = {
  /** SPI, −2 (dry) … +2 (wet) */
  spi: even(['#8B3A12', '#E0863A', '#FFD98A', '#FDF8F0', '#BFE6F5', '#4FB3DA', '#1B5A74']),
  /** NDVI, bare → dense */
  ndvi: even(['#F2EEE8', '#E2E2B9', '#C1D09A', '#8FAE6E', '#5E8547', '#3B5A2A']),
  /** temperature anomaly, cold → warm */
  tAnom: even(['#1B5A74', '#9FD3E8', '#FDF8F0', '#FFB394', '#9C3519']),
  /** fire density / percentile, low → high */
  fire: even(['#FFE3B0', '#FF8A5B', '#9C3519']),
  /** NDVI trend, decline → stable → greening */
  trend: even(['#8B4A1C', '#DDB08F', '#E9E2D6', '#B5C99A', '#4F6B35']),
}

/** Descriptive classes — earth tones, never alarm colours (mirrors --critical … --unknown). */
export const riskClass = { critical: '#8F3520', high: '#A8442A', moderate: '#7E5B0C', low: '#6A6158', unknown: '#A89E90' } as const

/** the command-post map: a night survey (land, sea, masked neighbours, edges) */
export const nightMap = { sea: '#0F141C', land: '#1B222D', mask: '#121821', edge: '#E9E3D9', grid: '#E9E3D9', line: '#D9D2C6' }
