import { Fragment, useMemo, useState } from "react"
import { Link } from 'react-router-dom'
import { ColumnBars, LineChart } from '../../charts/charts'
import { Async, Callout, OriginBadge, Panel, Stat, fmt, prettyRegion, Mission } from '../../components/ui'
import { useFire, useFireRegion, useFirms, useRegionsGeo } from '../../hooks/useApi'
import { GeoMap, type GeoOverlay } from '../../maps/GeoMap'
import { DomainBackdrop } from '../../components/DomainBackdrop'

export default function Fire() {
  const f = useFire()
  const firms = useFirms()
  const geo = useRegionsGeo()
  const [sel, setSel] = useState<string | null>(null)
  const [pt, setPt] = useState<Record<string, any> | null>(null)
  const w = useFireRegion(sel)
  const overlays: GeoOverlay[] = useMemo(() => {
    const o: GeoOverlay[] = []
    if (geo.data) o.push({ id: 'regions', data: geo.data, kind: 'outline', selectedId: sel })
    if (firms.data) o.push({ id: 'firms', data: firms.data, kind: 'points' })
    return o
  }, [geo.data, firms.data, sel])

  return (
    <div className="page">
      <div className="hero">
        <DomainBackdrop domain="fire" />
        <div>
          <div className="eyebrow">Wildfire · active-fire observations and fire weather</div>
          <h2>What satellites detected, and how fire-prone the weather has been</h2>
          <p>NASA FIRMS thermal anomalies are <strong>observations</strong> of heat at overpass time — they include agricultural burning, industrial heat sources and gas flares, not only wildfires. Fire weather (Hot-Dry-Windy index) describes atmospheric conditions, <strong>not predicted fires</strong>.</p>
        </div>
        <div className="row"><OriginBadge origin="observed" /><OriginBadge origin="derived" /></div>
      </div>
      <Mission k="fire" />
      <Async q={f} what="fire data" h={300}>{(data) => {
        const byDay = Object.entries(data.firms.by_day).sort()
        const regs = Object.entries(data.regions).sort((a, b) => b[1].hdw_percentile_in_record - a[1].hdw_percentile_in_record)
        return (
          <>
            <div className="grid cols-12" style={{ marginBottom: 16 }}>
              <div className="span-3"><Stat label="FIRMS detections · last 7 days" value={data.firms.detections} meta={<span className="faint">fetched {data.firms.acquired_at?.slice(0, 16).replace('T', ' ')} UTC</span>} /></div>
              <div className="span-3"><Stat label="Total fire radiative power" value={fmt(data.firms.frp_total_mw, 0)} unit="MW" meta={<span className="faint">sum over detections</span>} /></div>
              <div className="span-3"><Stat label="Sensors" value={Object.keys(data.firms.by_sensor).length} meta={Object.entries(data.firms.by_sensor).map(([k, v]) => <span key={k} className="faint">{k}: {v}</span>)} /></div>
              <div className="span-3"><Stat label="Fire-occurrence model" value={data.susceptibility_model.status.replace(/_/g, ' ')} meta={<span className="faint">{data.susceptibility_model.reason.slice(0, 90)}…</span>} /></div>
            </div>
            <div className="grid cols-12">
              <Panel className="span-8" flush title="Active-fire detections (7 days) · NASA FIRMS" subtitle="Click a detection for its attributes, a region for its fire-weather history"
                foot={<><span className="row" style={{ gap: 6 }}><i className="swatch" style={{ background: 'var(--dom-fire)', borderRadius: 99 }} />detection (size ∝ FRP)</span><span>Snapshot from public 7-day feeds; detection ≠ confirmed wildfire.</span></>}>
                <div className="map-wrap" style={{ height: 480, border: 0, borderRadius: 0 }}>
                  <GeoMap basemap="dark" overlays={overlays} onFeatureClick={(id, p) => { if (id === 'firms') setPt(p); if (id === 'regions') setSel(p.region_id) }} />
                </div>
              </Panel>
              <div className="span-4 stack" style={{ gap: 16 }}>
                <Panel title="Detections per day">
                  {byDay.length ? <ColumnBars data={byDay.map(([k, v]) => ({ label: k.slice(5), value: v }))} color="var(--dom-fire)" /> : <div className="faint">No detections in the current 7-day window.</div>}
                </Panel>
                <Panel title="Selected detection">
                  {pt ? <dl className="kv">{Object.entries(pt).filter(([k]) => !['region_id'].includes(k)).slice(0, 12).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></Fragment>)}</dl> : <div className="faint">Click a point on the map.</div>}
                </Panel>
              </div>
              <Panel className="span-5" title="Fire weather by region" subtitle="Mean HDW over the last 7 days, as a percentile of the region's own record">
                <div className="table-wrap" style={{ maxHeight: 360 }}>
                  <table className="data"><thead><tr><th>Region</th><th className="num">HDW (7d)</th><th className="num">Percentile</th><th className="num">FIRMS 7d</th></tr></thead>
                    <tbody>{regs.map(([id, r]) => (
                      <tr key={id} className={id === sel ? 'selected' : ''} style={{ cursor: 'pointer' }} onClick={() => setSel(id)}>
                        <td>{prettyRegion(id)}</td><td className="num">{fmt(r.hdw_last7_mean, 1)}</td><td className="num">{fmt(r.hdw_percentile_in_record, 0)}</td><td className="num">{data.firms.by_region[id] ?? 0}</td>
                      </tr>))}
                    </tbody></table>
                </div>
              </Panel>
              <Panel className="span-7" title={sel ? `${prettyRegion(sel)} — daily Hot-Dry-Windy index` : 'Daily Hot-Dry-Windy index'} subtitle="Proxy from NASA POWER surface daily data (Srock et al. 2018 use the lowest 500 hPa)">
                {sel ? <Async q={w} what="fire weather" h={240}>{(r) => {
                  const s = (r.series ?? []).slice(-365)
                  return <LineChart x={s.map((p) => p.date)} height={240} formatY={(v) => v.toFixed(0)} series={[{ key: 'hdw', label: 'HDW', color: 'var(--dom-fire)', values: s.map((p) => p.hdw) }]} />
                }}</Async> : <div className="faint" style={{ padding: 30, textAlign: 'center' }}>Select a region.</div>}
              </Panel>
              <Panel className="span-12" title="Method & limitations">
                <p className="faint" style={{ marginTop: 0 }}>{data.method}</p>
                <ul style={{ paddingLeft: 18, color: 'var(--text-2)', fontSize: 12.5 }}>{data.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
                <div className="row wrap">{data.source_datasets.map((s) => <Link key={s} className="badge neutral" to={`/data?dataset=${encodeURIComponent(s)}`}>{s}</Link>)}</div>
              </Panel>
            </div>
            <div style={{ marginTop: 16 }}><Callout kind="warning">No wildfire-occurrence prediction model is offered. {data.susceptibility_model.reason}</Callout></div>
          </>
        )
      }}</Async>
    </div>
  )
}
