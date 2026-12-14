import { useQueries } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { DIVERGING_RAMP, spiColor } from '../../charts/scales'
import { api } from '../../services/api'
import type { DroughtRegion } from '../../types/api'
import { Link } from 'react-router-dom'
import { Bars, LineChart } from '../../charts/charts'
import { Async, Callout, OriginBadge, Panel, Stat, fmt, prettyRegion, Mission } from '../../components/ui'
import { useDrought, useDroughtRegion, useForecast, useRegionsGeo } from '../../hooks/useApi'
import { GeoMap, type GeoOverlay } from '../../maps/GeoMap'
import { DomainBackdrop } from '../../components/DomainBackdrop'

const DRY_WET = [
  { from: -10, to: -2, color: 'rgba(216,97,60,0.18)', label: 'extremely dry' },
  { from: -2, to: -1.5, color: 'rgba(216,97,60,0.11)' },
  { from: -1.5, to: -1, color: 'rgba(216,97,60,0.06)' },
  { from: 1, to: 10, color: 'rgba(47,164,181,0.09)' },
]

export default function Drought() {
  const d = useDrought()
  const geo = useRegionsGeo()
  const fc = useForecast()
  const [sel, setSel] = useState<string | null>(null)
  const region = useDroughtRegion(sel)
  const [ind, setInd] = useState<'spi3' | 'spi12'>('spi3')

  const rows = useMemo(() => Object.entries(d.data?.regions ?? {}).sort((a, b) => (a[1].spi3.value ?? 0) - (b[1].spi3.value ?? 0)), [d.data])
  const overlays: GeoOverlay[] = geo.data ? [{ id: 'regions', data: geo.data, kind: 'choropleth', property: ind, opacity: 0.6, selectedId: sel }] : []
  const dryCount = rows.filter(([, r]) => (r.spi3.value ?? 0) <= -1).length
  const nat = d.data?.national_series ?? []
  const natLast = [...nat].reverse().find((p) => p.spi12_mean !== null) ?? null

  return (
    <div className="page">
      <div className="hero">
        <DomainBackdrop domain="drought" />
        <div>
          <div className="eyebrow">Drought monitoring · meteorological indicators</div>
          <h2>Precipitation deficits and heat anomalies by region</h2>
          <p>Standardized Precipitation Index (SPI) from NASA POWER monthly precipitation (reanalysis-based, ~0.5°), reference period 1991–2020. SPI describes how unusual precipitation has been — it is a <strong>monitoring indicator</strong>, not a forecast of drought impacts.</p>
        </div>
        <OriginBadge origin="derived" />
      </div>
      <Mission k="drought" />
      <Async q={d} what="drought indicators" h={300}>{(data) => (
        <>
          <div className="grid cols-12" style={{ marginBottom: 16 }}>
            <div className="span-3"><Stat label="Latest complete month" value={rows[0]?.[1].latest_month?.slice(0, 7) ?? '—'} meta={<span className="faint">generated {data.generated_at.slice(0, 10)}</span>} /></div>
            <div className="span-3"><Stat label="Regions with SPI-3 ≤ −1" value={`${dryCount} / ${rows.length}`} meta={<span className="faint">moderately dry or worse</span>} /></div>
            <div className="span-3"><Stat label="National mean SPI-12" value={fmt(natLast?.spi12_mean, 2)} meta={<span className="faint">{natLast?.month ?? ''} · unweighted mean of regions</span>} /></div>
            <div className="span-3"><Stat label="Best precipitation forecaster" value={fc.data?.best_model ?? '—'} meta={<span className="faint">MAE skill vs climatology {fc.data ? fmt(fc.data.mae_skill_vs_climatology[fc.data.best_model] * 100, 1) : '—'}%</span>} /></div>
          </div>
          <div className="grid cols-12">
            <Panel className="span-7" flush title="Regional SPI" subtitle="Click a region for its history"
              tools={<div className="seg">{(['spi3', 'spi12'] as const).map((k) => <button key={k} aria-pressed={ind === k} onClick={() => setInd(k)}>{k.toUpperCase().replace('SPI', 'SPI-')}</button>)}</div>}
              foot={<><span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: DIVERGING_RAMP[0][1] }} />dry</span><span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: DIVERGING_RAMP[2][1] }} />normal</span><span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: DIVERGING_RAMP[4][1] }} />wet</span><Link to="/map">Month-by-month on the risk map →</Link></>}>
              <div className="map-wrap" style={{ height: 460, border: 0, borderRadius: 0 }}>
                <GeoMap overlays={overlays} onFeatureClick={(id, p) => id === 'regions' && setSel(p.region_id)} />
              </div>
            </Panel>
            <Panel className="span-5" title="Regions ranked by SPI-3" subtitle="Most negative first">
              <div className="table-wrap" style={{ maxHeight: 440 }}>
                <table className="data">
                  <thead><tr><th>Region</th><th className="num">SPI-3</th><th>Class</th><th className="num">SPI-12</th><th className="num">T anom °C</th></tr></thead>
                  <tbody>{rows.map(([id, r]) => (
                    <tr key={id} className={id === sel ? 'selected' : ''} onClick={() => setSel(id)} style={{ cursor: 'pointer' }}>
                      <td>{prettyRegion(id)}</td><td className="num">{fmt(r.spi3.value, 2)}</td><td>{r.spi3.class ?? '—'}{(r.unreliable_months_fraction_spi3 ?? 0) > 0.3 && <span className="badge warning" title="Many months with near-zero precipitation; SPI less reliable" style={{ marginLeft: 6 }}>arid</span>}</td>
                      <td className="num">{fmt(r.spi12.value, 2)}</td><td className="num">{fmt(r.temp_anomaly_c, 2)}</td>
                    </tr>))}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel className="span-12" title={sel ? `${prettyRegion(sel)} — indicator history` : 'National SPI-12 (mean of 12 regions)'} subtitle={sel ? 'Last 15 years of monthly SPI-3 and SPI-12' : 'Select a region to see its own history'}>
              {sel ? (
                <Async q={region} what="region series" h={260}>{(r) => {
                  const s = (r.series ?? []).slice(-180)
                  return <LineChart x={s.map((p) => p.month)} zeroLine bands={DRY_WET} height={260}
                    series={[{ key: 'spi3', label: 'SPI-3', color: 'var(--series-1)', values: s.map((p) => p.spi3) }, { key: 'spi12', label: 'SPI-12', color: 'var(--series-2)', values: s.map((p) => p.spi12) }]} />
                }}</Async>
              ) : (
                <LineChart x={nat.slice(-240).map((p) => p.month)} zeroLine bands={DRY_WET} height={260} series={[{ key: 'n', label: 'SPI-12 national mean', color: 'var(--dom-drought)', values: nat.slice(-240).map((p) => p.spi12_mean) }]} />
              )}
            </Panel>
            <Panel className="span-12" title={`Drought evolution — ${ind === 'spi3' ? 'SPI-3' : 'SPI-12'} by region and month`}
              subtitle="Hovmöller diagram, last 10 years · regions sorted from driest to wettest current value · hatched = no value (data latency or arid month)"
              tools={<div className="seg">{(['spi3', 'spi12'] as const).map((k) => <button key={k} aria-pressed={ind === k} onClick={() => setInd(k)}>{k.toUpperCase().replace('SPI', 'SPI-')}</button>)}</div>}
              foot={<><OriginBadge origin="derived" /><span className="row" style={{ gap: 8 }}><span>−2 dry</span><span className="legend-bar" style={{ width: 160, background: `linear-gradient(90deg, ${DIVERGING_RAMP.map(([t, c]) => `${c} ${t * 100}%`).join(', ')})` }} /><span>+2 wet</span></span><span>Click a row to open the region’s history above.</span></>}>
              <Hovmoller ids={rows.map(([id]) => id)} ind={ind} sel={sel} onSelect={setSel} />
            </Panel>
            <Panel className="span-7" title="Monthly precipitation forecasting benchmark" subtitle={fc.data ? `${fc.data.task} · temporal hold-out` : ''}
              foot={<span>{fc.data?.interpretation}</span>}>
              <Async q={fc} what="forecast benchmark" h={180}>{(f) => (
                <Bars format={(v) => `${v.toFixed(2)} mm`} items={Object.entries(f.metrics).sort((a, b) => a[1].mae - b[1].mae).map(([k, m]) => ({ label: k, sub: `RMSE ${m.rmse.toFixed(1)} · bias ${m.bias.toFixed(1)} · n=${m.n}`, value: m.mae, color: k === f.best_model ? 'var(--accent)' : 'var(--series-1)' }))} />
              )}</Async>
            </Panel>
            <Panel className="span-5" title="Method & limitations">
              <p className="faint" style={{ marginTop: 0, fontSize: 12.5 }}>{data.method}</p>
              <ul style={{ paddingLeft: 18, color: 'var(--text-2)', fontSize: 12.5 }}>{data.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
              <div className="row wrap">{data.source_datasets.map((s) => <Link key={s} className="badge neutral" to={`/data?dataset=${encodeURIComponent(s)}`}>{s}</Link>)}</div>
            </Panel>
          </div>
          <div style={{ marginTop: 16 }}><Callout>Drought <em>impact</em> (crop loss, water-supply stress) is not modelled. Agricultural drought needs soil moisture and crop data that are not yet ingested.</Callout></div>
        </>
      )}</Async>
    </div>
  )
}


/** Region × month heatmap of SPI on a fixed −2..+2 diverging scale. Data: one /drought/regions/{id} call per region. */
function Hovmoller({ ids, ind, sel, onSelect }: { ids: string[]; ind: 'spi3' | 'spi12'; sel: string | null; onSelect: (id: string) => void }) {
  const qs = useQueries({ queries: ids.map((id) => ({ queryKey: ['drought', id], queryFn: () => api<DroughtRegion>(`/drought/regions/${id}`), retry: false })) })
  const [hover, setHover] = useState<{ id: string; month: string; v: number | null } | null>(null)
  const loading = qs.some((q) => q.isLoading)
  const months = (qs.find((q) => q.data?.series)?.data?.series ?? []).slice(-120).map((p) => p.month)
  if (loading) return <div className="skeleton" style={{ height: 12 * 20 + 20 }} />
  const years = months.filter((m) => m.endsWith('-01-01')).map((m) => m.slice(0, 4))
  return (
    <div>
      <div className="faint mono" style={{ fontSize: 11.5, height: 18, marginBottom: 6 }}>
        {hover ? <span><span style={{ color: 'var(--text-1)' }}>{prettyRegion(hover.id)}</span> · {hover.month.slice(0, 7)} · {ind.toUpperCase()} <b style={{ color: 'var(--text-1)', fontWeight: 500 }}>{hover.v === null ? 'no value' : hover.v.toFixed(2)}</b></span> : 'Hover a cell to read its value.'}
      </div>
      <div className="hm" onMouseLeave={() => setHover(null)}>
        {ids.map((id, i) => {
          const series = (qs[i].data?.series ?? []).slice(-120)
          const last = [...series].reverse().find((p) => p[ind] !== null)
          return (
            <div key={id} className={`hm-row${sel === id ? ' sel' : ''}`}>
              <button className="nm" onClick={() => onSelect(id)}>{prettyRegion(id)}</button>
              <div className="hm-cells" role="img" aria-label={`${prettyRegion(id)} monthly ${ind}`}>
                {series.map((p) => {
                  const v = p[ind]
                  return <i key={p.month} className={`hm-cell${v === null ? ' na' : ''}`} style={v === null ? undefined : { background: spiColor(v) }}
                    onMouseEnter={() => setHover({ id, month: p.month, v })} />
                })}
              </div>
              <span className="mono" style={{ textAlign: 'right', color: 'var(--text-2)' }}>{last ? last[ind]!.toFixed(2) : '—'}</span>
            </div>
          )
        })}
      </div>
      <div className="hm-axis"><div /><div>{years.map((y) => <span key={y}>{y}</span>)}</div><div style={{ textAlign: 'right' }}>latest</div></div>
    </div>
  )
}
