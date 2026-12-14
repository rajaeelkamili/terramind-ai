// The briefing's frontispiece: Morocco's 12 real ADM1 boundaries (served by /regions/geojson) drawn as an atlas
// engraving — coastal "water lines", a 2° graticule with true coordinates, and one region called out from data.
import { useMemo } from 'react'

const LON0 = -18, LON1 = 0, LAT0 = 20, LAT1 = 37
const K = Math.cos((28 * Math.PI) / 180)

type Ring = number[][]
function rings(g: GeoJSON.Geometry): Ring[] {
  if (g.type === 'Polygon') return g.coordinates as Ring[]
  if (g.type === 'MultiPolygon') return (g.coordinates as Ring[][]).flat()
  return []
}

export function Engraving({ geo, highlight, note, width = 520 }: {
  geo: GeoJSON.FeatureCollection | undefined; highlight?: string | null; note?: { title: string; value: string; sub: string } | null; width?: number
}) {
  const sc = width / ((LON1 - LON0) * K)
  const height = (LAT1 - LAT0) * sc
  const px = (lon: number) => (lon - LON0) * K * sc
  const py = (lat: number) => (LAT1 - lat) * sc

  const { paths, all, hl } = useMemo(() => {
    const paths: { id: string; d: string; c: [number, number] }[] = []
    for (const f of geo?.features ?? []) {
      let d = ''
      for (const r of rings(f.geometry)) {
        let last: [number, number] | null = null
        r.forEach(([lon, lat], i) => {
          const p: [number, number] = [px(lon), py(lat)]
          if (last && i < r.length - 1 && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.9) return // decimate sub-pixel steps
          d += `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`
          last = p
        })
        d += 'Z'
      }
      const c = (f.properties as any)?.centroid ?? [0, 0]
      paths.push({ id: (f.properties as any)?.region_id, d, c: [px(c[0]), py(c[1])] })
    }
    return { paths, all: paths.map((p) => p.d).join(''), hl: paths.find((p) => p.id === highlight) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, highlight, width])

  if (!geo) return <div style={{ width, height }} />
  const water = [26, 20, 14.5, 9.5, 5]
  return (
    <svg className="engraving" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Morocco, 12 administrative regions (geoBoundaries ADM1)">
      <defs>
        <pattern id="eng-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#c66b4e" strokeWidth="1.3" />
        </pattern>
        <clipPath id="eng-frame"><rect x="0" y="0" width={width} height={height} /></clipPath>
      </defs>
      <g clipPath="url(#eng-frame)">
        {/* graticule, true 2° steps */}
        {Array.from({ length: 10 }, (_, i) => LON0 + i * 2).map((lon) => <line key={'m' + lon} x1={px(lon)} x2={px(lon)} y1={0} y2={height} className="eng-grid" />)}
        {Array.from({ length: 9 }, (_, i) => LAT0 + i * 2).map((lat) => <line key={'p' + lat} y1={py(lat)} y2={py(lat)} x1={0} x2={width} className="eng-grid" />)}
        {/* water lines: widening strokes knocked out with the paper colour, land painted on top */}
        {water.map((w, i) => (
          <g key={w}>
            <path d={all} className="eng-water" strokeWidth={w + 1.1} style={{ opacity: 0.18 + i * 0.12 }} />
            <path d={all} className="eng-paper" strokeWidth={w} />
          </g>
        ))}
        <path d={all} className="eng-land" />
        {hl && <path d={hl.d} fill="url(#eng-hatch)" stroke="#c66b4e" strokeWidth={1.2} />}
        {paths.map((p) => <path key={p.id} d={p.d} className="eng-border" />)}
        <path d={all} className="eng-coast" />
      </g>
      {/* edge coordinates */}
      {[-16, -12, -8, -4].map((lon) => <text key={lon} x={px(lon)} y={height - 6} className="eng-tick" textAnchor="middle">{Math.abs(lon)}°W</text>)}
      {[24, 28, 32].map((lat) => <text key={lat} x={6} y={py(lat) - 4} className="eng-tick">{lat}°N</text>)}
      {hl && note && (
        // the callout sits in the Atlantic, top-left: always open sea in this frame (34.5–37°N, 18–10°W)
        <g className="eng-note">
          <polyline points={`8,78 186,78 ${hl.c[0].toFixed(1)},${hl.c[1].toFixed(1)}`} />
          <circle cx={hl.c[0]} cy={hl.c[1]} r={3} />
          <text x={8} y={22} className="eng-note-k">{note.title}</text>
          <text x={8} y={52} className="eng-note-v">{note.value}</text>
          <text x={8} y={70} className="eng-note-s">{note.sub}</text>
        </g>
      )}
    </svg>
  )
}
