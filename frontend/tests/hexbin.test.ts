import { describe, expect, it } from 'vitest'
import { hexBins } from '../src/maps/hexbin'

const pt = (lon: number, lat: number, frp?: number): GeoJSON.Feature => ({ type: 'Feature', properties: frp === undefined ? {} : { frp }, geometry: { type: 'Point', coordinates: [lon, lat] } })
const fc = (fs: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: fs })

describe('hexBins', () => {
  it('keeps every detection: the counts add up to the number of points', () => {
    const pts = Array.from({ length: 200 }, (_, i) => pt(-13 + (i * 0.37) % 12, 21 + (i * 0.53) % 15, i % 7))
    const bins = hexBins(fc(pts), 25)
    expect(bins.features.reduce((s, f) => s + f.properties.count, 0)).toBe(200)
  })
  it('puts nearby points in one cell and sums their FRP', () => {
    const bins = hexBins(fc([pt(-7.6, 33.5, 1.5), pt(-7.601, 33.501, 2.5)]), 25)
    expect(bins.features).toHaveLength(1)
    expect(bins.features[0].properties).toMatchObject({ count: 2, frp_sum: 4, frp_max: 2.5 })
  })
  it('separates distant points and closes each hexagon ring', () => {
    const bins = hexBins(fc([pt(-7.6, 33.5), pt(-5.8, 35.7)]), 10)
    expect(bins.features).toHaveLength(2)
    const ring = bins.features[0].geometry.coordinates[0]
    expect(ring).toHaveLength(7)
    expect(ring[0]).toEqual(ring[6])
  })
  it('ignores non-point and invalid geometries', () => {
    const bad: GeoJSON.Feature = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }
    expect(hexBins(fc([bad, pt(NaN, 30)])).features).toHaveLength(0)
  })
})
