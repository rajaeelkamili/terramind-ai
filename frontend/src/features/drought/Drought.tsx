// Drought — a Stage page. The SPI stripes (26 years, one stripe per month) are the time cursor of the map; the
// chapters go from "now" to "where" (ranking), "over time" (a region's history and the Hovmöller), "outlook"
// (a precipitation-forecast benchmark, clearly marked as a model) and "method".
import { useQueries } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars, LineChart } from '../../charts/charts'
import { DIVERGING_RAMP, DRY_WET, spiColor } from '../../charts/scales'
import { Block, Chapter, Fact, Facts, Legend, PageHead, ProvenanceTag, Seg, Stage, StripesTimeline } from '../../components/kit'
import { Async, Callout, fmt, prettyRegion, useMission } from '../../components/ui'
import { useDrought, useDroughtRegion, useForecast, useRegionsGeo } from '../../hooks/useApi'
import { useSpiTimeline } from '../../hooks/useSpiTimeline'
import { useUrlChoice, useUrlValue } from '../../hooks/useUrlState'
import { GeoMap, type GeoOverlay } from '../../maps/GeoMap'
import { regionBounds, withValues } from '../../maps/regions'
import { api } from '../../services/api'
import type { DroughtRegion } from '../../types/api'
import { useI18n } from '../../app/i18n'

type Ind = 'spi3' | 'spi12'

export default function Drought() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('drought')
  const d = useDrought()
  const geo = useRegionsGeo()
  const fc = useForecast()
  const [chapter, setChapter] = useUrlChoice<string>('chapter', ['now', 'where', 'time', 'outlook', 'method'])
  const [selId, setSel] = useUrlValue('region')
  const sel = selId && d.data?.regions[selId] ? selId : null // only a region the data knows
  const [hover, setHover] = useState<string | null>(null)
  const [ind, setInd] = useUrlChoice<Ind>('indicator', ['spi3', 'spi12'])
  const region = useDroughtRegion(sel)
  const tl = useSpiTimeline(ind, true, useUrlValue('month'))

  const rows = useMemo(() => Object.entries(d.data?.regions ?? {}).sort((a, b) => (a[1][ind].value ?? 0) - (b[1][ind].value ?? 0)), [d.data, ind])
  const overlays: GeoOverlay[] = useMemo(() => geo.data
    ? [{ id: 'regions', data: withValues(geo.data, 'value', tl.data?.values ?? {}), kind: 'choropleth', property: 'value', opacity: 0.85, selectedId: hover ?? sel, ramp: 'diverging', origin: 'derived' }]
    : [], [geo.data, tl.data, sel, hover])
  const dryCount = rows.filter(([, r]) => (r.spi3.value ?? 0) <= -1).length
  const nat = d.data?.national_series ?? []
  const natLast = [...nat].reverse().find((p) => p.spi12_mean !== null) ?? null
  const indLabel = ind === 'spi3' ? 'SPI-3' : 'SPI-12'
  const pickRegion = (id: string) => { setSel(id); document.getElementById('ch-time')?.scrollIntoView({ block: 'start' }) }

  const chapters = [
    { id: 'now', label: fr ? 'Maintenant' : 'Now' },
    { id: 'where', label: fr ? 'Où' : 'Where' },
    { id: 'time', label: fr ? 'Dans le temps' : 'Over time' },
    { id: 'outlook', label: fr ? 'Prévision' : 'Outlook' },
    { id: 'method', label: fr ? 'Méthode' : 'Method' },
  ]

  return (
    <Stage hazard="drought" active={chapter} onActive={setChapter} chapters={chapters}
      map={<>
        <GeoMap overlays={overlays} bounds={chapter === 'time' && sel ? regionBounds(geo.data, sel) : undefined} padding={40}
          onFeatureClick={(id, p) => id === 'regions' && setSel(p.region_id)}
          tooltip={(id, p) => id === 'regions' ? <><div className="t-title">{prettyRegion(p.region_id)}</div><div className="t-row">{indLabel} · {tl.month?.slice(0, 7)} <b>{p.value == null ? '—' : fmt(p.value, 2)}</b></div></> : null} />
        {tl.month && <div className="map-stamp" aria-live="polite"><b>{tl.month.slice(0, 4)}</b><span>{tl.month.slice(5, 7)}</span></div>}
      </>}
      mapCaption={<><div className="sc-title"><span>{indLabel} · <span className="mono">{tl.month?.slice(0, 7) ?? '—'}</span></span><Seg size="sm" label={fr ? 'Indicateur' : 'Indicator'} value={ind} onChange={setInd} options={[['spi3', 'SPI-3'], ['spi12', 'SPI-12']]} /></div>
        <Legend ramp={DIVERGING_RAMP} lo={fr ? '−2 sec' : '−2 dry'} mid="0" hi={fr ? '+2 humide' : '+2 wet'} origin="derived" /></>}
      head={<PageHead photo="drought" kicker={<><i className="kchip" />{fr ? 'Sécheresse' : 'Drought'}</>}
        title={fr ? <>Il manque de la pluie. <em>Où&nbsp;?</em></> : <>Rain is missing. <em>Where?</em></>}
        lede={fr ? 'Chaque région comparée à ses trente dernières années de pluie. En dessous de −1, il a plu nettement moins que d’habitude. C’est un thermomètre, pas une prévision.' : 'Each region compared with its last thirty years of rain. Below −1, it rained clearly less than usual. It is a thermometer, not a forecast.'}
        question={mission.question} />}>

      <Async q={d} what={fr ? 'les indicateurs de sécheresse' : 'drought indicators'} h={320}>{(data) => (
        <>
          <Chapter id="now" n="01" title={fr ? 'Où en est le pays' : 'Where the country stands'}
            lede={fr ? 'Chaque trait de la frise est un mois de SPI-12 national. Cliquez un mois — ou lancez la lecture — et la carte suit.' : 'Each stripe is one month of national SPI-12. Click a month — or press play — and the map follows.'}>
            <Facts cols={3}>
              <Fact label={fr ? 'Régions avec SPI-3 ≤ −1' : 'Regions with SPI-3 ≤ −1'} value={`${dryCount} / ${rows.length}`} note={fr ? 'modérément sec ou pire' : 'moderately dry or worse'} origin="derived" source="NASA POWER" date={rows[0]?.[1].latest_month?.slice(0, 7)} size="lg" tone="drought" />
              <Fact label={fr ? 'SPI-12 national moyen' : 'National mean SPI-12'} value={fmt(natLast?.spi12_mean, 2)} spark={nat.slice(-48).map((p) => p.spi12_mean)} origin="derived" source="NASA POWER" date={natLast?.month?.slice(0, 7)} />
              <Fact label={fr ? 'Dernier mois complet' : 'Latest complete month'} value={rows[0]?.[1].latest_month?.slice(0, 7) ?? '—'} note={`${fr ? 'calculé le' : 'computed'} ${data.generated_at.slice(0, 10)}`} origin="derived" source="NASA POWER" />
            </Facts>
            <StripesTimeline series={nat.map((p) => ({ month: p.month, value: p.spi12_mean, n: p.regions }))} current={tl.month?.slice(0, 7) ?? null}
              onPick={tl.pick} playing={tl.isPlaying} onToggle={tl.toggle} speed={tl.speed} onSpeed={tl.setSpeed} />
          </Chapter>

          <Chapter id="where" n="02" title={fr ? 'Les régions, de la plus sèche à la plus humide' : 'Regions, driest to wettest'}
            lede={rows[0] ? (fr ? `${prettyRegion(rows[0][0])} affiche le ${indLabel} le plus bas : ${fmt(rows[0][1][ind].value, 2)} (${rows[0][1][ind].class ?? '—'}).` : `${prettyRegion(rows[0][0])} shows the lowest ${indLabel}: ${fmt(rows[0][1][ind].value, 2)} (${rows[0][1][ind].class ?? '—'}).`) : undefined}>
            <Block title={`${fr ? 'Classement' : 'Ranking'} · ${indLabel}`} note={fr ? 'Survolez une ligne pour la repérer sur la carte ; cliquez pour son historique.' : 'Hover a row to find it on the map; click for its history.'}
              tools={<Seg size="sm" label={fr ? 'Indicateur' : 'Indicator'} value={ind} onChange={setInd} options={[['spi3', 'SPI-3'], ['spi12', 'SPI-12']]} />}
              foot={<ProvenanceTag type="derived" source="NASA POWER" date={rows[0]?.[1].latest_month?.slice(0, 7)} />}>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>{fr ? 'Région' : 'Region'}</th><th className="num">SPI-3</th><th>{fr ? 'Classe' : 'Class'}</th><th className="num">SPI-12</th><th className="num">{fr ? 'Anom. T °C' : 'T anom °C'}</th></tr></thead>
                  <tbody>{rows.map(([id, r]) => (
                    <tr key={id} className={id === sel ? 'click on' : 'click'} tabIndex={0}
                      onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(id)} onBlur={() => setHover(null)}
                      onClick={() => pickRegion(id)} onKeyDown={(e) => e.key === 'Enter' && pickRegion(id)}>
                      <td><span className="spi-dot" style={{ background: r[ind].value == null ? undefined : spiColor(r[ind].value!) }} />{prettyRegion(id)}</td>
                      <td className="num">{fmt(r.spi3.value, 2)}</td>
                      <td>{r.spi3.class ?? '—'}{(r.unreliable_months_fraction_spi3 ?? 0) > 0.3 && <span className="badge warning" title={fr ? 'Beaucoup de mois quasi sans pluie : SPI moins fiable' : 'Many months with near-zero precipitation; SPI less reliable'} style={{ marginLeft: 6 }}>{fr ? 'aride' : 'arid'}</span>}</td>
                      <td className="num">{fmt(r.spi12.value, 2)}</td><td className="num">{fmt(r.temp_anomaly_c, 2)}</td>
                    </tr>))}
                  </tbody>
                </table>
              </div>
            </Block>
          </Chapter>

          <Chapter id="time" n="03" title={sel ? (fr ? `${prettyRegion(sel)} sur quinze ans` : `${prettyRegion(sel)} over fifteen years`) : (fr ? 'Le pays sur vingt ans' : 'The country over twenty years')}
            lede={fr ? 'Les bandes ocre marquent les seuils sec (−1), sévère (−1,5) et extrême (−2).' : 'Ochre bands mark the dry (−1), severe (−1.5) and extreme (−2) thresholds.'}>
            <Block title={sel ? (fr ? 'SPI-3 et SPI-12 mensuels' : 'Monthly SPI-3 and SPI-12') : (fr ? 'SPI-12 national (moyenne des 12 régions)' : 'National SPI-12 (mean of 12 regions)')}
              tools={sel ? <span className="row" style={{ gap: 12 }}><Link to={`/region/${sel}`}>{fr ? 'Fiche région' : 'Region page'} →</Link><button className="link-btn" onClick={() => setSel(null)}>{fr ? 'Revenir au national' : 'Back to national'}</button></span> : undefined}>
              {sel ? (
                <Async q={region} what={fr ? 'la série régionale' : 'region series'} h={260}>{(r) => {
                  const s = (r.series ?? []).slice(-180)
                  return <LineChart x={s.map((p) => p.month)} zeroLine bands={DRY_WET} height={260}
                    series={[{ key: 'spi3', label: 'SPI-3', color: 'var(--series-1)', values: s.map((p) => p.spi3) }, { key: 'spi12', label: 'SPI-12', color: 'var(--drought-mark)', values: s.map((p) => p.spi12) }]} />
                }}</Async>
              ) : (
                <LineChart x={nat.slice(-240).map((p) => p.month)} zeroLine bands={DRY_WET} height={260} series={[{ key: 'n', label: fr ? 'SPI-12 national' : 'National SPI-12', color: 'var(--drought)', values: nat.slice(-240).map((p) => p.spi12_mean) }]} />
              )}
            </Block>
            <Block title={fr ? `Hovmöller · ${indLabel} par région et par mois` : `Hovmöller · ${indLabel} by region and month`}
              note={fr ? 'Dix dernières années · régions triées de la plus sèche à la plus humide · hachuré = pas de valeur' : 'Last ten years · regions sorted driest to wettest · hatched = no value'}
              foot={<><Legend ramp={DIVERGING_RAMP} lo="−2" mid="0" hi="+2" origin="derived" /><ProvenanceTag type="derived" source="NASA POWER" /></>}>
              <Hovmoller ids={rows.map(([id]) => id)} ind={ind} sel={sel} onSelect={setSel} fr={fr} />
            </Block>
          </Chapter>

          <Chapter id="outlook" n="04" title={fr ? 'Peut-on prévoir la pluie du mois prochain ?' : 'Can next month’s rain be forecast?'}
            lede={fr ? 'Banc d’essai sur une période réservée : erreur absolue moyenne de chaque méthode. Ce sont des estimations de modèles, pas des observations.' : 'Benchmark on a held-out period: mean absolute error of each method. These are model estimates, not observations.'}>
            <Async q={fc} what={fr ? 'le banc d’essai' : 'forecast benchmark'} h={200}>{(f) => (
              <Block title={f.task} foot={<><ProvenanceTag type="model" source={fr ? 'rétro-test' : 'backtest'} /><span>{f.interpretation}</span></>}>
                <Facts cols={2}>
                  <Fact label={fr ? 'Meilleure méthode' : 'Best method'} value={f.best_model} origin="model" />
                  <Fact label={fr ? 'Gain d’EAM vs climatologie' : 'MAE skill vs climatology'} value={fmt(f.mae_skill_vs_climatology[f.best_model] * 100, 1)} unit="%" origin="model" />
                </Facts>
                <div style={{ marginTop: 18 }}>
                  <Bars format={(v) => `${v.toFixed(2)} mm`} items={Object.entries(f.metrics).sort((a, b) => a[1].mae - b[1].mae).map(([k, m]) => ({ label: k, sub: `RMSE ${m.rmse.toFixed(1)} · bias ${m.bias.toFixed(1)} · n=${m.n}`, value: m.mae, color: k === f.best_model ? 'var(--drought-mark)' : 'var(--rule-2)' }))} />
                </div>
              </Block>
            )}</Async>
          </Chapter>

          <Chapter id="method" n="05" title={fr ? 'Méthode et limites' : 'Method and limits'}>
            <div className="method"><p>{data.method}</p><ul>{data.limitations.map((l) => <li key={l}>{l}</li>)}</ul></div>
            <Callout>{fr ? 'L’impact de la sécheresse (pertes agricoles, stress hydrique) n’est pas modélisé : il faudrait l’humidité du sol et des données de cultures, pas encore ingérées.' : 'Drought impact (crop loss, water-supply stress) is not modelled: it needs soil moisture and crop data that are not yet ingested.'}</Callout>
            <Block title={fr ? 'Jeux de données sources' : 'Source datasets'}>
              <div className="row wrap">{data.source_datasets.map((s) => <Link key={s} className="tag" to={`/data?dataset=${encodeURIComponent(s)}`}>{s}</Link>)}</div>
            </Block>
          </Chapter>
        </>
      )}</Async>
    </Stage>
  )
}

/** Region × month heatmap of SPI on a fixed −2..+2 diverging scale. Data: one /drought/regions/{id} call per region. */
function Hovmoller({ ids, ind, sel, onSelect, fr }: { ids: string[]; ind: Ind; sel: string | null; onSelect: (id: string) => void; fr: boolean }) {
  const qs = useQueries({ queries: ids.map((id) => ({ queryKey: ['drought', id], queryFn: () => api<DroughtRegion>(`/drought/regions/${id}`), retry: false })) })
  const [hover, setHover] = useState<{ id: string; month: string; v: number | null } | null>(null)
  const loading = qs.some((q) => q.isLoading)
  const months = (qs.find((q) => q.data?.series)?.data?.series ?? []).slice(-120).map((p) => p.month)
  if (loading) return <div className="skeleton" style={{ height: 12 * 20 + 20 }} />
  const years = months.filter((m) => m.slice(5, 7) === '01').map((m) => m.slice(0, 4))
  return (
    <div>
      <div className="hm-read mono" aria-live="polite">
        {hover ? <span><b>{prettyRegion(hover.id)}</b> · {hover.month.slice(0, 7)} · {ind.toUpperCase()} <b>{hover.v === null ? (fr ? 'pas de valeur' : 'no value') : hover.v.toFixed(2)}</b></span> : (fr ? 'Survolez une case pour lire sa valeur.' : 'Hover a cell to read its value.')}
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
                  return <i key={p.month} className={`hm-cell${v === null ? ' na' : ''}`} style={v === null ? undefined : { background: spiColor(v) }} onMouseEnter={() => setHover({ id, month: p.month, v })} />
                })}
              </div>
              <span className="mono hm-last">{last ? last[ind]!.toFixed(2) : '—'}</span>
            </div>
          )
        })}
      </div>
      <div className="hm-axis"><div /><div>{years.map((y) => <span key={y}>{y}</span>)}</div><div style={{ textAlign: 'right' }}>{fr ? 'dernier' : 'latest'}</div></div>
    </div>
  )
}
