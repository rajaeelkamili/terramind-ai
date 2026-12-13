import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ColumnBars, LineChart } from '../../charts/charts'
import { Async, Callout, OriginBadge, Panel, prettyRegion, Mission } from '../../components/ui'
import { useDroughtRegion, useFireRegion, useRegions } from '../../hooks/useApi'

const RANGES = { '5y': 60, '15y': 180, '30y': 360, all: 10_000 } as const
type Range = keyof typeof RANGES

export default function Temporal() {
  const regions = useRegions()
  const [params, setParams] = useSearchParams()
  const region = params.get('region') ?? regions.data?.[0]?.id ?? null
  const d = useDroughtRegion(region)
  const f = useFireRegion(region)
  const [range, setRange] = useState<Range>('15y')
  useEffect(() => { document.title = `Temporal · ${region ?? ''} · TerraMind AI` }, [region])

  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Temporal analysis · per region</div>
          <h2>{region ? prettyRegion(region) : 'Region'} — climate record</h2>
          <p>Monthly precipitation from NASA POWER (MERRA-2-based, ~0.5°), standardized indices and temperature anomalies, plus the daily fire-weather record. All series are area-means of ingested gridded products — values at a specific village can differ.</p>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <select aria-label="Region" value={region ?? ''} onChange={(e) => setParams({ region: e.target.value })}>
            {regions.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <div className="seg">{(Object.keys(RANGES) as Range[]).map((k) => <button key={k} aria-pressed={range === k} onClick={() => setRange(k)}>{k}</button>)}</div>
        </div>
      </div>
      <Mission k="temporal" />
      <Async q={d} what="climate series" h={360}>{(r) => {
        const s = (r.series ?? []).slice(-RANGES[range])
        const x = s.map((p) => p.month)
        const annual = Object.entries(r.annual_precip_mm ?? {}).sort().slice(-30)
        return (
          <div className="grid cols-12">
            <Panel className="span-12" title="Monthly precipitation" subtitle="mm / month" foot={<OriginBadge origin="observed" />}>
              <LineChart x={x} height={220} area formatY={(v) => v.toFixed(0)} series={[{ key: 'p', label: 'Precipitation', color: 'var(--series-1)', values: s.map((p) => p.precip_mm) }]} />
            </Panel>
            <Panel className="span-6" title="Standardized Precipitation Index" subtitle="SPI-3 and SPI-12 (gamma fit per calendar month, 1991–2020)" foot={<OriginBadge origin="derived" />}>
              <LineChart x={x} height={220} zeroLine series={[{ key: 's3', label: 'SPI-3', color: 'var(--series-1)', values: s.map((p) => p.spi3) }, { key: 's12', label: 'SPI-12', color: 'var(--series-2)', values: s.map((p) => p.spi12) }]} />
            </Panel>
            <Panel className="span-6" title="Temperature anomaly" subtitle="°C vs 1991–2020 monthly climatology" foot={<OriginBadge origin="derived" />}>
              <LineChart x={x} height={220} zeroLine formatY={(v) => v.toFixed(1)} series={[{ key: 't', label: 'T anomaly', color: 'var(--series-2)', values: s.map((p) => p.t_anom) }]} />
            </Panel>
            <Panel className="span-6" title="Annual precipitation totals" subtitle="Complete years only">
              {annual.length ? <ColumnBars data={annual.map(([y, v]) => ({ label: y.slice(2), value: v }))} format={(v) => `${v.toFixed(0)} mm`} height={170} /> : <div className="faint">Not available.</div>}
            </Panel>
            <Panel className="span-6" title="Daily Hot-Dry-Windy index" subtitle="Last 365 days" foot={<OriginBadge origin="derived" />}>
              <Async q={f} what="fire weather" h={170}>{(fw) => {
                const ss = (fw.series ?? []).slice(-365)
                return <LineChart x={ss.map((p) => p.date)} height={170} formatY={(v) => v.toFixed(0)} series={[{ key: 'h', label: 'HDW', color: 'var(--series-5)', values: ss.map((p) => p.hdw) }]} />
              }}</Async>
            </Panel>
            {(r.unreliable_months_fraction_spi3 ?? 0) > 0.3 && <div className="span-12"><Callout kind="warning">This region has many months with near-zero precipitation; SPI is statistically fragile there and should be read alongside raw totals.</Callout></div>}
          </div>
        )
      }}</Async>
    </div>
  )
}
