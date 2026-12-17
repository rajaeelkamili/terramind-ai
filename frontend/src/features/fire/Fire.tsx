// Wildfire — a Stage page. Chapter 1 shows what satellites detected (FIRMS points); chapter 2 colours the regions by
// fire weather (HDW percentile of each region's own record); chapter 3 frames one region and its daily history;
// chapter 4 says how it was made and what it cannot say. The map follows the chapter being read.
import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ColumnBars, LineChart } from '../../charts/charts'
import { HEAT_RAMP } from '../../charts/scales'
import { Block, Chapter, Fact, Facts, Legend, PageHead, ProvenanceTag, Seg, Stage } from '../../components/kit'
import { Async, Callout, ErrorState, fmt, prettyRegion, useMission } from '../../components/ui'
import { useFire, useFireRegion, useFirms, useRegionsGeo } from '../../hooks/useApi'
import { useUrlChoice, useUrlValue } from '../../hooks/useUrlState'
import { GeoMap, type GeoOverlay } from '../../maps/GeoMap'
import { hexBins } from '../../maps/hexbin'
import { regionBounds, withValues } from '../../maps/regions'
import { useI18n } from '../../app/i18n'

export default function Fire() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('fire')
  const f = useFire()
  const firms = useFirms()
  const geo = useRegionsGeo()
  const [chapter, setChapter] = useUrlChoice<string>('chapter', ['now', 'where', 'history', 'method'])
  const [selId, setSel] = useUrlValue('region')
  const sel = selId && f.data?.regions[selId] ? selId : null // only a region the data knows
  const [hover, setHover] = useState<string | null>(null)
  const [pt, setPt] = useState<Record<string, any> | null>(null)
  const w = useFireRegion(sel)
  // chapter 1 can show the detections as 3D columns: counts per 25 km hexagon (a derived summary of the same points)
  const [view, setView] = useUrlChoice('view', ['points', 'columns'])
  const bins = useMemo(() => (firms.data ? hexBins(firms.data, 25) : null), [firms.data])
  const binMax = useMemo(() => Math.max(1, ...(bins?.features.map((f) => f.properties.count) ?? [1])), [bins])
  const cols = view === 'columns' && chapter === 'now' && !!bins
  // phones: the map is a short wide band and Morocco is tall, so every pixel of margin and tilt costs zoom
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches

  const pct = useMemo(() => Object.fromEntries(Object.entries(f.data?.regions ?? {}).map(([k, r]) => [k, r.hdw_percentile_in_record])), [f.data])
  const overlays: GeoOverlay[] = useMemo(() => {
    const o: GeoOverlay[] = []
    if (!geo.data) return o
    const weather = chapter === 'where' || chapter === 'history'
    if (weather && f.data) o.push({ id: 'regions', data: withValues(geo.data, 'pct', pct), kind: 'choropleth', property: 'pct', ramp: 'heat', origin: 'derived', opacity: 0.72, selectedId: hover ?? sel })
    else o.push({ id: 'regions', data: geo.data, kind: 'outline', selectedId: hover ?? sel })
    if (cols) o.push({ id: 'hex', data: bins, kind: 'columns', property: 'count', origin: 'derived', vmax: binMax, heightPerUnit: Math.round(160000 / binMax), opacity: 0.92 })
    else if (firms.data && chapter !== 'method') o.push({ id: 'firms', data: firms.data, kind: 'points', opacity: weather ? 0.55 : 0.95 })
    return o
  }, [geo.data, firms.data, f.data, pct, chapter, sel, hover, cols, bins, binMax])
  const bounds = chapter === 'history' && sel ? regionBounds(geo.data, sel) : undefined

  const chapters = [
    { id: 'now', label: fr ? 'Détections' : 'Detections' },
    { id: 'where', label: fr ? 'Météo du feu' : 'Fire weather' },
    { id: 'history', label: fr ? 'Historique' : 'History' },
    { id: 'method', label: fr ? 'Méthode' : 'Method' },
  ]

  const caption = chapter === 'where' || chapter === 'history'
    ? <><div className="sc-title">{fr ? 'Percentile HDW, 7 derniers jours' : 'HDW percentile, last 7 days'}</div><Legend ramp={HEAT_RAMP} lo="0" mid="50" hi="100" origin="derived" /><div className="faint" style={{ marginTop: 6 }}>{fr ? 'Rang dans l’historique propre à chaque région · points : détections FIRMS' : 'Rank within each region’s own record · dots: FIRMS detections'}</div></>
    : <><div className="sc-title"><span>{fr ? 'Détections FIRMS, 7 jours' : 'FIRMS detections, 7 days'}</span>{chapter === 'now' && <Seg size="sm" label={fr ? 'Affichage' : 'View'} value={view} onChange={setView} options={[['points', fr ? 'Points' : 'Dots'], ['columns', fr ? 'Colonnes 3D' : '3D columns']]} />}</div>
      {cols
        ? <><Legend ramp={HEAT_RAMP} lo="1" hi={String(binMax)} origin="derived" /><div className="faint" style={{ marginTop: 6 }}>{fr ? 'Nombre de détections par hexagone de 25 km — hauteur proportionnelle au nombre' : 'Detections per 25 km hexagon — height proportional to the count'}</div></>
        : <span className="row" style={{ gap: 8 }}><i className="swatch" style={{ background: 'var(--fire)', borderRadius: 99 }} />{fr ? 'anomalie thermique (taille ∝ PRF)' : 'thermal anomaly (size ∝ FRP)'}</span>}</>

  return (
    <Stage hazard="fire" active={chapter} onActive={setChapter} chapters={chapters} mapCaption={caption}
      map={<GeoMap overlays={overlays} bounds={bounds} padding={narrow ? 14 : 40} pitch={cols ? (narrow ? 40 : 55) : 0}
        onFeatureClick={(id, p) => { if (id === 'firms') { setPt(p); setChapter('now') } if (id === 'regions') setSel(p.region_id) }}
        tooltip={(id, p) => id === 'hex' ? <><div className="t-title">{fr ? `${p.count} détection${p.count > 1 ? 's' : ''}` : `${p.count} detection${p.count > 1 ? 's' : ''}`}</div><div className="t-row">{fr ? 'PRF max' : 'max FRP'} <b>{p.frp_max} MW</b></div><div className="t-row faint">{fr ? 'hexagone de 25 km, 7 jours' : '25 km hexagon, 7 days'}</div></> : id === 'regions' ? <><div className="t-title">{prettyRegion(p.region_id)}</div>{p.pct != null && <div className="t-row">HDW percentile <b>{fmt(p.pct, 0)}</b></div>}</> : id === 'firms' ? <><div className="t-title">{p.acq_date ?? 'FIRMS'}</div>{p.frp != null && <div className="t-row">FRP <b>{p.frp} MW</b></div>}</> : null} />}
      head={<PageHead photo="fire" kicker={<><i className="kchip" />{fr ? 'Feux de forêt' : 'Wildfire'}</>}
        title={fr ? <>Le feu, <em>vu de l’espace</em></> : <>Fire, <em>seen from space</em></>}
        lede={fr ? 'Chaque point est une chaleur anormale repérée par satellite cette semaine — brûlis agricoles et usines compris. À côté : où l’air chaud, sec et venteux rend le feu plus facile.' : 'Every dot is unusual heat spotted from space this week — farm burning and factories included. Alongside: where hot, dry, windy air makes fire easier.'}
        question={mission.question} />}>

      <Async q={f} what={fr ? 'les données feu' : 'fire data'} h={320}>{(data) => {
        const byDay = Object.entries(data.firms.by_day).sort(([a], [b]) => a.localeCompare(b))
        const regs = Object.entries(data.regions).sort((a, b) => b[1].hdw_percentile_in_record - a[1].hdw_percentile_in_record)
        const top = regs[0]
        return (
          <>
            <Chapter id="now" n="01" title={fr ? 'Ce qui a été détecté cette semaine' : 'What was detected this week'}
              lede={fr ? 'Chaque point est une anomalie thermique repérée par VIIRS ou MODIS. Cliquez-en un pour ses attributs bruts.' : 'Each dot is a thermal anomaly picked up by VIIRS or MODIS. Click one for its raw attributes.'}>
              <Facts cols={3}>
                <Fact label={fr ? 'Détections, 7 jours' : 'Detections, 7 days'} value={data.firms.detections} origin="observed" source="NASA FIRMS" date={data.firms.acquired_at} size="lg" tone="fire" />
                <Fact label={fr ? 'Puissance radiative totale' : 'Total radiative power'} value={fmt(data.firms.frp_total_mw, 0)} unit="MW" origin="observed" source="NASA FIRMS" />
                <Fact label={fr ? 'Capteurs' : 'Sensors'} value={Object.keys(data.firms.by_sensor).length} note={Object.entries(data.firms.by_sensor).map(([k, v]) => `${k} ${v}`).join(' · ')} origin="observed" source="VIIRS / MODIS" />
              </Facts>
              <Block title={fr ? 'Détections par jour' : 'Detections per day'} note={fr ? 'Fenêtre glissante de 7 jours du flux public' : 'Rolling 7-day window of the public feed'}>
                {byDay.length ? <ColumnBars data={byDay.map(([k, v]) => ({ label: k.slice(5), value: v }))} color="var(--fire)" /> : <p className="faint">{fr ? 'Aucune détection dans la fenêtre actuelle.' : 'No detections in the current window.'}</p>}
              </Block>
              <Block title={fr ? 'Détection sélectionnée' : 'Selected detection'}>
                {pt ? <dl className="kv">{Object.entries(pt).filter(([k]) => k !== 'region_id').slice(0, 12).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></Fragment>)}</dl>
                  : <p className="faint" style={{ margin: 0 }}>{fr ? 'Cliquez un point sur la carte.' : 'Click a dot on the map.'}</p>}
              </Block>
            </Chapter>

            <Chapter id="where" n="02" title={fr ? 'Où l’atmosphère est inhabituellement propice' : 'Where the air is unusually fire-prone'}
              lede={top ? (fr ? `${prettyRegion(top[0])} est au ${fmt(top[1].hdw_percentile_in_record, 0)}e percentile de son propre historique — la valeur la plus haute du pays cette semaine.` : `${prettyRegion(top[0])} sits at the ${fmt(top[1].hdw_percentile_in_record, 0)}th percentile of its own record — the highest in the country this week.`) : undefined}>
              <Block title={fr ? 'Météo du feu par région' : 'Fire weather by region'} note={fr ? 'Moyenne HDW sur 7 jours, en percentile de l’historique de la région. Survolez une ligne pour la repérer ; cliquez pour son historique.' : 'Mean HDW over 7 days, as a percentile of the region’s record. Hover a row to find it; click for its history.'}
                foot={<ProvenanceTag type="derived" source="NASA POWER" />}>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>{fr ? 'Région' : 'Region'}</th><th className="num">{fr ? 'HDW 7 j' : 'HDW 7 d'}</th><th className="num">Percentile</th><th className="num">{fr ? 'FIRMS 7 j' : 'FIRMS 7 d'}</th></tr></thead>
                    <tbody>{regs.map(([id, r]) => (
                      <tr key={id} className={id === sel ? 'click on' : 'click'} tabIndex={0}
                        onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(id)} onBlur={() => setHover(null)}
                        onClick={() => { setSel(id); document.getElementById('ch-history')?.scrollIntoView({ block: 'start' }) }}
                        onKeyDown={(e) => { if (e.key === 'Enter') { setSel(id); document.getElementById('ch-history')?.scrollIntoView({ block: 'start' }) } }}>
                        <td>{prettyRegion(id)}</td><td className="num">{fmt(r.hdw_last7_mean, 1)}</td><td className="num">{fmt(r.hdw_percentile_in_record, 0)}</td><td className="num">{data.firms.by_region[id] ?? 0}</td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>
              </Block>
            </Chapter>

            <Chapter id="history" n="03" title={sel ? (fr ? `${prettyRegion(sel)}, jour après jour` : `${prettyRegion(sel)}, day by day`) : (fr ? 'Une région, jour après jour' : 'One region, day by day')}
              lede={fr ? 'Indice Hot-Dry-Windy quotidien sur la dernière année. Choisissez une région dans le tableau ou sur la carte.' : 'Daily Hot-Dry-Windy index over the last year. Pick a region in the table or on the map.'}>
              {sel ? (
                <Async q={w} what={fr ? 'la météo du feu' : 'fire weather'} h={260}>{(r) => {
                  const s = (r.series ?? []).slice(-365)
                  return (
                    <Block tools={<Link to={`/region/${sel}`}>{fr ? 'Fiche région' : 'Region page'} →</Link>} foot={<><ProvenanceTag type="derived" source="NASA POWER" date={r.record?.end} /><span>{fr ? 'Historique' : 'Record'} {r.record?.start} → {r.record?.end} · {r.record?.days} {fr ? 'jours' : 'days'}</span></>}>
                      <Facts cols={2}>
                        <Fact label={fr ? 'HDW moyen, 7 jours' : 'Mean HDW, 7 days'} value={fmt(r.hdw_last7_mean, 1)} origin="derived" tone="fire" />
                        <Fact label={fr ? 'Percentile dans l’historique' : 'Percentile in record'} value={fmt(r.hdw_percentile_in_record, 0)} origin="derived" />
                      </Facts>
                      <div style={{ marginTop: 20 }}>
                        <LineChart x={s.map((p) => p.date)} height={240} formatY={(v) => v.toFixed(0)} series={[{ key: 'hdw', label: 'HDW', color: 'var(--fire)', values: s.map((p) => p.hdw) }]} />
                      </div>
                    </Block>
                  )
                }}</Async>
              ) : <div className="state"><h4>{fr ? 'Aucune région choisie' : 'No region chosen'}</h4><p>{fr ? 'Cliquez une région sur la carte ou une ligne du tableau ci-dessus.' : 'Click a region on the map or a row in the table above.'}</p></div>}
            </Chapter>

            <Chapter id="method" n="04" title={fr ? 'Comment c’est mesuré, et ce que ça ne dit pas' : 'How it is measured, and what it does not say'}>
              <div className="method"><p>{data.method}</p><ul>{data.limitations.map((l) => <li key={l}>{l}</li>)}</ul></div>
              <Callout kind="warning">{fr ? 'Aucun modèle de prévision d’occurrence de feux n’est proposé.' : 'No wildfire-occurrence prediction model is offered.'} {data.susceptibility_model.reason}</Callout>
              <Block title={fr ? 'Jeux de données sources' : 'Source datasets'}>
                <div className="row wrap">{data.source_datasets.map((s) => <Link key={s} className="tag" to={`/data?dataset=${encodeURIComponent(s)}`}>{s}</Link>)}</div>
              </Block>
            </Chapter>
          </>
        )
      }}</Async>
      {firms.error && !f.error ? <ErrorState error={firms.error} what="FIRMS" /> : null}
    </Stage>
  )
}
