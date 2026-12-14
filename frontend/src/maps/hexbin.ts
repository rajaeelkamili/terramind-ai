// Hexagonal binning of point detections (FIRMS) into a regular grid, for 3D columns on the map.
// Pure and dependency-free. The grid lives in a local equirectangular plane (longitudes scaled by cos(lat0)), which
// keeps hexagons close to regular over Morocco (20°–36° N). Counting is the only operation: no smoothing, no model,
// so a column is a derived summary of observations (provenance "derived").

export interface HexBinProps { hex: string; count: number; frp_sum: number; frp_max: number }

const SQRT3 = Math.sqrt(3)

/** Pointy-top hexagon grid of circumradius `radiusKm`; returns one polygon per non-empty cell. */
export function hexBins(points: GeoJSON.FeatureCollection, radiusKm = 25, lat0 = 31): GeoJSON.FeatureCollection<GeoJSON.Polygon, HexBinProps> {
  const k = Math.cos((lat0 * Math.PI) / 180)
  const r = radiusKm / 111.32 // degrees of latitude
  const cells = new Map<string, { q: number; s: number; count: number; frp_sum: number; frp_max: number }>()
  for (const f of points.features) {
    if (f.geometry?.type !== 'Point') continue
    const [lon, lat] = f.geometry.coordinates as [number, number]
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const x = lon * k, y = lat
    // axial coordinates, then cube rounding
    const qf = ((SQRT3 / 3) * x - y / 3) / r
    const sf = ((2 / 3) * y) / r
    const [q, s] = cubeRound(qf, sf)
    const key = `${q}:${s}`
    const frp = Number((f.properties as any)?.frp)
    const c = cells.get(key) ?? { q, s, count: 0, frp_sum: 0, frp_max: 0 }
    c.count += 1
    if (Number.isFinite(frp)) { c.frp_sum += frp; c.frp_max = Math.max(c.frp_max, frp) }
    cells.set(key, c)
  }
  const features: GeoJSON.Feature<GeoJSON.Polygon, HexBinProps>[] = []
  for (const [key, c] of cells) {
    const cx = r * SQRT3 * (c.q + c.s / 2), cy = r * 1.5 * c.s
    const ring: [number, number][] = []
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30)
      ring.push([(cx + r * Math.cos(a)) / k, cy + r * Math.sin(a)])
    }
    ring.push(ring[0])
    features.push({ type: 'Feature', properties: { hex: key, count: c.count, frp_sum: +c.frp_sum.toFixed(1), frp_max: +c.frp_max.toFixed(1) }, geometry: { type: 'Polygon', coordinates: [ring] } })
  }
  return { type: 'FeatureCollection', features }
}

function cubeRound(q: number, s: number): [number, number] {
  const x = q, z = s, y = -x - z
  let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z)
  const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z)
  if (dx > dy && dx > dz) rx = -ry - rz
  else if (dy > dz) ry = -rx - rz
  else rz = -rx - ry
  return [rx, rz]
}
