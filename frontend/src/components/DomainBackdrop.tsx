// Module mastheads drawn from each module's own evidence — never decoration, never invented values.
//   fire    — the current FIRMS detections, placed at their real coordinates, sized by radiative power
//   drought — the national SPI-12 record as stripes, one per month (missing months stay empty)
//   flood   — the observed post-event water raster of the case study, as served by the backend
//   land    — mean NDVI of vegetated pixels, one stratum per year, thickness proportional to the value
// While data loads (or if it is unavailable) the masthead simply stays empty.
import { useMemo } from 'react'
import { spiColor } from '../charts/scales'
import { useDrought, useFirms, useLand, useLayers } from '../hooks/useApi'

type Domain = 'fire' | 'drought' | 'flood' | 'land'

export function DomainBackdrop({ domain }: { domain: Domain }) {
  if (domain === 'fire') return <FireField />
  if (domain === 'drought') return <SpiStripes />
  if (domain === 'flood') return <WaterPlate />
  return <NdviStrata />
}

function Frame({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <figure className="backdrop" aria-label={caption}>
      {children}
      <figcaption className="mono">{caption}</figcaption>
    </figure>
  )
}

function FireField() {
  const firms = useFirms()
  const pts = useMemo(() => {
    const raw = (firms.data?.features ?? []).flatMap((f) => (f.geometry?.type === 'Point' ? [{ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], frp: Number((f.properties as any)?.frp ?? 0) }] : []))
    if (!raw.length) return []
    // frame the detections themselves (equirectangular, cos-latitude corrected), with a margin
    const lons = raw.map((p) => p.lon), lats = raw.map((p) => p.lat)
    const w0 = Math.min(...lons) - 0.4, w1 = Math.max(...lons) + 0.4, s0 = Math.min(...lats) - 0.4, s1 = Math.max(...lats) + 0.4
    const k = Math.cos((((s0 + s1) / 2) * Math.PI) / 180)
    const sc = Math.min(300 / ((w1 - w0) * k), 200 / (s1 - s0))
    return raw.map((p) => ({ x: 300 - ((w1 - p.lon) * k * sc), y: (s1 - p.lat) * sc, r: 1.4 + Math.min(5, Math.sqrt(p.frp) / 2) }))
  }, [firms.data])
  if (!pts.length) return null
  return (
    <Frame caption={`${pts.length} VIIRS detections · last 7 days · true positions, sized by FRP`}>
      <svg viewBox="0 0 300 200" preserveAspectRatio="xMaxYMid meet" className="bd-fire">
        <defs><radialGradient id="bd-glow"><stop offset="0" stopColor="#ffb27a" /><stop offset=".35" stopColor="#ff6a3d" stopOpacity=".7" /><stop offset="1" stopColor="#ff6a3d" stopOpacity="0" /></radialGradient></defs>
        {pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.r * 2.4} fill="url(#bd-glow)" />)}
        {pts.map((p, i) => <circle key={'c' + i} cx={p.x} cy={p.y} r={0.8} fill="#ffe2c8" />)}
      </svg>
    </Frame>
  )
}

function SpiStripes() {
  const d = useDrought()
  const s = d.data?.national_series ?? []
  if (!s.length) return null
  const first = s[0].month.slice(0, 4), last = s[s.length - 1].month.slice(0, 7)
  return (
    <Frame caption={`National SPI-12 · ${first} → ${last} · one stripe per month · dry ← → wet`}>
      <svg viewBox={`0 0 ${s.length} 10`} preserveAspectRatio="none" className="bd-stripes">
        {s.map((p, i) => p.spi12_mean === null ? null : <rect key={p.month} x={i} y={0} width={1.02} height={10} fill={spiColor(p.spi12_mean)} />)}
      </svg>
    </Frame>
  )
}

function WaterPlate() {
  const layers = useLayers()
  const water = layers.data?.find((l) => l.id.startsWith('flood.') && l.image_url && /observed surface water/i.test(l.title))
  if (!water?.image_url) return null
  return (
    <Frame caption={`${water.title} · Sentinel-2 · served raster, unretouched`}>
      <img className="bd-water" src={water.image_url} alt="" loading="lazy" />
    </Frame>
  )
}

function NdviStrata() {
  const land = useLand()
  const a = land.data?.[0]
  const rows = useMemo(() => (a ? a.years.map((y) => ({ y, v: a.ndvi_mean_by_year_vegetated[String(y)] ?? null })) : []), [a])
  const vals = rows.map((r) => r.v).filter((v): v is number => v !== null)
  if (!vals.length) return null
  const lo = Math.min(...vals), hi = Math.max(...vals)
  return (
    <Frame caption={`Mean NDVI, vegetated pixels · ${rows[0].y}–${rows[rows.length - 1].y} · one stratum per year`}>
      <div className="bd-strata">
        {rows.map((r) => (
          <div key={r.y} style={{ flexGrow: r.v === null ? 0.4 : 0.6 + ((r.v - lo) / (hi - lo || 1)) * 2.4, opacity: r.v === null ? 0.15 : 0.35 + ((r.v - lo) / (hi - lo || 1)) * 0.6 }}>
            <span className="mono">{r.y}</span><span className="mono">{r.v === null ? '—' : r.v.toFixed(3)}</span>
          </div>
        ))}
      </div>
    </Frame>
  )
}
