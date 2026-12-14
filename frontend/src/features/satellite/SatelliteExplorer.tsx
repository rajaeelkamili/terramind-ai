// Satellite explorer — a light table: two processed products side by side (or cross-faded) on the same ground,
// then the acquisitions behind them. Every layer is computed from real Sentinel-1 / Sentinel-2 scenes.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Block, PageHead, ProvenanceTag, Seg } from '../../components/kit'
import { Async, Callout, useMission } from '../../components/ui'
import { useDatasets, useLayers } from '../../hooks/useApi'
import { GeoMap, LegendScale, type Basemap } from '../../maps/GeoMap'
import { BASEMAP_LABEL } from '../../maps/basemaps'
import type { MapLayer } from '../../types/api'
import { useI18n } from '../../app/i18n'

type Mode = 'side' | 'fade'
const bx = (b: number[]): [[number, number], [number, number]] => [[b[0], b[1]], [b[2], b[3]]]

function LayerSelect({ value, onChange, layers, label }: { value: string; onChange: (v: string) => void; layers: MapLayer[]; label: string }) {
  return (
    <label className="field">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {layers.map((l) => <option key={l.id} value={l.id}>{l.title} · {l.description}</option>)}
      </select>
    </label>
  )
}

export default function SatelliteExplorer() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('satellite')
  const layers = useLayers()
  const datasets = useDatasets()
  const rasters = useMemo(() => (layers.data ?? []).filter((l) => l.kind === 'raster' && l.bounds), [layers.data])
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [mode, setMode] = useState<Mode>('side')
  const [fade, setFade] = useState(0.5)
  const [basemap, setBasemap] = useState<Basemap>('satellite')
  const left = rasters.find((l) => l.id === a) ?? rasters.find((l) => l.id.endsWith('pre_ndvi')) ?? rasters[0]
  const right = rasters.find((l) => l.id === b) ?? rasters.find((l) => l.id.endsWith('post_mndwi')) ?? rasters[1] ?? rasters[0]
  const sameArea = left && right && left.description === right.description
  const sat = (datasets.data ?? []).filter((d) => /sentinel|s2|s1|landsat/i.test(d.name + d.source))

  return (
    <div className="pad wide">
      <header className="dossier-head">
        <PageHead kicker={fr ? 'Explorateur satellite · avant / après' : 'Satellite explorer · before / after'}
          title={fr ? <>Deux images, <em>un même sol</em></> : <>Two images, <em>one ground</em></>}
          lede={fr ? 'Chaque couche est calculée à partir d’acquisitions Sentinel-1 / Sentinel-2 réelles, reprojetées sur une grille commune. Comparez-en deux côte à côte ou en fondu.' : 'Every layer is computed from real Sentinel-1 / Sentinel-2 acquisitions, reprojected to a common grid. Compare two side by side or as a cross-fade.'}
          question={mission.question} />
      </header>
      <Async q={layers} what={fr ? 'les couches' : 'layers'} h={400} empty={() => rasters.length === 0}>{() => (
        <>
          <div className="lt-controls">
            <LayerSelect label={fr ? 'Gauche / dessous' : 'Left / base'} value={left?.id ?? ''} onChange={setA} layers={rasters} />
            <LayerSelect label={fr ? 'Droite / dessus' : 'Right / top'} value={right?.id ?? ''} onChange={setB} layers={rasters} />
            <Seg label={fr ? 'Mode' : 'Mode'} value={mode} onChange={setMode} options={[['side', fr ? 'Côte à côte' : 'Side by side'], ['fade', fr ? 'Fondu' : 'Cross-fade']]} />
            <Seg label={fr ? 'Fond de carte' : 'Basemap'} value={basemap} onChange={setBasemap} options={(['satellite', 'relief'] as Basemap[]).map((x) => [x, BASEMAP_LABEL[x]] as const)} />
          </div>
          {!sameArea && <Callout kind="warning">{fr ? 'Les deux couches couvrent des zones différentes ; la carte de droite est cadrée sur sa propre emprise.' : 'The two layers cover different study areas; the right map is framed on its own extent.'}</Callout>}
          {left && right && (mode === 'side' ? (
            <div className="lt-pair">
              {[left, right].map((l, i) => (
                <figure key={i + l.id} className="lt-plate">
                  <div className="lt-map">
                    <GeoMap basemap={basemap} labels={false} ticks="none" padding={12} bounds={bx(l.bounds!)} rasters={[{ id: l.id, url: l.image_url!, bounds: l.bounds!, opacity: 0.9 }]} />
                    <div className="map-float bl"><LegendScale palette={l.legend.palette} vmin={l.legend.vmin} vmax={l.legend.vmax} units={l.units} discrete={l.legend.discrete} /></div>
                  </div>
                  <figcaption><span className="lt-k mono">{i === 0 ? 'A' : 'B'}</span><span><b>{l.title}</b><br /><span className="faint">{l.description} · {l.period}</span></span><ProvenanceTag type={l.origin} /></figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <figure className="lt-plate">
              <div className="lt-map tall">
                <GeoMap basemap={basemap} labels={false} ticks="none" padding={12} bounds={bx(left.bounds!)}
                  rasters={[{ id: left.id, url: left.image_url!, bounds: left.bounds!, opacity: 0.9 * (1 - fade) }, { id: right.id, url: right.image_url!, bounds: right.bounds!, opacity: 0.9 * fade }]} />
              </div>
              <figcaption className="lt-fade">
                <span className="lt-k mono">A</span><span className="faint">{left.title}</span>
                <input type="range" min={0} max={1} step={0.05} value={fade} onChange={(e) => setFade(+e.target.value)} aria-label={fr ? 'Fondu A/B' : 'Cross-fade A/B'} />
                <span className="faint">{right.title}</span><span className="lt-k mono">B</span>
              </figcaption>
            </figure>
          ))}
        </>
      )}</Async>
      <Block title={fr ? 'Acquisitions derrière ces couches' : 'Acquisitions behind these layers'} note={fr ? 'Métadonnées enregistrées à l’ingestion' : 'Metadata recorded at ingestion'} style={{ marginTop: 48 }}>
        {sat.length === 0 ? <div className="state"><h4>{fr ? 'Aucun jeu satellite ingéré' : 'No satellite datasets ingested yet'}</h4></div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>{fr ? 'Jeu de données' : 'Dataset'}</th><th>Source</th><th>{fr ? 'Fenêtre' : 'Window'}</th><th>{fr ? 'Résolution' : 'Resolution'}</th><th>{fr ? 'Origine' : 'Origin'}</th></tr></thead>
            <tbody>{sat.map((d) => (
              <tr key={d.id}><td><Link to={`/data?dataset=${encodeURIComponent(d.id)}`}>{d.name}</Link></td><td>{d.source}</td><td className="mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>{d.observation_start?.slice(0, 10) ?? '—'} → {d.observation_end?.slice(0, 10) ?? '—'}</td><td>{d.spatial_resolution}</td><td><ProvenanceTag type={d.origin} compact /></td></tr>))}
            </tbody></table></div>
        )}
      </Block>
    </div>
  )
}
