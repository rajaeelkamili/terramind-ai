import { ArrowUpRight, CheckCircle2, KeyRound, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars, LineChart } from '../../charts/charts'
import { Async, Callout, EmptyState, MaturityBadge, OriginBadge, Panel, Stat, fmt, prettyRegion } from '../../components/ui'
import {
  useDatasets, useDrought, useExperiments, useFire, useFirms, useFloodAreas, useInsights, useModels, useRegionsGeo, useSources, useSystem,
} from '../../hooks/useApi'
import { GeoMap, type GeoOverlay } from '../../maps/GeoMap'

const SPI_ORDER = ['extremely dry', 'severely dry', 'moderately dry', 'near normal', 'moderately wet', 'very wet', 'extremely wet']
const SPI_COLOR: Record<string, string> = {
  'extremely dry': '#c8743a', 'severely dry': '#b06a3d', 'moderately dry': '#8a5a3c', 'near normal': '#4a5767', 'moderately wet': '#2a6db0', 'very wet': '#2f7fcf', 'extremely wet': '#338ced',
}

export default function Overview() {
  const datasets = useDatasets()
  const drought = useDrought()
  const fire = useFire()
  const firms = useFirms()
  const regionsGeo = useRegionsGeo()
  const floodAreas = useFloodAreas()
  const models = useModels()
  const sources = useSources()
  const insights = useInsights()
  const experiments = useExperiments()
  const sys = useSystem()
  const [selected, setSelected] = useState<string | null>(null)

  const byOrigin = useMemo(() => {
    const c: Record<string, number> = {}
    datasets.data?.forEach((d) => (c[d.origin] = (c[d.origin] ?? 0) + 1))
    return c
  }, [datasets.data])

  const overlays: GeoOverlay[] = useMemo(() => {
    const o: GeoOverlay[] = []
    if (regionsGeo.data) o.push({ id: 'regions', data: regionsGeo.data, kind: 'choropleth', property: 'spi3', opacity: 0.55, selectedId: selected })
    if (floodAreas.data?.length)
      o.push({
        id: 'study-areas', kind: 'outline', idProperty: 'key', selectedId: null,
        data: { type: 'FeatureCollection', features: floodAreas.data.map((a) => ({ type: 'Feature', properties: { key: a.key, name: a.name },
          geometry: { type: 'Polygon', coordinates: [[[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[1]], [a.bbox[2], a.bbox[3]], [a.bbox[0], a.bbox[3]], [a.bbox[0], a.bbox[1]]]] } })) },
      })
    if (firms.data) o.push({ id: 'firms', data: firms.data, kind: 'points' })
    return o
  }, [regionsGeo.data, firms.data, floodAreas.data, selected])

  const spiDist = useMemo(() => {
    const c: Record<string, number> = {}
    Object.values(drought.data?.regions ?? {}).forEach((r) => { if (r.spi3.class) c[r.spi3.class] = (c[r.spi3.class] ?? 0) + 1 })
    return SPI_ORDER.filter((k) => c[k]).map((k) => ({ label: k, value: c[k], color: SPI_COLOR[k] }))
  }, [drought.data])

  const sel = selected && drought.data?.regions[selected]
  const selFire = selected && fire.data?.regions[selected]
  const iriqui = floodAreas.data?.[0]
  const flood = insights.data?.insights.find((i) => i.domain === 'flood' && i.type === 'observation')

  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Morocco · 12 administrative regions · multimodal</div>
          <h2>Environmental risk intelligence, traced to the pixel and the source.</h2>
          <p>Every number on this platform comes from an ingested dataset or a recorded experiment, and carries its origin. Satellite observations, derived indicators and model estimates are kept apart, so you can always tell what was seen from what was inferred.</p>
        </div>
        <div className="row wrap" style={{ justifyContent: 'flex-end' }}>
          <OriginBadge origin="observed" /><OriginBadge origin="derived" /><OriginBadge origin="model" /><OriginBadge origin="synthetic" />
        </div>
      </div>

      <div className="grid cols-12" style={{ marginBottom: 16 }}>
        <div className="span-3">
          <Stat label="Datasets catalogued" value={datasets.data?.length ?? '—'} accent="var(--accent)"
            meta={Object.entries(byOrigin).map(([k, v]) => <span key={k} className="faint">{v} {k}</span>)} />
        </div>
        <div className="span-3">
          <Stat label="FIRMS detections · 7 days" value={fire.data?.firms.detections ?? '—'} accent="var(--warning)"
            meta={<><OriginBadge origin="observed" /><span className="faint">snapshot {fire.data?.firms.acquired_at?.slice(0, 16).replace('T', ' ') ?? '—'} UTC</span></>} />
        </div>
        <div className="span-3">
          <Stat label="Observed flood water · Iriqui" value={flood ? fmt(flood.evidence.water_area_km2, 1) : '—'} unit="km²" accent="var(--series-1)"
            meta={<><OriginBadge origin="derived" /><span className="faint">{flood?.evidence.dates?.[0] ?? 'Sentinel-2'}</span></>} />
        </div>
        <div className="span-3">
          <Stat label="Models in registry" value={models.data?.length ?? '—'} accent="var(--origin-model)"
            meta={Object.entries((models.data ?? []).reduce<Record<string, number>>((a, m) => ({ ...a, [m.maturity]: (a[m.maturity] ?? 0) + 1 }), {})).map(([k, v]) => <span key={k} className="faint">{v} {k}</span>)} />
        </div>
      </div>

      <div className="grid cols-12">
        <Panel className="span-8" title="Morocco — current indicator overview" subtitle="SPI-3 by region (latest complete month) · FIRMS 7-day detections · flood study area"
          tools={<Link className="btn sm ghost" to="/map">Open risk map <ArrowUpRight /></Link>} flush
          foot={<>
            <span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: '#c8743a' }} />dry (SPI ≤ −2)</span>
            <span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: '#3b4757' }} />normal</span>
            <span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: '#338ced' }} />wet (SPI ≥ +2)</span>
            <span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: '#f5b942', borderRadius: 99 }} />FIRMS detection</span>
            <span className="row" style={{ gap: 6 }}><i className="swatch" style={{ border: '2px solid #18c6b0' }} />selected region</span>
            <span style={{ marginLeft: 'auto' }}>Boundaries: geoBoundaries ADM1 (as published by the source)</span>
          </>}>
          <div className="map-wrap" style={{ height: 470, border: 0, borderRadius: 0 }}>
            <GeoMap overlays={overlays} onFeatureClick={(id, p) => id === 'regions' && setSelected(p.region_id)} />
          </div>
        </Panel>

        <div className="span-4 stack" style={{ gap: 16 }}>
          <Panel title={sel ? prettyRegion(selected!) : 'Region detail'} subtitle={sel ? `SPI month ${sel.spi3.month?.slice(0, 7)}` : 'Click a region on the map'}
            tools={sel && <Link className="btn sm ghost" to={`/temporal?region=${selected}`}>Time series <ArrowUpRight /></Link>}>
            {!sel ? <EmptyState title="No region selected">Select a region to see its drought and fire-weather indicators.</EmptyState> : (
              <dl className="kv">
                <dt>SPI-3</dt><dd>{fmt(sel.spi3.value, 2)} · {sel.spi3.class}</dd>
                <dt>SPI-12</dt><dd>{fmt(sel.spi12.value, 2)} · {sel.spi12.class}</dd>
                <dt>Temperature anomaly</dt><dd>{fmt(sel.temp_anomaly_c, 2, ' °C')}</dd>
                <dt>Hot-Dry-Windy (7-day)</dt><dd>{selFire ? `${fmt(selFire.hdw_last7_mean, 1)} · p${selFire.hdw_percentile_in_record.toFixed(0)}` : '—'}</dd>
                <dt>FIRMS detections 7 d</dt><dd>{fire.data?.firms.by_region[selected!] ?? 0}</dd>
                <dt>Origin</dt><dd><OriginBadge origin="derived" /></dd>
              </dl>
            )}
          </Panel>
          <Panel title="Drought class distribution" subtitle="Regions by SPI-3 class">
            <Async q={drought} what="drought indicators" h={140}>{() => <Bars items={spiDist} format={(v) => `${v}`} />}</Async>
          </Panel>
        </div>

        <Panel className="span-6" title="Historical precipitation anomaly" subtitle="Mean SPI-12 across the 12 regions, 2000–present"
          foot={<><OriginBadge origin="derived" /><span>NASA POWER monthly → SPI-12 (gamma, ref. 1991–2020)</span></>}>
          <NationalSpi />
        </Panel>

        <Panel className="span-6" title="Recently detected changes & findings" subtitle="Generated from stored results only — each line cites its evidence type"
          tools={<Link className="btn sm ghost" to="/insights">All insights <ArrowUpRight /></Link>}>
          <Async q={insights} what="insights" h={220}>
            {(d) => (
              <div className="stack" style={{ gap: 0 }}>
                {d.insights.slice(0, 5).map((i, k) => (
                  <div key={k} style={{ padding: '9px 0', borderBottom: '1px solid var(--line-1)' }}>
                    <div className="row between"><strong style={{ fontSize: 13 }}>{i.title}</strong><span className="badge neutral">{i.type.replace('_', ' ')}</span></div>
                    <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>{i.statement}</div>
                  </div>
                ))}
              </div>
            )}
          </Async>
        </Panel>

        <Panel className="span-4" title="Model execution status" subtitle="Latest recorded experiment runs">
          <Async q={experiments} what="experiments" empty={(d) => d.length === 0} h={180}>
            {(d) => (
              <table className="data">
                <tbody>
                  {d.slice(0, 6).map((e) => (
                    <tr key={e.run_id}><td>{e.name}<div className="faint mono" style={{ fontSize: 11 }}>{e.run_id}</div></td>
                      <td className="num"><span className={`badge ${e.status === 'completed' ? 'good' : 'warning'}`}>{e.status}</span></td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Async>
          <div className="divider" />
          <div className="row wrap">{models.data?.slice(0, 6).map((m) => <MaturityBadge key={m.id} maturity={m.maturity} />)}</div>
        </Panel>

        <Panel className="span-4" title="Data freshness" subtitle="Acquisition age of catalogued datasets">
          <Async q={sys} what="freshness" h={180}>
            {(s) => (
              <table className="data">
                <tbody>
                  {s.data_freshness.slice(0, 7).map((f) => (
                    <tr key={f.id}><td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.name}>{f.name}</td>
                      <td className="num">{f.age_hours < 48 ? `${f.age_hours.toFixed(0)} h` : `${(f.age_hours / 24).toFixed(0)} d`}{f.stale && <span className="badge warning" style={{ marginLeft: 6 }}>stale</span>}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Async>
        </Panel>

        <Panel className="span-4" title="Source reliability & access" subtitle="Connector status — credentials are never stored in the repository"
          tools={<Link className="btn sm ghost" to="/data">Catalog <ArrowUpRight /></Link>}>
          <Async q={sources} what="sources" h={180}>
            {(d) => (
              <div className="stack" style={{ gap: 7 }}>
                {d.map((s) => (
                  <div key={s.key} className="row between" style={{ fontSize: 12.5 }}>
                    <span className="row" style={{ gap: 8 }}>
                      {s.credentials_configured ? <CheckCircle2 style={{ width: 15, color: 'var(--good)' }} /> : s.auth === 'none' ? <XCircle style={{ width: 15, color: 'var(--critical)' }} /> : <KeyRound style={{ width: 15, color: 'var(--warning)' }} />}
                      {s.name}
                    </span>
                    <span className="faint mono" style={{ fontSize: 11 }}>{s.credentials_configured ? 'open access' : 'credentials required'}</span>
                  </div>
                ))}
              </div>
            )}
          </Async>
        </Panel>

        {iriqui && (
          <div className="span-12">
            <Callout>
              <strong>Coverage note.</strong> Flood intelligence is currently computed for one real case study ({iriqui.name}, {iriqui.event}). Drought and fire-weather
              indicators cover all 12 regions at reanalysis resolution (~50 km). Land-degradation screening covers the Middle Drâa oases. Areas outside these scopes show no
              model output by design.
            </Callout>
          </div>
        )}
      </div>
    </div>
  )
}

function NationalSpi() {
  const drought = useDrought()
  return (
    <Async q={drought} what="drought indicators" h={230}>
      {(d) => (
        <LineChart x={d.national_series.map((p) => p.month)} series={[{ key: 'spi12', label: 'Mean SPI-12', color: 'var(--series-1)', values: d.national_series.map((p) => p.spi12_mean) }]}
          height={230} zeroLine formatX={(s) => s.slice(0, 4)} formatY={(v) => v.toFixed(1)}
          bands={[{ from: -9, to: -1, color: 'rgba(200,116,58,0.08)' }, { from: 1, to: 9, color: 'rgba(51,140,237,0.07)' }]} />
      )}
    </Async>
  )
}
