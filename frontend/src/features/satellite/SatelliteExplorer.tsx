import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Async, Callout, EmptyState, OriginBadge, Panel, Mission } from '../../components/ui'
import { useDatasets, useLayers } from '../../hooks/useApi'
import { GeoMap, LegendScale, type Basemap } from '../../maps/GeoMap'
import { BASEMAP_LABEL } from '../../maps/basemaps'
import type { MapLayer } from '../../types/api'

type Mode = 'side' | 'fade'

function LayerSelect({ value, onChange, layers, label }: { value: string; onChange: (v: string) => void; layers: MapLayer[]; label: string }) {
  return (
    <label className="stack" style={{ gap: 4, fontSize: 12 }}>
      <span className="faint">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {layers.map((l) => <option key={l.id} value={l.id}>{l.title} · {l.description}</option>)}
      </select>
    </label>
  )
}

export default function SatelliteExplorer() {
  const layers = useLayers()
  const datasets = useDatasets()
  const rasters = useMemo(() => (layers.data ?? []).filter((l) => l.kind === 'raster' && l.bounds), [layers.data])
  const [a, setA] = useState<string>('')
  const [b, setB] = useState<string>('')
  const [mode, setMode] = useState<Mode>('side')
  const [fade, setFade] = useState(0.5)
  const [basemap, setBasemap] = useState<Basemap>('satellite')
  const left = rasters.find((l) => l.id === a) ?? rasters.find((l) => l.id.endsWith('pre_ndvi')) ?? rasters[0]
  const right = rasters.find((l) => l.id === b) ?? rasters.find((l) => l.id.endsWith('post_mndwi')) ?? rasters[1] ?? rasters[0]
  const sameArea = left && right && left.description === right.description
  const bb = left?.bounds
  const sat = (datasets.data ?? []).filter((d) => /sentinel|s2|s1|landsat/i.test(d.name + d.source))

  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Satellite explorer · before / after</div>
          <h2>Compare processed satellite products</h2>
          <p>Every layer here is computed from real Sentinel-1 / Sentinel-2 acquisitions listed below, reprojected to a common grid. Choose two layers to compare side by side or as a cross-fade.</p>
        </div>
        <div className="row"><div className="seg">{(['satellite', 'dark'] as Basemap[]).map((x) => <button key={x} aria-pressed={basemap === x} onClick={() => setBasemap(x)}>{BASEMAP_LABEL[x]}</button>)}</div></div>
      </div>
      <Mission k="satellite" />
      <Async q={layers} what="layers" h={400} empty={() => rasters.length === 0}>{() => (
        <>
          <Panel style={{ marginBottom: 16 }}>
            <div className="row wrap" style={{ gap: 16, alignItems: 'flex-end' }}>
              <LayerSelect label="Left / base" value={left?.id ?? ''} onChange={setA} layers={rasters} />
              <LayerSelect label="Right / top" value={right?.id ?? ''} onChange={setB} layers={rasters} />
              <div className="seg">{([['side', 'Side by side'], ['fade', 'Cross-fade']] as [Mode, string][]).map(([k, l]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
              {mode === 'fade' && <label className="row" style={{ gap: 8, fontSize: 12 }}>base<input type="range" min={0} max={1} step={0.05} value={fade} onChange={(e) => setFade(+e.target.value)} aria-label="Cross-fade" />top</label>}
            </div>
            {!sameArea && <div style={{ marginTop: 10 }}><Callout kind="warning">The two layers cover different study areas; the right map is framed on its own extent.</Callout></div>}
          </Panel>
          {left && right && bb && (mode === 'side' ? (
            <div className="grid cols-12">
              {[left, right].map((l, i) => (
                <Panel key={i + l.id} className="span-6" flush title={l.title} subtitle={`${l.description} · ${l.period}`} foot={<><OriginBadge origin={l.origin} /><span>{l.caveat || l.description}</span></>}>
                  <div className="map-wrap" style={{ height: 460, border: 0, borderRadius: 0 }}>
                    <GeoMap basemap={basemap} labels={false} bounds={[[l.bounds![0], l.bounds![1]], [l.bounds![2], l.bounds![3]]]} rasters={[{ id: l.id, url: l.image_url!, bounds: l.bounds!, opacity: 0.9 }]} />
                    <div className="map-overlay" style={{ right: 50, bottom: 14, padding: 10, width: 220 }}><LegendScale palette={l.legend.palette} vmin={l.legend.vmin} vmax={l.legend.vmax} units={l.units} discrete={l.legend.discrete} /></div>
                  </div>
                </Panel>
              ))}
            </div>
          ) : (
            <Panel flush title={`${left.title} ⟷ ${right.title}`}>
              <div className="map-wrap" style={{ height: 560, border: 0, borderRadius: 0 }}>
                <GeoMap basemap={basemap} labels={false} bounds={[[bb[0], bb[1]], [bb[2], bb[3]]]}
                  rasters={[{ id: left.id, url: left.image_url!, bounds: left.bounds!, opacity: 0.9 * (1 - fade) }, { id: right.id, url: right.image_url!, bounds: right.bounds!, opacity: 0.9 * fade }]} />
              </div>
            </Panel>
          ))}
        </>
      )}</Async>
      <Panel style={{ marginTop: 16 }} title="Satellite datasets behind these layers" subtitle="Acquisition metadata recorded at ingestion">
        {sat.length === 0 ? <EmptyState title="No satellite datasets ingested yet" /> : (
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Dataset</th><th>Source</th><th>Observation window</th><th>Resolution</th><th>Origin</th><th /></tr></thead>
            <tbody>{sat.map((d) => (
              <tr key={d.id}><td>{d.name}</td><td>{d.source}</td><td className="mono" style={{ fontSize: 11.5 }}>{d.observation_start?.slice(0, 10) ?? '—'} → {d.observation_end?.slice(0, 10) ?? '—'}</td><td>{d.spatial_resolution}</td><td><OriginBadge origin={d.origin} /></td>
                <td><Link to={`/data?dataset=${encodeURIComponent(d.id)}`}>provenance →</Link></td></tr>))}
            </tbody></table></div>
        )}
      </Panel>
    </div>
  )
}
