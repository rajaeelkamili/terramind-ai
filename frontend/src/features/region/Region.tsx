// Region page ("fiche région"): everything TerraMind knows about one of the 12 regions, on one page. Every figure
// comes from the same API as the hazard pages (drought and fire are computed per region; the flood and land studies
// cover one area each and are shown only where they overlap the region). Nothing is aggregated into a composite
// "risk score": the four hazards stay separate, each with its own source and date.
import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ColumnBars, LineChart } from '../../charts/charts'
import { DIVERGING_RAMP, DRY_WET } from '../../charts/scales'
import { Block, Chapter, Fact, Facts, Legend, PageHead, Stage } from '../../components/kit'
import { Async, fmt, prettyRegion } from '../../components/ui'
import { useDrought, useDroughtRegion, useFire, useFireRegion, useFirms, useFloodAreas, useLand, useRegions, useRegionsGeo } from '../../hooks/useApi'
import { useUrlChoice } from '../../hooks/useUrlState'
import { GeoMap, type GeoOverlay } from '../../maps/GeoMap'
import { regionBounds, withValues } from '../../maps/regions'
import { useI18n } from '../../app/i18n'
import { rankOf } from './rank'

type BBox = number[] // [west, south, east, north]
const overlaps = (a: BBox, b: BBox) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const boxFeature = (key: string, name: string, b: BBox): GeoJSON.Feature => ({
  type: 'Feature', properties: { key, name },
  geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
})

export default function Region() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const regions = useRegions()
  const geo = useRegionsGeo()
  const drought = useDrought()
  const fire = useFire()
  const firms = useFirms()
  const floods = useFloodAreas()
  const land = useLand()
  const dr = useDroughtRegion(id || null)
  const fw = useFireRegion(id || null)
  const [chapter, setChapter] = useUrlChoice<string>('chapter', ['water', 'fire', 'studies', 'compare'])

  const region = regions.data?.find((r) => r.id === id)
  const name = prettyRegion(id)
  const spi3 = useMemo(() => Object.fromEntries(Object.entries(drought.data?.regions ?? {}).map(([k, r]) => [k, r.spi3?.value ?? null])), [drought.data])
  const hdw = useMemo(() => Object.fromEntries(Object.entries(fire.data?.regions ?? {}).map(([k, r]) => [k, r.hdw_percentile_in_record])), [fire.data])
  const detections = useMemo(() => {
    const by = fire.data?.firms.by_region ?? {}
    // a region with no detection this week counts as 0 (it is in the record, just quiet), not as missing
    return Object.fromEntries((regions.data ?? []).map((r) => [r.id, by[r.id] ?? 0]))
  }, [fire.data, regions.data])
  const studies = useMemo(() => {
    if (!region) return { flood: [], land: [] }
    return {
      flood: (floods.data ?? []).filter((a) => overlaps(region.bbox, a.bbox)),
      land: (land.data ?? []).filter((a) => overlaps(region.bbox, a.area.bbox)),
    }
  }, [region, floods.data, land.data])

  const overlays: GeoOverlay[] = useMemo(() => {
    const o: GeoOverlay[] = []
    if (!geo.data) return o
    if (chapter === 'water' || chapter === 'compare') o.push({ id: 'regions', data: withValues(geo.data, 'spi3', spi3), kind: 'choropleth', property: 'spi3', ramp: 'diverging', origin: 'derived', opacity: 0.7, selectedId: id })
    else o.push({ id: 'regions', data: geo.data, kind: 'outline', selectedId: id })
    if (chapter === 'fire' && firms.data) {
      const inside = { ...firms.data, features: firms.data.features.filter((f) => (f.properties as any)?.region_id === id) }
      o.push({ id: 'firms', data: inside, kind: 'points' })
    }
    if (chapter === 'studies') {
      // one overlay per study so each gets the bold "selected" outline (the plain outline is too faint to find)
      for (const a of studies.flood) o.push({ id: `study-${a.key}`, data: { type: 'FeatureCollection', features: [boxFeature(a.key, a.name, a.bbox)] }, kind: 'outline', idProperty: 'key', selectedId: a.key })
      for (const a of studies.land) o.push({ id: `study-${a.area.key}`, data: { type: 'FeatureCollection', features: [boxFeature(a.area.key, a.area.name, a.area.bbox)] }, kind: 'outline', idProperty: 'key', selectedId: a.area.key })
    }
    return o
  }, [geo.data, chapter, spi3, id, firms.data, studies])

  if (regions.data && !region) {
    return (
      <div className="pad"><div className="page-head">
        <div className="ph-kicker">{fr ? 'Région' : 'Region'}</div>
        <h1 className="ph-title">{fr ? 'Cette région n’est pas sur la carte.' : 'This region is not on the map.'}</h1>
        <p className="ph-lede">{fr ? 'Choisissez l’une des 12 régions :' : 'Pick one of the 12 regions:'}</p>
        <ul className="region-list">{regions.data.map((r) => <li key={r.id}><Link to={`/region/${r.id}`}>{prettyRegion(r.id)}</Link></li>)}</ul>
      </div></div>
    )
  }

  const chapters = [
    { id: 'water', label: fr ? 'Pluie' : 'Rain' },
    { id: 'fire', label: fr ? 'Feu' : 'Fire' },
    { id: 'studies', label: fr ? 'Études' : 'Studies' },
    { id: 'compare', label: fr ? 'Comparée' : 'Compared' },
  ]
  const d = drought.data?.regions?.[id]
  const f = fire.data?.regions?.[id]
  const nDet = detections[id]
  const r3 = rankOf(spi3, id, false)
  const rH = rankOf(hdw, id, true)
  const rD = rankOf(detections, id, true)
  const nth = (n: number) => (fr ? (n === 1 ? '1re' : `${n}e`) : `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`)

  const lede = d || f ? (fr
    ? `Pluie des trois derniers mois : SPI-3 ${fmt(d?.spi3?.value, 2)} (${d?.spi3?.class ?? '—'}). Cette semaine : ${nDet ?? '—'} détection${(nDet ?? 0) > 1 ? 's' : ''} de chaleur par satellite, et une météo du feu au ${fmt(f?.hdw_percentile_in_record, 0)}e centile de son propre historique.`
    : `Rain over the last three months: SPI-3 ${fmt(d?.spi3?.value, 2)} (${d?.spi3?.class ?? '—'}). This week: ${nDet ?? '—'} satellite heat detection${(nDet ?? 0) === 1 ? '' : 's'}, and fire weather at the ${fmt(f?.hdw_percentile_in_record, 0)}th percentile of its own record.`)
    : undefined

  const caption = chapter === 'fire'
    ? <><div className="sc-title">{fr ? 'Détections FIRMS dans la région, 7 jours' : 'FIRMS detections in the region, 7 days'}</div><span className="row" style={{ gap: 8 }}><i className="swatch" style={{ background: 'var(--fire)', borderRadius: 99 }} />{fr ? 'anomalie thermique (taille ∝ PRF)' : 'thermal anomaly (size ∝ FRP)'}</span><div className="faint" style={{ marginTop: 6 }}>{fr ? 'Un même site détecté plusieurs fois : les points se superposent' : 'A site detected several times: dots overlap'}</div></>
    : chapter === 'studies'
      ? <><div className="sc-title">{fr ? 'Zones d’étude TerraMind' : 'TerraMind study areas'}</div><div className="faint">{fr ? 'Rectangles : emprise des études inondation et sols' : 'Rectangles: extent of the flood and land studies'}</div></>
      : <><div className="sc-title">{fr ? 'SPI-3 par région' : 'SPI-3 by region'} · <span className="mono">{d?.spi3?.month?.slice(0, 7) ?? '—'}</span></div><Legend ramp={DIVERGING_RAMP} lo={fr ? '−2 sec' : '−2 dry'} mid="0" hi={fr ? '+2 humide' : '+2 wet'} origin="derived" /></>

  return (
    <Stage active={chapter} onActive={setChapter} chapters={chapters} mapCaption={caption}
      map={<GeoMap overlays={overlays} bounds={regionBounds(geo.data, id)} padding={40}
        onFeatureClick={(oid, p) => { if (oid === 'regions' && p.region_id && p.region_id !== id) void navigate(`/region/${p.region_id}`) }}
        tooltip={(oid, p) => oid === 'regions' ? <><div className="t-title">{prettyRegion(p.region_id)}</div>{p.spi3 != null && <div className="t-row">SPI-3 <b>{fmt(p.spi3, 2)}</b></div>}{p.region_id !== id && <div className="t-row faint">{fr ? 'Cliquer pour ouvrir sa fiche' : 'Click to open its page'}</div>}</> : oid === 'firms' ? <><div className="t-title">{p.acq_date ?? 'FIRMS'}</div>{p.frp != null && <div className="t-row">FRP <b>{p.frp} MW</b></div>}</> : oid.startsWith('study-') ? <div className="t-title">{p.name}</div> : null} />}
      head={<PageHead kicker={<>{fr ? 'Fiche région' : 'Region page'}</>}
        title={region ? name : '…'}
        lede={lede}
        aside={regions.data && (
          <label className="region-pick">
            <span>{fr ? 'Autre région' : 'Other region'}</span>
            <select value={id} onChange={(e) => navigate(`/region/${e.target.value}`)}>
              {[...regions.data].sort((a, b) => prettyRegion(a.id).localeCompare(prettyRegion(b.id))).map((r) => <option key={r.id} value={r.id}>{prettyRegion(r.id)}</option>)}
            </select>
          </label>
        )} />}>

      <Chapter id="water" n="01" title={fr ? 'La pluie, comparée à trente ans' : 'Rain, against thirty years'}
        lede={fr ? 'Le SPI compare la pluie récente à celle des mêmes mois sur trente ans : en dessous de −1, c’est sec.' : 'SPI compares recent rain with the same months over thirty years: below −1 is dry.'}>
        <Async q={dr} what={fr ? 'les données de pluie' : 'rain data'} h={260}>{(r) => {
          const s = (r.series ?? []).filter((p) => p.spi3 != null || p.spi12 != null).slice(-180)
          const annual = Object.entries(r.annual_precip_mm ?? {}).sort(([a], [b]) => a.localeCompare(b))
          return (
            <>
              <Facts cols={3}>
                <Fact label="SPI-3" value={fmt(r.spi3?.value, 2)} note={(r.unreliable_months_fraction_spi3 ?? 0) > 0.3 ? <>{r.spi3?.class} · <span className="badge warning" title={fr ? 'Beaucoup de mois quasi sans pluie : SPI moins fiable' : 'Many months with near-zero precipitation; SPI less reliable'}>{fr ? 'aride' : 'arid'}</span></> : r.spi3?.class} origin="derived" source="NASA POWER" date={r.spi3?.month} tone="drought" size="lg" />
                <Fact label="SPI-12" value={fmt(r.spi12?.value, 2)} note={r.spi12?.class} origin="derived" source="NASA POWER" date={r.spi12?.month} tone="drought" />
                <Fact label={fr ? 'Anomalie de température' : 'Temperature anomaly'} value={fmt(r.temp_anomaly_c, 1)} unit="°C" origin="derived" source="NASA POWER" date={r.latest_month} />
              </Facts>
              <Block title={fr ? 'SPI-3 et SPI-12 mensuels, quinze ans' : 'Monthly SPI-3 and SPI-12, fifteen years'}>
                <LineChart x={s.map((p) => p.month)} zeroLine bands={DRY_WET} height={240}
                  series={[{ key: 'spi3', label: 'SPI-3', color: 'var(--series-1)', values: s.map((p) => p.spi3) }, { key: 'spi12', label: 'SPI-12', color: 'var(--drought-mark)', values: s.map((p) => p.spi12) }]} />
              </Block>
              {annual.length > 0 && (
                <Block title={fr ? 'Pluie annuelle (mm)' : 'Annual rainfall (mm)'} note={fr ? 'Moyenne régionale de points NASA POWER (réanalyse ~50 km)' : 'Regional mean of NASA POWER points (~50 km reanalysis)'}>
                  <ColumnBars data={annual.map(([y, v]) => ({ label: y.slice(2), value: Math.round(v) }))} color="var(--flood-mark)" height={150} />
                </Block>
              )}
            </>
          )
        }}</Async>
      </Chapter>

      <Chapter id="fire" n="02" title={fr ? 'Le feu cette semaine' : 'Fire this week'}
        lede={fr ? 'Les détections sont des chaleurs anormales vues par satellite (brûlis et usines compris). La météo du feu dit si l’air chaud, sec et venteux le favorise.' : 'Detections are unusual heat seen from space (farm burning and factories included). Fire weather says whether hot, dry, windy air favours it.'}>
        <Facts cols={2}>
          <Fact label={fr ? 'Détections, 7 jours' : 'Detections, 7 days'} value={nDet ?? '—'} origin="observed" source="NASA FIRMS" date={fire.data?.firms.acquired_at} tone="fire" size="lg" />
          <Fact label={fr ? 'Météo du feu (HDW)' : 'Fire weather (HDW)'} value={fmt(f?.hdw_percentile_in_record, 0)} unit={fr ? 'e centile' : 'th pct'} note={fr ? 'rang dans l’historique de la région' : 'rank within the region’s record'} origin="derived" source="NASA POWER" date={f?.record?.end} tone="fire" />
        </Facts>
        <Async q={fw} what={fr ? 'la météo du feu' : 'fire weather'} h={240}>{(w) => {
          const s = (w.series ?? []).slice(-120)
          return (
            <Block title={fr ? 'Indice chaud-sec-venteux (HDW), quotidien' : 'Hot-Dry-Windy index (HDW), daily'}>
              <LineChart x={s.map((p) => p.date)} height={220} formatY={(v) => v.toFixed(0)} series={[{ key: 'hdw', label: 'HDW', color: 'var(--fire)', values: s.map((p) => p.hdw) }]} />
            </Block>
          )
        }}</Async>
      </Chapter>

      <Chapter id="studies" n="03" title={fr ? 'Inondation et sols' : 'Flood and land'}
        lede={fr ? 'Ces analyses demandent des images haute résolution : TerraMind les mène zone par zone, pas sur tout le pays.' : 'These analyses need high-resolution imagery: TerraMind runs them area by area, not country-wide.'}>
        {studies.flood.length === 0 && studies.land.length === 0
          ? <p className="faint">{fr ? `Aucune étude inondation ni sols ne couvre encore ${name}.` : `No flood or land study covers ${name} yet.`} <Link to="/flood">{fr ? 'Voir l’étude inondation' : 'See the flood study'}</Link> · <Link to="/land">{fr ? 'voir l’étude des sols' : 'see the land study'}</Link></p>
          : <div className="study-list">
            {studies.flood.map((a) => <Link key={a.key} className="study hz-flood" to="/flood"><span className="kchip" /><b>{fr ? 'Inondation' : 'Flood'}</b> · {a.name}<span className="faint"> — {a.event_date}</span></Link>)}
            {studies.land.map((a) => <Link key={a.key} className="study hz-land" to="/land"><span className="kchip" /><b>{fr ? 'Sols' : 'Land'}</b> · {a.area.name}<span className="faint"> — {a.years[0]}–{a.years[a.years.length - 1]}</span></Link>)}
          </div>}
      </Chapter>

      <Chapter id="compare" n="04" title={fr ? 'Face aux 11 autres régions' : 'Against the other 11 regions'}
        lede={fr ? 'Un classement par indicateur, sans les combiner : chaque risque garde sa propre mesure.' : 'One ranking per indicator, never combined: each hazard keeps its own measure.'}>
        <Block>
          <div className="table-wrap"><table>
            <thead><tr><th>{fr ? 'Indicateur' : 'Indicator'}</th><th className="num">{fr ? 'Valeur' : 'Value'}</th><th>{fr ? 'Rang' : 'Rank'}</th></tr></thead>
            <tbody>
              <tr><td><Link to="/drought">SPI-3</Link> <span className="faint">{fr ? '(1re = la plus sèche)' : '(1st = driest)'}</span></td><td className="num">{fmt(spi3[id], 2)}</td><td>{r3 ? `${nth(r3.rank)} / ${r3.of}` : '—'}</td></tr>
              <tr><td><Link to="/fire">{fr ? 'Détections, 7 jours' : 'Detections, 7 days'}</Link> <span className="faint">{fr ? '(1re = la plus touchée)' : '(1st = most)'}</span></td><td className="num">{nDet ?? '—'}</td><td>{rD ? `${nth(rD.rank)} / ${rD.of}` : '—'}</td></tr>
              <tr><td><Link to="/fire">{fr ? 'Météo du feu, centile' : 'Fire weather, percentile'}</Link> <span className="faint">{fr ? '(1re = la plus favorable au feu)' : '(1st = most fire-prone)'}</span></td><td className="num">{fmt(hdw[id], 0)}</td><td>{rH ? `${nth(rH.rank)} / ${rH.of}` : '—'}</td></tr>
            </tbody>
          </table></div>
        </Block>
        <p className="faint">{fr ? 'Les ex æquo prennent l’ordre de la liste. Une région sans valeur (SPI vide en zone hyper-aride) n’est pas classée.' : 'Ties follow list order. A region without a value (SPI left empty in hyper-arid areas) is not ranked.'}</p>
      </Chapter>
    </Stage>
  )
}
