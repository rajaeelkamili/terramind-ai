// Temporal — one region's climate record as a dossier. The region list is the primary control (a strip of the 12
// regions, not a dropdown), the time window the second; every series below follows both.
import { useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { ColumnBars, LineChart } from '../../charts/charts'
import { Block, Dossier, PageHead, ProvenanceTag, Sec, Seg } from '../../components/kit'
import { Async, Callout, prettyRegion, useMission } from '../../components/ui'
import { useDroughtRegion, useFireRegion, useRegions } from '../../hooks/useApi'
import { useI18n } from '../../app/i18n'

const RANGES = { '5y': 60, '15y': 180, '30y': 360, all: 10_000 } as const
type Range = keyof typeof RANGES

export default function Temporal() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('temporal')
  const regions = useRegions()
  const [params, setParams] = useSearchParams()
  const region = params.get('region') ?? regions.data?.[0]?.id ?? null
  const d = useDroughtRegion(region)
  const f = useFireRegion(region)
  const [range, setRange] = useState<Range>('15y')
  const sections = [
    { id: 'rain', label: fr ? 'Précipitations' : 'Precipitation' },
    { id: 'indices', label: 'Indices' },
    { id: 'heat', label: fr ? 'Température et feu' : 'Heat and fire' },
  ]

  return (
    <Dossier sections={sections} head={<>
      <PageHead kicker={fr ? 'Analyse temporelle · par région' : 'Temporal analysis · per region'}
        title={region ? prettyRegion(region) : (fr ? 'Région' : 'Region')}
        lede={fr ? 'Précipitations mensuelles NASA POWER (~0,5°), indices standardisés, anomalies de température et météo du feu quotidienne. Moyennes sur la région : une valeur au village peut différer.' : 'NASA POWER monthly precipitation (~0.5°), standardized indices, temperature anomalies and daily fire weather. Area means: a value at a given village can differ.'}
        question={mission.question} />
      <div className="region-strip" role="radiogroup" aria-label={fr ? 'Région' : 'Region'}>
        {regions.isLoading && <div className="skeleton" style={{ height: 34, width: '100%' }} />}
        {regions.data?.map((r) => (
          <button key={r.id} role="radio" aria-checked={r.id === region} onClick={() => setParams({ region: r.id })}>{r.name}</button>
        ))}
      </div>
      <div className="row wrap" style={{ marginTop: 14 }}>
        <span className="faint" style={{ fontSize: 13 }}>{fr ? 'Fenêtre' : 'Window'}</span>
        <Seg label={fr ? 'Fenêtre temporelle' : 'Time window'} value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((k) => [k, k === 'all' ? (fr ? 'tout' : 'all') : k.replace('y', fr ? ' ans' : ' yrs')] as const)} />
      </div>
    </>}>
      <Async q={d} what={fr ? 'les séries climatiques' : 'climate series'} h={360}>{(r) => {
        const s = (r.series ?? []).slice(-RANGES[range])
        const x = s.map((p) => p.month)
        const annual = Object.entries(r.annual_precip_mm ?? {}).sort(([a], [b]) => a.localeCompare(b)).slice(-30)
        return (
          <>
            <Sec id="rain" title={fr ? 'Précipitations' : 'Precipitation'} note={fr ? 'mm par mois et totaux annuels' : 'mm per month and annual totals'}>
              <Block foot={<ProvenanceTag type="observed" source="NASA POWER" />}>
                <LineChart x={x} height={240} area formatY={(v) => v.toFixed(0)} series={[{ key: 'p', label: fr ? 'Précipitations' : 'Precipitation', color: 'var(--flood)', values: s.map((p) => p.precip_mm) }]} />
              </Block>
              <Block title={fr ? 'Totaux annuels' : 'Annual totals'} note={fr ? 'Années complètes uniquement' : 'Complete years only'}>
                {annual.length ? <ColumnBars data={annual.map(([y, v]) => ({ label: y.slice(2), value: v }))} format={(v) => `${v.toFixed(0)} mm`} height={170} color="var(--flood)" /> : <p className="faint">{fr ? 'Non disponible.' : 'Not available.'}</p>}
              </Block>
            </Sec>
            <Sec id="indices" title={fr ? 'Indice de précipitations standardisé' : 'Standardized Precipitation Index'} note={fr ? 'loi gamma par mois calendaire, 1991–2020' : 'gamma fit per calendar month, 1991–2020'}>
              <Block foot={<ProvenanceTag type="derived" source="NASA POWER" />}>
                <LineChart x={x} height={240} zeroLine series={[{ key: 's3', label: 'SPI-3', color: 'var(--series-1)', values: s.map((p) => p.spi3) }, { key: 's12', label: 'SPI-12', color: 'var(--drought-mark)', values: s.map((p) => p.spi12) }]} />
              </Block>
              {(r.unreliable_months_fraction_spi3 ?? 0) > 0.3 && <Callout kind="warning">{fr ? 'Beaucoup de mois quasi sans pluie dans cette région : le SPI y est fragile, à lire avec les totaux bruts.' : 'This region has many months with near-zero precipitation; SPI is fragile there and should be read alongside raw totals.'}</Callout>}
            </Sec>
            <Sec id="heat" title={fr ? 'Température et météo du feu' : 'Temperature and fire weather'}>
              <div className="two">
                <Block title={fr ? 'Anomalie de température' : 'Temperature anomaly'} note={fr ? '°C vs climatologie 1991–2020' : '°C vs 1991–2020 climatology'} foot={<ProvenanceTag type="derived" source="NASA POWER" />}>
                  <LineChart x={x} height={200} zeroLine formatY={(v) => v.toFixed(1)} series={[{ key: 't', label: fr ? 'Anomalie T' : 'T anomaly', color: 'var(--fire)', values: s.map((p) => p.t_anom) }]} />
                </Block>
                <Block title={fr ? 'Indice Hot-Dry-Windy quotidien' : 'Daily Hot-Dry-Windy index'} note={fr ? '365 derniers jours' : 'Last 365 days'} foot={<ProvenanceTag type="derived" source="NASA POWER" />}>
                  <Async q={f} what={fr ? 'la météo du feu' : 'fire weather'} h={200}>{(fw) => {
                    const ss = (fw.series ?? []).slice(-365)
                    return <LineChart x={ss.map((p) => p.date)} height={200} formatY={(v) => v.toFixed(0)} series={[{ key: 'h', label: 'HDW', color: 'var(--fire)', values: ss.map((p) => p.hdw) }]} />
                  }}</Async>
                </Block>
              </div>
            </Sec>
          </>
        )
      }}</Async>
    </Dossier>
  )
}
