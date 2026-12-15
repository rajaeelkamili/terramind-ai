// "Morocco today" — TerraMind's first page, a Stage. One chapter per hazard; the map changes scale and layer with
// each one (rain deficit by region → fire weather and detections → the flood case study → the land case study),
// then the national record and where every figure comes from. Nothing here is computed beyond what the API serves.
import { ArrowDown, ArrowRight, Radio, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../app/i18n'
import { DIVERGING_RAMP, HEAT_RAMP, spiColor } from '../../charts/scales'
import { Block, Chapter, Fact, Facts, Legend, PageHead, ProvenanceTag, Stage, StripesTimeline } from '../../components/kit'
import { Scene } from '../../components/kit/Scene'
import type { Hazard } from '../../theme/tokens'
import { fmt, prettyRegion, useMission } from '../../components/ui'
import { useDatasets, useDrought, useFire, useFirms, useFloodAreas, useFloodManifest, useFloodReport, useLand, useLayers, useRegionsGeo } from '../../hooks/useApi'
import { useSpiTimeline } from '../../hooks/useSpiTimeline'
import { useUrlChoice, useUrlValue } from '../../hooks/useUrlState'
import { GeoMap, LegendScale, MOROCCO_BOUNDS, type GeoOverlay, type RasterOverlay, type Tour } from '../../maps/GeoMap'
import { withValues } from '../../maps/regions'

type Ch = 'drought' | 'fire' | 'flood' | 'land' | 'record'
const box = (b: number[]): [[number, number], [number, number]] => [[b[0], b[1]], [b[2], b[3]]]

export default function Overview() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('overview')
  const drought = useDrought()
  const fire = useFire()
  const firms = useFirms()
  const geo = useRegionsGeo()
  const layers = useLayers()
  const floodAreas = useFloodAreas()
  const flood = floodAreas.data?.[0]
  const floodReport = useFloodReport(flood?.key ?? null)
  const floodManifest = useFloodManifest(flood?.key ?? null)
  const land = useLand()
  const ds = useDatasets()
  const tl = useSpiTimeline('spi12', true, useUrlValue('month'))
  const [chapter, setChapter] = useUrlChoice<Ch>('chapter', ['drought', 'fire', 'flood', 'land', 'record'])
  const [picked, setPicked] = useUrlValue('region')
  const [preview, setPreview] = useState<string | null>(null) // pointing at a row previews it; only a click is kept in the address
  const selId = preview ?? picked
  const sel = selId && drought.data?.regions[selId] ? selId : null
  const setSel = (id: string | null) => { setPreview(null); setPicked(id) }

  const spi3 = useMemo(() => Object.fromEntries(Object.entries(drought.data?.regions ?? {}).map(([k, r]) => [k, r.spi3.value])), [drought.data])
  const hdw = useMemo(() => Object.fromEntries(Object.entries(fire.data?.regions ?? {}).map(([k, r]) => [k, r.hdw_percentile_in_record])), [fire.data])
  const ranked = Object.entries(drought.data?.regions ?? {}).filter(([, r]) => r.spi3.value !== null).sort((a, b) => (a[1].spi3.value ?? 0) - (b[1].spi3.value ?? 0))
  const driest = ranked[0]
  const spiMonth = driest?.[1].spi3.month?.slice(0, 7)
  const fireTop = Object.entries(fire.data?.regions ?? {}).sort((a, b) => b[1].hdw_percentile_in_record - a[1].hdw_percentile_in_record)[0]
  const nat = drought.data?.national_series ?? []

  const floodLayers = (layers.data ?? []).filter((l) => flood && l.id.startsWith(`flood.${flood.key}.`))
  const floodRaster = floodLayers.find((l) => l.id.endsWith('.flood_label')) ?? floodLayers.find((l) => l.category === 'susceptibility')
  const landA = land.data?.[0]
  const landRaster = (layers.data ?? []).find((l) => landA && l.id.startsWith(`land.${landA.key}.`) && l.id.includes('trend_class')) ?? (layers.data ?? []).find((l) => landA && l.id.startsWith(`land.${landA.key}.`))

  const overlays: GeoOverlay[] = useMemo(() => {
    if (!geo.data) return []
    if (chapter === 'drought') return [{ id: 'regions', data: withValues(geo.data, 'v', spi3), kind: 'choropleth', property: 'v', ramp: 'diverging', origin: 'derived', opacity: 0.85, selectedId: sel }]
    if (chapter === 'fire') {
      const o: GeoOverlay[] = [{ id: 'regions', data: withValues(geo.data, 'v', hdw), kind: 'choropleth', property: 'v', ramp: 'heat', origin: 'derived', opacity: 0.7, selectedId: sel }]
      if (firms.data) o.push({ id: 'firms', data: firms.data, kind: 'points', opacity: 0.85 })
      return o
    }
    if (chapter === 'record') return [{ id: 'regions', data: withValues(geo.data, 'v', tl.data?.values ?? {}), kind: 'choropleth', property: 'v', ramp: 'diverging', origin: 'derived', opacity: 0.85 }]
    return [{ id: 'regions', data: geo.data, kind: 'outline' }]
  }, [geo.data, chapter, spi3, hdw, firms.data, sel, tl.data])

  const rasters: RasterOverlay[] = chapter === 'flood' && floodRaster ? [{ id: floodRaster.id, url: floodRaster.image_url!, bounds: floodRaster.bounds!, opacity: 0.9 }]
    : chapter === 'land' && landRaster ? [{ id: landRaster.id, url: landRaster.image_url!, bounds: landRaster.bounds!, opacity: 0.85 }] : []
  const bounds = chapter === 'flood' && floodRaster?.bounds ? box(floodRaster.bounds) : chapter === 'land' && landA ? box(landA.bounds_wgs84) : undefined
  const basemap = chapter === 'flood' || chapter === 'land' ? 'satellite' : 'relief'

  const chapters = [
    { id: 'drought', label: fr ? 'Pluie' : 'Rain' },
    { id: 'fire', label: fr ? 'Feu' : 'Fire' },
    { id: 'flood', label: fr ? 'Eau' : 'Water' },
    { id: 'land', label: fr ? 'Sols' : 'Land' },
    { id: 'record', label: fr ? 'Archive' : 'Record' },
  ]

  const caption = {
    drought: <><div className="sc-title">SPI-3 · <span className="mono">{spiMonth ?? '—'}</span></div><Legend ramp={DIVERGING_RAMP} lo={fr ? '−2 sec' : '−2 dry'} mid="0" hi={fr ? '+2 humide' : '+2 wet'} origin="derived" /></>,
    fire: <><div className="sc-title">{fr ? 'Percentile HDW, 7 jours' : 'HDW percentile, 7 days'}</div><Legend ramp={HEAT_RAMP} lo="0" mid="50" hi="100" origin="derived" /><div className="faint" style={{ marginTop: 6 }}>{fr ? 'points : détections FIRMS' : 'dots: FIRMS detections'}</div></>,
    flood: floodRaster ? <><div className="sc-title">{floodRaster.title}</div><LegendScale palette={floodRaster.legend.palette} vmin={floodRaster.legend.vmin} vmax={floodRaster.legend.vmax} units={floodRaster.units} discrete={floodRaster.legend.discrete} /></> : null,
    land: landRaster ? <><div className="sc-title">{landRaster.title}</div><LegendScale palette={landRaster.legend.palette} vmin={landRaster.legend.vmin} vmax={landRaster.legend.vmax} units={landRaster.units} discrete={landRaster.legend.discrete} /></> : null,
    record: <><div className="sc-title">SPI-12 · <span className="mono">{tl.month?.slice(0, 7) ?? '—'}</span></div><Legend ramp={DIVERGING_RAMP} lo={fr ? '−2 sec' : '−2 dry'} mid="0" hi={fr ? '+2 humide' : '+2 wet'} origin="derived" /></>,
  }[chapter]

  const d = sel ? drought.data?.regions[sel] : undefined
  const f = sel ? fire.data?.regions[sel] : undefined
  const regionCard = sel && (chapter === 'drought' || chapter === 'fire') && (
    <div className="map-float tr region-card" role="dialog" aria-label={prettyRegion(sel)}>
      <div className="rc-h"><b>{prettyRegion(sel)}</b><button className="icon-btn" onClick={() => setSel(null)} aria-label={fr ? 'Fermer' : 'Close'}><X /></button></div>
      <dl className="kv">
        <dt>SPI-3</dt><dd>{fmt(d?.spi3.value, 2)} <span className="faint">{d?.spi3.class ?? ''}</span></dd>
        <dt>SPI-12</dt><dd>{fmt(d?.spi12.value, 2)}</dd>
        <dt>{fr ? 'Percentile HDW' : 'HDW percentile'}</dt><dd>{fmt(f?.hdw_percentile_in_record, 0)}</dd>
        <dt>FIRMS 7 {fr ? 'j' : 'd'}</dt><dd>{fire.data?.firms.by_region[sel] ?? 0}</dd>
      </dl>
      <div className="rc-links"><Link to={`/region/${sel}`}><b>{fr ? 'Fiche région' : 'Region page'} →</b></Link><Link to="/drought">{fr ? 'Sécheresse' : 'Drought'} →</Link><Link to="/fire">{fr ? 'Feux' : 'Fire'} →</Link><Link to={`/temporal?region=${sel}`}>{fr ? 'Séries' : 'Series'} →</Link></div>
    </div>
  )

  const more = (to: string, label: string) => <Link className="more" to={to}>{label}<ArrowRight aria-hidden /></Link>

  // ---------- the opening: a satellite flight over Morocco, one plain sentence, four doors — all from the API
  const nFires = firms.data?.features.length
  const waterKm2 = floodManifest.data?.steps?.post_event_water?.water_area_km2 as number | undefined
  const nDry = ranked.filter(([, r]) => (r.spi3.value ?? 0) <= -1).length
  const dryV = driest?.[1].spi3.value ?? null
  const headline = driest && dryV !== null && dryV <= -1
    ? (fr ? <><span className="hl-place">{prettyRegion(driest[0])}</span> a soif.</> : <><span className="hl-place">{prettyRegion(driest[0])}</span> is thirsty.</>)
    : (fr ? <>Le Maroc, <span className="hl-place">vu d’en haut.</span></> : <>Morocco, <span className="hl-place">seen from above.</span></>)
  const doors: { hz: Hazard; to: string; name: string; q: string; v: string; unit: string; note: string }[] = [
    { hz: 'drought', to: '/drought', name: fr ? 'Pluie' : 'Rain', q: fr ? 'Où la pluie manque-t-elle ?' : 'Where is rain missing?', v: ranked.length ? `${nDry}/${ranked.length}` : '—', unit: fr ? 'régions en déficit' : 'regions in deficit', note: `SPI-3 · ${spiMonth ?? '—'}` },
    { hz: 'fire', to: '/fire', name: fr ? 'Feu' : 'Fire', q: fr ? 'Où l’air attise-t-il le feu ?' : 'Where does the air feed fire?', v: nFires !== undefined ? String(nFires) : '—', unit: fr ? 'points chauds, 7 jours' : 'hotspots, 7 days', note: 'NASA FIRMS' },
    { hz: 'flood', to: '/flood', name: fr ? 'Eau' : 'Water', q: fr ? 'Qu’a noyé la crue de 2024 ?' : 'What did the 2024 flood drown?', v: fmt(waterKm2, 0), unit: fr ? 'km² d’eau vus par satellite' : 'km² of water seen from space', note: 'Sentinel-2' },
    { hz: 'land', to: '/land', name: fr ? 'Sols' : 'Land', q: fr ? 'La végétation recule-t-elle ?' : 'Is vegetation retreating?', v: fmt(landA?.area_km2.persistent_decline, 0), unit: fr ? 'km² en déclin significatif' : 'km² in significant decline', note: 'Sentinel-2 · Mann–Kendall' },
  ]
  // the flight: Rif → High Atlas (Toubkal) → Drâa valley → the Saharan south, tilted so the relief reads
  // on wide screens the sentence card covers the left of the map: the camera centres in the free area to its right
  const side = typeof window !== 'undefined' && window.innerWidth > 720 ? { top: 0, bottom: 0, left: Math.min(700, window.innerWidth * 0.45), right: 0 } : undefined
  const tour: Tour = [
    { center: [-6.4, 31.6], zoom: 5.6, pitch: 40, bearing: 0 },
    { center: [-5.3, 35.0], zoom: 7.6, pitch: 62, bearing: -22 },
    { center: [-7.9, 31.1], zoom: 8.3, pitch: 66, bearing: 18, still: true },
    { center: [-6.2, 30.5], zoom: 7.6, pitch: 58, bearing: -8 },
    { center: [-12.2, 26.8], zoom: 6.0, pitch: 44, bearing: 6 },
  ].map((v) => ({ ...v, padding: side })) as Tour
  const opening = (
    <>
      <section className="hero" aria-labelledby="hero-h">
        <div className="hero-map">
          <GeoMap basemap="satellite" interactive={false} labels={false} ticks="none" bounds={MOROCCO_BOUNDS} padding={20} tour={tour} terrain={1.8} pulse
            overlays={firms.data ? [{ id: 'firms', data: firms.data, kind: 'points', opacity: 0.95 }] : []} />
        </div>
        <div className="hero-copy">
          <p className="hero-kicker"><Radio aria-hidden />{fr ? 'Le Maroc vu par satellite' : 'Morocco by satellite'}{spiMonth && <span className="mono">· {spiMonth}</span>}</p>
          <h1 id="hero-h" className="hero-h">{drought.isLoading ? <span className="skeleton" style={{ display: 'block', height: '1.6em', width: '10ch' }} /> : headline}</h1>
          <p className="hero-lede">
            {dryV !== null && driest ? (fr ? <>Trois mois de pluie, comparés à trente ans : indice <b className="mono">{fmt(dryV, 2)}</b> ({driest[1].spi3.class}). </> : <>Three months of rain against thirty years: index <b className="mono">{fmt(dryV, 2)}</b> ({driest[1].spi3.class}). </>) : null}
            {nFires !== undefined && (fr ? <><b className="mono">{nFires}</b> points chauds repérés depuis l’espace cette semaine — les points qui battent sur la carte.</> : <><b className="mono">{nFires}</b> hotspots seen from space this week — the dots beating on the map.</>)}
          </p>
          <div className="hero-cta">
            <a className="btn" href="#doors"><ArrowDown />{fr ? 'Explorer les 4 risques' : 'Explore the 4 hazards'}</a>
            <Link className="btn ghost" to="/map">{fr ? 'Poste de commandement' : 'Command post'}<ArrowRight /></Link>
          </div>
          <p className="hero-note">{fr ? 'Chiffres réels, recalculés à chaque visite. Rien ici n’est une alerte officielle.' : 'Real figures, recomputed on every visit. Nothing here is an official warning.'}</p>
        </div>
      </section>
      <section className="doors" id="doors" aria-label={fr ? 'Les quatre risques' : 'The four hazards'}>
        {doors.map((d, i) => (
          <Link key={d.hz} to={d.to} className={`door hz-${d.hz}`} style={{ ['--i' as any]: i }}>
            <Scene hazard={d.hz} />
            <div className="door-body">
              <span className="door-name">{d.name}</span>
              <h2>{d.q}</h2>
              <p className="door-v"><b>{d.v}</b> {d.unit}</p>
              <span className="door-note mono">{d.note}</span>
              <span className="door-go" aria-hidden><ArrowRight /></span>
            </div>
          </Link>
        ))}
      </section>
    </>
  )

  return (
    <>
    {opening}
    <Stage active={chapter} onActive={(c) => setChapter(c as Ch)} chapters={chapters} mapCaption={caption}
      map={<>
        <GeoMap basemap={basemap} overlays={overlays} rasters={rasters} bounds={bounds} labels={chapter !== 'flood' && chapter !== 'land'} padding={36}
          ticks={chapter === 'flood' || chapter === 'land' ? 'none' : 'both'}
          onFeatureClick={(id, p) => { if (id === 'regions' && (chapter === 'drought' || chapter === 'fire')) setSel(p.region_id) }}
          tooltip={(id, p) => id === 'regions' && p.v != null ? <><div className="t-title">{prettyRegion(p.region_id)}</div><div className="t-row">{chapter === 'fire' ? (fr ? 'Percentile HDW' : 'HDW percentile') : chapter === 'record' ? 'SPI-12' : 'SPI-3'} <b>{fmt(p.v, chapter === 'fire' ? 0 : 2)}</b></div></> : null} />
        {chapter === 'record' && tl.month && <div className="map-stamp"><b>{tl.month.slice(0, 4)}</b><span>{tl.month.slice(5, 7)}</span></div>}
        {regionCard}
      </>}
      head={<PageHead kicker={<>{fr ? '12 régions · 4 risques' : '12 regions · 4 hazards'}</>}
        title={fr ? <>Maintenant, <em>risque par risque</em></> : <>Now, <em>hazard by hazard</em></>}
        lede={fr ? 'Faites défiler : la carte change avec chaque chapitre. Cliquez une région pour sa fiche.' : 'Scroll: the map changes with every chapter. Click a region for its card.'}
        question={mission.question} />}>

      <Chapter id="drought" n="01" title={driest ? (fr ? <>{prettyRegion(driest[0])} est la région la plus sèche</> : <>{prettyRegion(driest[0])} is the driest region</>) : (fr ? 'La pluie, région par région' : 'Rain, region by region')}
        lede={fr ? 'SPI-3 : la pluie des trois derniers mois comparée à 1991–2020. Cliquez une région sur la carte pour sa fiche.' : 'SPI-3: the last three months of rain against 1991–2020. Click a region on the map for its card.'}>
        <Facts cols={2}>
          <Fact label={`SPI-3 · ${driest ? prettyRegion(driest[0]) : '—'}`} value={fmt(driest?.[1].spi3.value, 2)} note={driest?.[1].spi3.class ?? undefined} origin="derived" source="NASA POWER" date={spiMonth} size="lg" tone="drought" />
          <Fact label={fr ? 'Régions modérément sèches ou pire' : 'Regions moderately dry or worse'} value={`${ranked.filter(([, r]) => (r.spi3.value ?? 0) <= -1).length} / ${ranked.length}`} origin="derived" source="NASA POWER" />
        </Facts>
        <div className="dots-rank" aria-label={fr ? 'Régions classées par SPI-3' : 'Regions ranked by SPI-3'}>
          {ranked.map(([id, r]) => (
            <button key={id} className={id === sel ? 'on' : undefined} onClick={() => setSel(id)} onMouseEnter={() => setPreview(id)}>
              <i style={{ background: spiColor(r.spi3.value!) }} /><span>{prettyRegion(id)}</span><b className="mono">{fmt(r.spi3.value, 2)}</b>
            </button>
          ))}
        </div>
        {more('/drought', fr ? 'Ouvrir la sécheresse' : 'Open drought')}
      </Chapter>

      <Chapter id="fire" n="02" title={fireTop ? (fr ? <>L’air le plus propice au feu : {prettyRegion(fireTop[0])}</> : <>Most fire-prone air: {prettyRegion(fireTop[0])}</>) : (fr ? 'Le feu' : 'Fire')}
        lede={fr ? 'La couleur dit à quel point la météo du feu de la semaine est inhabituelle pour chaque région ; les points sont des anomalies thermiques détectées.' : 'Colour says how unusual this week’s fire weather is for each region; dots are detected thermal anomalies.'}>
        <Facts cols={2}>
          <Fact label={fr ? 'Détections FIRMS, 7 jours' : 'FIRMS detections, 7 days'} value={fire.data?.firms.detections ?? '—'} origin="observed" source="NASA FIRMS" date={fire.data?.firms.acquired_at} size="lg" tone="fire" />
          <Fact label={fr ? `Percentile HDW · ${fireTop ? prettyRegion(fireTop[0]) : '—'}` : `HDW percentile · ${fireTop ? prettyRegion(fireTop[0]) : '—'}`} value={fmt(fireTop?.[1].hdw_percentile_in_record, 0)} origin="derived" source="NASA POWER" />
        </Facts>
        {more('/fire', fr ? 'Ouvrir les feux' : 'Open wildfire')}
      </Chapter>

      <Chapter id="flood" n="03" title={flood ? flood.name : (fr ? 'L’eau' : 'Water')}
        lede={flood ? `${flood.event}. ${fr ? 'Une étude de cas — il n’existe pas encore de modèle inondation national.' : 'One case study — there is no national flood model yet.'}` : (fr ? 'Aucune étude de cas inondation ingérée.' : 'No flood case study ingested.')}>
        {flood && <Facts cols={2}>
          <Fact label={fr ? 'Eau observée après l’événement' : 'Water observed after the event'} value={fmt(floodManifest.data?.steps?.post_event_water?.water_area_km2, 1)} unit="km²" origin="derived" source="Sentinel-2" size="lg" tone="flood" />
          <Fact label={fr ? 'Meilleur PR-AUC (validation spatiale)' : 'Best PR-AUC (spatial CV)'} value={floodReport.data ? fmt(Math.max(...Object.values(floodReport.data.fusion).map((x) => x.pooled_oof.pr_auc ?? 0)), 3) : '—'}
            note={floodReport.data ? `${fr ? 'hasard' : 'random'} = ${fmt(floodReport.data.data.prevalence, 3)}` : undefined} origin="model" />
        </Facts>}
        {more('/flood', fr ? 'Ouvrir l’inondation' : 'Open flood')}
      </Chapter>

      <Chapter id="land" n="04" title={landA ? landA.area.name : (fr ? 'Les sols' : 'Land')}
        lede={fr ? 'Tendances NDVI significatives depuis Sentinel-2. Un déclin est un signal à vérifier sur le terrain.' : 'Significant NDVI trends from Sentinel-2. A decline is a signal to verify on the ground.'}>
        {landA && <Facts cols={2}>
          <Fact label={fr ? 'Déclin significatif' : 'Significant decline'} value={fmt(landA.area_km2.persistent_decline, 1)} unit="km²" origin="derived" source="Mann–Kendall" size="lg" tone="land" />
          <Fact label={fr ? 'Reverdissement significatif' : 'Significant greening'} value={fmt(landA.area_km2.greening, 1)} unit="km²" origin="derived" source="Mann–Kendall" />
        </Facts>}
        {more('/land', fr ? 'Ouvrir les sols' : 'Open land')}
      </Chapter>

      <Chapter id="record" n="05" title={fr ? 'Un quart de siècle de pluie, et d’où vient chaque chiffre' : 'A quarter century of rain, and where every figure comes from'}
        lede={fr ? 'Cliquez un mois de la frise : la carte montre le SPI-12 de ce mois-là.' : 'Click a month on the stripes: the map shows that month’s SPI-12.'}>
        {nat.length > 0 && <StripesTimeline series={nat.map((p) => ({ month: p.month, value: p.spi12_mean, n: p.regions }))} current={tl.month?.slice(0, 7) ?? null}
          onPick={tl.pick} playing={tl.isPlaying} onToggle={tl.toggle} speed={tl.speed} onSpeed={tl.setSpeed} />}
        <Block title={fr ? 'Registre des sources' : 'Source ledger'} note={fr ? 'Chaque jeu de données ingéré, son origine et sa période' : 'Every ingested dataset, its origin and its period'}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{fr ? 'Jeu de données' : 'Dataset'}</th><th>{fr ? 'Origine' : 'Origin'}</th><th>{fr ? 'Période' : 'Period'}</th></tr></thead>
              <tbody>
                {ds.isLoading && <tr><td colSpan={3}><div className="skeleton" style={{ height: 14 }} /></td></tr>}
                {[...(ds.data ?? [])].sort((a, b) => (a.origin === b.origin ? a.id.localeCompare(b.id) : a.origin === 'observed' ? -1 : 1)).map((x) => (
                  <tr key={x.id}>
                    <td><Link to={`/data?dataset=${encodeURIComponent(x.id)}`}>{x.name}</Link><div className="faint" style={{ fontSize: 12 }}>{x.source}</div></td>
                    <td><ProvenanceTag type={x.origin} compact /></td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{x.observation_start?.slice(0, 7) ?? '—'} → {x.observation_end?.slice(0, 7) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
        {more('/data', fr ? 'Toutes les sources' : 'All sources')}
      </Chapter>
    </Stage>
    </>
  )
}
