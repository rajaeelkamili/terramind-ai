// The observatory — TerraMind's first page. The instrument comes first: a full-height map of Morocco with its
// thematic lenses, timeline and region triage, captioned by the one finding the data supports today. Below it: one
// signal per environmental domain (each with its own visual form), the temporal record and the provenance ledger.
// Nothing is computed here that the API does not serve; descriptive counts over served values say what they count,
// months without data stay empty, and every figure carries its origin.
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowUpRight, Info, Layers, X } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../app/i18n'
import { LineChart } from '../../charts/charts'
import { DIVERGING_RAMP, HEAT_RAMP, TREND_RAMP, spiColor } from '../../charts/scales'
import { IcoDrought, IcoFire, IcoFlood, IcoLand } from '../../components/icons'
import { Mission, OriginBadge, fmt, prettyRegion } from '../../components/ui'
import {
  useDatasets, useDrought, useDroughtRegion, useFire, useFirms, useFloodAreas, useFloodReport, useLand, useLayers, useModels, useRegionsGeo,
} from '../../hooks/useApi'
import { GeoMap, MOROCCO_BOUNDS, type Basemap, type GeoOverlay, type RasterOverlay } from '../../maps/GeoMap'
import { BASEMAP_LABEL } from '../../maps/basemaps'
import { api } from '../../services/api'

type Lens = 'drought' | 'fire' | 'flood' | 'land'
type Indicator = 'spi3' | 'spi12' | 't_anom'
type Lang = 'en' | 'fr'

const LENS_ICON: Record<Lens, ReactNode> = { drought: <IcoDrought />, fire: <IcoFire />, flood: <IcoFlood />, land: <IcoLand /> }

const T = {
  en: {
    kicker: 'Observation', title1: 'Morocco,', title2: 'observed.', lede: 'Satellite, meteorological and geographic evidence for twelve regions, one lens at a time.', driest: 'Driest region',
    lenses: 'Thematic lens', drought: 'Drought', fire: 'Fire weather', flood: 'Flood', land: 'Land degradation',
    rank: 'Region triage', rankSub: { drought: 'Driest first · click a region for its dossier', fire: 'Most unusual fire weather first', flood: 'Case-study coverage', land: 'Case-study coverage' },
    open: 'Open module', month: 'Month', noData: 'no data',
    caseStudy: 'Single case study — no national flood model exists yet. The map frames the study area.',
    caseLand: 'Single case study — the Middle Drâa oases. The map frames the analysed area.',
    
    s2: 'Environmental signals', s2sub: 'The current headline of each domain, each drawn in the form that suits its evidence.',
    s3: 'Temporal intelligence', s3sub: 'The national precipitation record — how today compares with a quarter century.',
    s4: 'Provenance', s4sub: 'Where every figure on this page comes from, when it was collected and how complete it is.',
  },
  fr: {
    kicker: 'Observation', title1: 'Le Maroc,', title2: 'observé.', lede: 'Preuves satellitaires, météorologiques et géographiques pour douze régions, une lentille à la fois.', driest: 'Région la plus sèche',
    lenses: 'Lentille thématique', drought: 'Sécheresse', fire: 'Météo du feu', flood: 'Inondation', land: 'Dégradation des terres',
    rank: 'Priorisation des régions', rankSub: { drought: 'La plus sèche d’abord · cliquez pour la fiche région', fire: 'Météo du feu la plus inhabituelle d’abord', flood: 'Couverture des études de cas', land: 'Couverture des études de cas' },
    open: 'Ouvrir le module', month: 'Mois', noData: 'aucune donnée',
    caseStudy: 'Étude de cas unique — aucun modèle inondation national n’existe encore. La carte cadre la zone d’étude.',
    caseLand: 'Étude de cas unique — les oasis du Moyen Drâa. La carte cadre la zone analysée.',
    
    s2: 'Signaux environnementaux', s2sub: 'Le constat actuel de chaque domaine, chacun dessiné sous la forme qui convient à ses preuves.',
    s3: 'Intelligence temporelle', s3sub: 'L’historique national des précipitations — la situation actuelle comparée à un quart de siècle.',
    s4: 'Provenance', s4sub: 'D’où vient chaque chiffre de cette page, quand il a été collecté et à quel point il est complet.',
  },
}

const bbox2bounds = (b: number[]): [[number, number], [number, number]] => [[b[0], b[1]], [b[2], b[3]]]
const FULL_KEY = 'full (+historical)'
const DRY_WET = [
  { from: -10, to: -2, color: 'rgba(216,97,60,0.16)' },
  { from: -2, to: -1.5, color: 'rgba(216,97,60,0.10)' },
  { from: -1.5, to: -1, color: 'rgba(216,97,60,0.05)' },
  { from: 1, to: 10, color: 'rgba(47,164,181,0.09)' },
]

export default function Overview() {
  const { lang } = useI18n()
  const t = T[lang] ?? T.en
  const drought = useDrought()
  const fire = useFire()
  const geo = useRegionsGeo()

  const driest = drought.data && Object.entries(drought.data.regions).filter(([, r]) => r.spi3.value !== null).sort((a, b) => (a[1].spi3.value ?? 0) - (b[1].spi3.value ?? 0))[0]
  const spiMonth = drought.data && Object.values(drought.data.regions)[0]?.spi3.month?.slice(0, 7)
  const geoName = (id: string) => (geo.data?.features.find((f) => f.properties?.region_id === id)?.properties as any)?.name ?? prettyRegion(id)

  const narrow = useNarrow()
  const masthead = (
    <div className="obs-title">
      <div className="eyebrow mono"><b>●</b> {t.kicker} · {fire.data?.firms.acquired_at ? new Date(fire.data.firms.acquired_at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—'}</div>
      <h2>{t.title1} <span>{t.title2}</span></h2>
      <p>{t.lede}</p>
      {driest && (
        <div className="obs-finding mono">
          <span>{t.driest} · SPI-3 · {spiMonth}</span>
          <b>{fmt(driest[1].spi3.value, 2).replace('-', '−')}</b>
          <em>{geoName(driest[0])}</em>
        </div>
      )}
    </div>
  )

  return (
    <div className="page observatory">
      <section className="obs-stage" aria-label={`${t.title1} ${t.title2}`}>
        {narrow && masthead}
        <Atlas lang={lang} narrow={narrow} masthead={narrow ? undefined : masthead} />
      </section>

      <div className="page-inner brief">
        <OpeningFacts lang={lang} />
        <Mission k="overview" />
        <Section n="01" title={t.s2} sub={t.s2sub}><Signals lang={lang} /></Section>
        <Section n="02" title={t.s3} sub={t.s3sub}><Temporal lang={lang} /></Section>
        <Section n="03" title={t.s4} sub={t.s4sub}><Provenance lang={lang} /></Section>
      </div>
    </div>
  )
}

/** Below 1100 px the caption leaves the map and sits above it, so it never covers the country. */
function useNarrow() {
  const q = '(max-width: 1100px)'
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setNarrow(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return narrow
}

function Section({ n, title, sub, children }: { n: string; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="brief-sec" aria-labelledby={`sec-${n}`}>
      <header className="sec-head">
        <span className="sec-n mono">§ {n}</span>
        <h3 id={`sec-${n}`}>{title}</h3>
        <p>{sub}</p>
      </header>
      {children}
    </section>
  )
}

function OpeningFacts({ lang }: { lang: Lang }) {
  const fr = lang === 'fr'
  const ds = useDatasets()
  const drought = useDrought()
  const geo = useRegionsGeo()
  const n = ds.data?.length ?? 0
  const obs = ds.data?.filter((d) => d.origin === 'observed').length ?? 0
  const climate = ds.data?.find((d) => d.id === 'shared.climate.monthly')
  const valid = drought.data?.national_series.filter((p) => p.spi12_mean !== null) ?? []
  return (
    <dl className="brief-facts">
      <div><dt>{fr ? 'Couverture' : 'Coverage'}</dt><dd>{geo.data?.features.length ?? '—'} <small>{fr ? 'régions ADM1' : 'ADM1 regions'}</small></dd></div>
      <div><dt>{fr ? 'Jeux de données' : 'Datasets'}</dt><dd>{n || '—'} <small>{obs} {fr ? 'observés' : 'observed'} · {n - obs} {fr ? 'dérivés' : 'derived'}</small></dd></div>
      <div><dt>{fr ? 'Archive climatique' : 'Climate record'}</dt><dd>{climate ? `${climate.observation_start?.slice(0, 4)}–${climate.observation_end?.slice(0, 4)}` : '—'} <small>NASA POWER</small></dd></div>
      <div><dt>{fr ? 'Indice SPI-12' : 'SPI-12 index'}</dt><dd>{valid.length ? `${valid[0].month.slice(0, 4)}–${valid.at(-1)!.month.slice(0, 4)}` : '—'} <small>{valid.length} {fr ? 'mois' : 'months'} · → {valid.at(-1)?.month.slice(0, 7)}</small></dd></div>
    </dl>
  )
}

/* ============================================================================ § 01 — the atlas */
function Atlas({ lang, masthead, narrow }: { lang: Lang; masthead?: ReactNode; narrow?: boolean }) {
  const t = T[lang] ?? T.en
  const fr = lang === 'fr'
  const fire = useFire()
  const firms = useFirms()
  const geo = useRegionsGeo()
  const layers = useLayers()
  const floodAreas = useFloodAreas()
  const land = useLand()
  const iriqui = floodAreas.data?.[0]
  const floodReport = useFloodReport(iriqui?.key ?? null)

  const [lens, setLens] = useState<Lens>('drought')
  const [indicator, setIndicator] = useState<Indicator>('spi3')
  const [month, setMonth] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [basemap, setBasemap] = useState<Basemap>('dark')

  const indMap = useQuery({
    queryKey: ['ind-map', indicator, month],
    queryFn: () => api<{ month: string; values: Record<string, number>; available_months: string[] }>(`/drought/indicator-map?indicator=${indicator}${month ? `&month=${month}` : ''}`),
    enabled: lens === 'drought',
    placeholderData: (p) => p,
  })

  const overlays: GeoOverlay[] = useMemo(() => {
    if (!geo.data) return []
    if (lens === 'drought') {
      const vals = indMap.data?.values ?? {}
      const data = { ...geo.data, features: geo.data.features.map((f) => ({ ...f, properties: { ...f.properties, value: vals[f.properties!.region_id] ?? null } })) }
      return [{ id: 'regions', data, kind: 'choropleth', property: 'value', opacity: 0.78, selectedId: selected, ramp: 'diverging' }]
    }
    if (lens === 'fire') {
      const o: GeoOverlay[] = [{ id: 'regions', data: geo.data, kind: 'choropleth', property: 'hdw_percentile', opacity: 0.7, selectedId: selected, ramp: 'heat' }]
      if (firms.data) o.push({ id: 'firms', data: firms.data, kind: 'points' })
      return o
    }
    return [{ id: 'regions', data: geo.data, kind: 'outline', selectedId: selected }]
  }, [geo.data, lens, indMap.data, firms.data, selected])

  const rasters: RasterOverlay[] = useMemo(() => {
    const want = lens === 'flood' ? ['flood.iriqui_2024.susceptibility', 'flood.iriqui_2024.flood_label'] : lens === 'land' ? ['land.draa_zagora.trend_class'] : []
    return want.map((id) => layers.data?.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l?.bounds && !!l.image_url)
      .map((l, i) => ({ id: l.id, url: l.image_url!, bounds: l.bounds!, opacity: lens === 'land' ? 0.9 : i === 0 ? 0.72 : 0.5 }))
  }, [lens, layers.data])

  const bounds = useMemo(() => {
    if (lens === 'flood' && iriqui) return bbox2bounds(iriqui.bounds_wgs84)
    if (lens === 'land' && land.data?.[0]) return bbox2bounds(land.data[0].bounds_wgs84)
    if (selected && geo.data) {
      const f = geo.data.features.find((x) => x.properties?.region_id === selected)
      if (f?.properties?.bbox) return bbox2bounds(f.properties.bbox)
    }
    return MOROCCO_BOUNDS
  }, [lens, iriqui, land.data, selected, geo.data])

  const ranking = useMemo(() => {
    if (!geo.data || (lens !== 'drought' && lens !== 'fire')) return []
    const rows = geo.data.features.map((f) => {
      const p = f.properties as any
      const v: number | null = lens === 'drought' ? indMap.data?.values[p.region_id] ?? null : p.hdw_percentile ?? null
      return { id: p.region_id as string, name: p.name as string, v }
    }).filter((r): r is { id: string; name: string; v: number } => r.v !== null)
    if (lens === 'fire' || indicator === 't_anom') return rows.sort((a, b) => b.v - a.v)
    return rows.sort((a, b) => a.v - b.v)
  }, [geo.data, lens, indMap.data, indicator])

  const months = indMap.data?.available_months ?? []
  const mIdx = months.indexOf(indMap.data?.month ?? '')
  const dayMax = fire.data ? Math.max(1, ...Object.values(fire.data.firms.by_day)) : 1

  const tooltip = (id: string, p: Record<string, any>) => {
    if (id === 'firms') return <><div className="t-title">FIRMS · {p.sensor}</div><div className="t-row">FRP<b>{fmt(p.frp, 1)} MW</b></div><div className="t-row">{String(p.acq_datetime).slice(0, 16).replace('T', ' ')} UTC<b>{p.confidence}</b></div></>
    if (id !== 'regions') return null
    const v = lens === 'drought' ? indMap.data?.values[p.region_id] : p.hdw_percentile
    return (
      <>
        <div className="t-title">{p.name}</div>
        {lens === 'drought' && <div className="t-row">{indicator === 't_anom' ? 'T anomaly' : indicator.toUpperCase()} · {indMap.data?.month}<b>{v == null ? t.noData : fmt(v, 2, indicator === 't_anom' ? ' °C' : '')}</b></div>}
        {lens === 'fire' && <><div className="t-row">HDW percentile, 7 d<b>p{fmt(v, 0)}</b></div><div className="t-row">FIRMS, 7 d<b>{p.firms_7d ?? 0}</b></div></>}
        {(lens === 'flood' || lens === 'land') && <div className="t-row">SPI-3<b>{fmt(p.spi3, 2)}</b></div>}
      </>
    )
  }

  return (
    <div className={clsx('atlas on-dark', `lens-${lens}`)}>
      <div className="atlas-map">
        <GeoMap basemap={basemap} overlays={overlays} rasters={rasters} bounds={bounds} tooltip={tooltip} ticks="top"
          padding={narrow ? { top: 80, bottom: 150, left: 24, right: 56 } : { top: 50, bottom: 160, left: Math.min(420, Math.round(window.innerWidth * 0.27) + 50), right: 50 }}
          onFeatureClick={(id, p) => id === 'regions' && setSelected(p.region_id)} />
        <div className="obs-head">
        {masthead}
        <div className="atlas-bar" role="toolbar" aria-label={t.lenses}>
          {(['drought', 'fire', 'flood', 'land'] as Lens[]).map((l) => (
            <button key={l} className={clsx('lens', `dom-${l}`)} aria-pressed={lens === l} aria-label={t[l]} title={t[l]}
              onClick={() => { setLens(l); if (l === 'flood' || l === 'land') { setSelected(null); setBasemap('satellite') } else setBasemap('dark') }}>
              {LENS_ICON[l]}<span>{t[l]}</span>
            </button>
          ))}
          <span className="atlas-sep" />
          <div className="seg" role="group" aria-label="Basemap">
            {(['dark', 'satellite'] as Basemap[]).map((b) => <button key={b} aria-pressed={basemap === b} onClick={() => setBasemap(b)}>{BASEMAP_LABEL[b]}</button>)}
          </div>
        </div>
        </div>

        <div className="atlas-strip">
          {lens === 'drought' && (
            <>
              <div className="row between wrap" style={{ marginBottom: 8, gap: 8 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <div className="seg" role="group" aria-label="Indicator">
                    {(['spi3', 'spi12', 't_anom'] as Indicator[]).map((k) => <button key={k} aria-pressed={indicator === k} onClick={() => setIndicator(k)}>{k === 't_anom' ? (fr ? 'Anomalie T°' : 'T anomaly') : k.toUpperCase()}</button>)}
                  </div>
                  <OriginBadge origin="derived" />
                  <span className="faint" style={{ fontSize: 11.5 }}>NASA POWER · {fr ? 'moyennes régionales' : 'regional means'}</span>
                </div>
                <span className="atlas-month mono" aria-live="polite">{indMap.data?.month ?? '—'}</span>
              </div>
              <input className="atlas-scrub" type="range" min={0} max={Math.max(0, months.length - 1)} value={mIdx < 0 ? Math.max(0, months.length - 1) : mIdx} aria-label={t.month}
                onChange={(e) => setMonth(months[+e.target.value])} />
              <div className="row between" style={{ marginTop: 6, alignItems: 'flex-start', gap: 12 }}>
                <span className="legend-scale" style={{ margin: 0 }}>{months[0]}</span>
                <Legend ramp={DIVERGING_RAMP} lo={indicator === 't_anom' ? '−2 °C' : (fr ? '−2 sec' : '−2 dry')} mid="0" hi={indicator === 't_anom' ? '+2 °C' : (fr ? '+2 humide' : '+2 wet')} />
                <span className="legend-scale" style={{ margin: 0 }}>{months.at(-1)}</span>
              </div>
            </>
          )}
          {lens === 'fire' && fire.data && (
            <div className="atlas-fire">
              <div>
                <div className="eyebrow">{fr ? 'Détections FIRMS par jour (UTC)' : 'FIRMS detections per day (UTC)'}</div>
                <div className="days">
                  {Object.entries(fire.data.firms.by_day).map(([d, n]) => (
                    <div key={d} className="day" title={`${d}: ${n}`}><b className="mono">{n}</b><span className="track"><i style={{ height: `${(n / dayMax) * 100}%` }} /></span><span className="mono">{d.slice(5)}</span></div>
                  ))}
                </div>
              </div>
              <div className="stack" style={{ gap: 8, minWidth: 230 }}>
                <Legend ramp={HEAT_RAMP} lo="p0" hi="p100" label={fr ? 'Percentile Hot-Dry-Windy dans l’historique' : 'Hot-Dry-Windy percentile in record'} />
                <span className="row" style={{ gap: 6, fontSize: 11.5, color: 'var(--text-2)' }}><i className="swatch" style={{ background: 'var(--dom-fire)', borderRadius: 99 }} />{fr ? 'détection FIRMS (taille ∝ puissance radiative)' : 'FIRMS detection (size ∝ radiative power)'}</span>
                <span className="row" style={{ gap: 6 }}><OriginBadge origin="observed" /><span className="faint mono" style={{ fontSize: 10.5 }}>{fire.data.firms.acquired_at?.slice(0, 16).replace('T', ' ')} UTC</span></span>
              </div>
            </div>
          )}
          {lens === 'flood' && (
            <div className="atlas-fire">
              <div className="stack" style={{ gap: 6 }}>
                <div className="eyebrow">{fr ? 'Couches affichées' : 'Layers shown'}</div>
                <span className="row" style={{ gap: 8, fontSize: 12 }}><Layers style={{ width: 14 }} />{fr ? 'Susceptibilité inondation (XGBoost, hors-pli)' : 'Flood susceptibility (XGBoost, out-of-fold)'} <OriginBadge origin="model" /></span>
                <span className="row" style={{ gap: 8, fontSize: 12 }}><Layers style={{ width: 14 }} />{fr ? 'Inondation observée (changement MNDWI Sentinel-2)' : 'Observed flooding (Sentinel-2 MNDWI change)'} <OriginBadge origin="derived" /></span>
              </div>
              <Link className="btn sm primary" to="/flood">{t.open} <ArrowUpRight /></Link>
            </div>
          )}
          {lens === 'land' && (
            <div className="atlas-fire">
              <div className="stack" style={{ gap: 6 }}>
                <div className="eyebrow">{fr ? 'Tendance NDVI' : 'NDVI trend'} {land.data?.[0] && `${land.data[0].years[0]}–${land.data[0].years.at(-1)}`}</div>
                <Legend ramp={TREND_RAMP} lo={fr ? 'déclin' : 'decline'} hi={fr ? 'verdissement' : 'greening'} />
                <span className="faint" style={{ fontSize: 11.5 }}><Info style={{ width: 12, verticalAlign: -2 }} /> {fr ? 'Mann-Kendall p < 0,05, pixels végétalisés uniquement.' : 'Mann-Kendall p < 0.05, vegetated pixels only.'}</span>
              </div>
              <Link className="btn sm primary" to="/land">{t.open} <ArrowUpRight /></Link>
            </div>
          )}
        </div>
      </div>

      <aside className="atlas-side" aria-label={t.rank}>
        <Ledger lang={lang} />
        <div className="atlas-panel">
          {selected ? <Dossier id={selected} onClose={() => setSelected(null)} lang={lang} /> : (
            <>
              <header className="side-head">
                <div><div className="eyebrow">{t.rank}</div><h4>{t[lens]}</h4><p>{t.rankSub[lens]}</p></div>
              </header>
              {lens === 'flood' || lens === 'land' ? (
                <div className="case">
                  <p className="muted">{lens === 'flood' ? t.caseStudy : t.caseLand}</p>
                  {lens === 'flood' && iriqui && (
                    <dl className="kv">
                      <dt>{fr ? 'Événement' : 'Event'}</dt><dd>{iriqui.event_date}</dd>
                      <dt>{fr ? 'Grille' : 'Grid'}</dt><dd>{iriqui.resolution_m} m</dd>
                      <dt>{fr ? 'Part inondée' : 'Flooded share'}</dt><dd>{floodReport.data ? fmt(floodReport.data.data.prevalence * 100, 2, ' %') : '—'}</dd>
                      <dt>{fr ? 'Meilleure fusion' : 'Best fusion'}</dt><dd>{floodReport.data ? bestFusion(floodReport.data.fusion) : '—'}</dd>
                    </dl>
                  )}
                  {lens === 'land' && land.data?.[0] && (
                    <dl className="kv">
                      <dt>{fr ? 'Zone d’étude' : 'Study area'}</dt><dd>{fmt(land.data[0].area_km2.study_area, 1)} km²</dd>
                      <dt>{fr ? 'Végétation analysée' : 'Vegetated, analysed'}</dt><dd>{fmt(land.data[0].area_km2.analysed_vegetated, 1)} km²</dd>
                      <dt>{fr ? 'Déclin durable' : 'Persistent decline'}</dt><dd>{fmt(land.data[0].area_km2.persistent_decline, 2)} km²</dd>
                      <dt>{fr ? 'Verdissement' : 'Greening'}</dt><dd>{fmt(land.data[0].area_km2.greening, 2)} km²</dd>
                      <dt>{fr ? 'Années' : 'Years'}</dt><dd>{land.data[0].years[0]}–{land.data[0].years.at(-1)}</dd>
                    </dl>
                  )}
                  <Link className="btn sm" to={lens === 'flood' ? '/flood' : '/land'}>{t.open} <ArrowUpRight /></Link>
                </div>
              ) : (
                <ol className="rank">
                  {ranking.map((r, i) => (
                    <li key={r.id}>
                      <button onClick={() => setSelected(r.id)}>
                        <span className="rk mono">{String(i + 1).padStart(2, '0')}</span>
                        <span className="nm">{r.name}</span>
                        <RankBar lens={lens} v={r.v} />
                        <span className="vl mono">{lens === 'fire' ? `p${r.v.toFixed(0)}` : fmt(r.v, 2)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}

/** The intelligence summary beside the atlas: six facts, each read from a served record. */
function Ledger({ lang }: { lang: Lang }) {
  const fr = lang === 'fr'
  const ds = useDatasets()
  const drought = useDrought()
  const fire = useFire()
  const models = useModels()
  const geo = useRegionsGeo()
  const miss = (ds.data ?? []).map((d) => d.quality?.missing_fraction).filter((v): v is number => typeof v === 'number')
  const dry = drought.data ? Object.values(drought.data.regions).filter((r) => (r.spi3.value ?? 0) <= -1).length : null
  const nReg = drought.data ? Object.keys(drought.data.regions).length : 12
  const reg = (models.data ?? []).filter((m) => m.maturity !== 'unavailable')
  const unavailable = (models.data ?? []).filter((m) => m.maturity === 'unavailable').map((m) => m.domain)
  const latest = drought.data && Object.values(drought.data.regions)[0]?.spi3.month?.slice(0, 7)
  const items: { k: string; v: ReactNode; s: ReactNode; to: string }[] = [
    { k: fr ? 'Couverture' : 'Coverage', v: <>{geo.data?.features.length ?? '—'}<small>{fr ? 'régions' : 'regions'}</small></>, s: 'ADM1 · geoBoundaries', to: '/map' },
    { k: fr ? 'Observations' : 'Observations', v: <>{ds.data?.length ?? '—'}<small>{fr ? 'jeux' : 'datasets'}</small></>, s: `${ds.data?.filter((d) => d.origin === 'observed').length ?? '—'} ${fr ? 'observés' : 'observed'} · ${ds.data?.filter((d) => d.origin === 'derived').length ?? '—'} ${fr ? 'dérivés' : 'derived'}`, to: '/data' },
    { k: fr ? 'Dernière analyse' : 'Latest analysis', v: <>{latest ?? '—'}</>, s: <>FIRMS {fire.data?.firms.acquired_at?.slice(5, 16).replace('T', ' ') ?? '—'} UTC</>, to: '/drought' },
    { k: fr ? 'Indicateurs' : 'Indicators', v: <>{dry ?? '—'}<small>/ {nReg}</small></>, s: fr ? 'régions SPI-3 ≤ −1' : 'regions SPI-3 ≤ −1', to: '/drought' },
    { k: fr ? 'Qualité des données' : 'Data quality', v: <>{miss.length ? fmt(Math.max(...miss) * 100, 1) : '—'}<small>%</small></>, s: fr ? `lacunes max. · ${miss.length} jeux contrôlés` : `max. missing · ${miss.length} datasets checked`, to: '/data' },
    { k: fr ? 'Modèles' : 'Model status', v: <>{reg.length || '—'}<small>{fr ? 'enregistrés' : 'registered'}</small></>, s: <>{reg.filter((m) => m.maturity === 'experimental').length} {fr ? 'expérimental' : 'experimental'}{unavailable.length > 0 && <> · <span className="warn-t">{unavailable.join(', ')} {fr ? 'indisponible' : 'unavailable'}</span></>}</>, to: '/models' },
  ]
  return (
    <dl className="ledger">
      {items.map((i) => (
        <Link key={i.k} to={i.to} className="ledger-item">
          <dt>{i.k}</dt><dd className="lv">{i.v}</dd><dd className="ls">{i.s}</dd>
        </Link>
      ))}
    </dl>
  )
}

function bestFusion(f: Record<string, { pooled_oof: { pr_auc: number | null } }>) {
  const e = Object.entries(f ?? {}).sort((a, b) => (b[1].pooled_oof.pr_auc ?? 0) - (a[1].pooled_oof.pr_auc ?? 0))[0]
  return e ? `${e[0]} · ${fmt(e[1].pooled_oof.pr_auc, 3)}` : '—'
}

function Legend({ ramp, lo, mid, hi, label }: { ramp: [number, string][]; lo: string; mid?: string; hi: string; label?: string }) {
  return (
    <div className="atlas-legend">
      {label && <div className="faint" style={{ fontSize: 11, marginBottom: 4 }}>{label}</div>}
      <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${ramp.map(([p, c]) => `${c} ${p * 100}%`).join(', ')})` }} />
      <div className="legend-scale"><span>{lo}</span>{mid && <span>{mid}</span>}<span>{hi}</span></div>
    </div>
  )
}

/** Fixed scales so bars compare across months: diverging −3..+3 around 0 (SPI, anomaly), 0–100 for percentiles. */
function RankBar({ lens, v }: { lens: Lens; v: number }) {
  if (lens === 'fire') return <span className="rb"><i style={{ left: 0, width: `${Math.max(2, v)}%`, background: 'var(--heat)' }} /></span>
  const c = Math.max(-3, Math.min(3, v))
  const w = (Math.abs(c) / 3) * 50
  return <span className="rb div"><i style={{ left: c < 0 ? `${50 - w}%` : '50%', width: `${Math.max(1, w)}%`, background: c < 0 ? 'var(--div-neg)' : 'var(--div-pos)' }} /></span>
}

function Dossier({ id, onClose, lang }: { id: string; onClose: () => void; lang: Lang }) {
  const r = useDroughtRegion(id)
  const fire = useFire()
  const geo = useRegionsGeo()
  const p = geo.data?.features.find((f) => f.properties?.region_id === id)?.properties as any
  const f = fire.data?.regions[id]
  const series = (r.data?.series ?? []).slice(-72)
  const fr = lang === 'fr'
  return (
    <>
      <header className="side-head">
        <div><div className="eyebrow">{fr ? 'Fiche région · multi-aléas' : 'Region dossier · multi-hazard'}</div><h4>{p?.name ?? prettyRegion(id)}</h4><p className="mono">{p?.shapeISO} · {p?.centroid ? `${Math.abs(p.centroid[1]).toFixed(2)}°N ${Math.abs(p.centroid[0]).toFixed(2)}°W` : ''}</p></div>
        <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={onClose} aria-label="Close dossier"><X style={{ width: 14 }} /></button>
      </header>
      <div className="dossier">
        <section className="dom-drought">
          <h4><IcoDrought />{fr ? 'Sécheresse météorologique' : 'Meteorological drought'}<OriginBadge origin="derived" /></h4>
          <Gauge label="SPI-3" v={r.data?.spi3.value ?? null} cls={r.data?.spi3.class} />
          <Gauge label="SPI-12" v={r.data?.spi12.value ?? null} cls={r.data?.spi12.class} />
          <div className="row between" style={{ fontSize: 12 }}><span className="faint">{fr ? 'Anomalie de température' : 'Temperature anomaly'}</span><span className="mono">{fmt(r.data?.temp_anomaly_c ?? null, 2, ' °C')}</span></div>
          {series.length > 0 && (
            <div className="dossier-spark">
              <SpiStrip series={series} />
              <div className="legend-scale"><span>{series[0].month.slice(0, 7)}</span><span>SPI-3 · {fr ? '6 ans' : '6 years'}</span><span>{series.at(-1)!.month.slice(0, 7)}</span></div>
            </div>
          )}
        </section>
        <section className="dom-fire">
          <h4><IcoFire />{fr ? 'Météo du feu' : 'Fire weather'}<OriginBadge origin="derived" /></h4>
          <div className="row between" style={{ fontSize: 12 }}><span className="faint">{fr ? 'Hot-Dry-Windy, moyenne 7 j' : 'Hot-Dry-Windy, 7-day mean'}</span><span className="mono">{fmt(f?.hdw_last7_mean ?? null, 1)}</span></div>
          <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={f?.hdw_percentile_in_record ?? 0} aria-label="HDW percentile"><i style={{ width: `${f?.hdw_percentile_in_record ?? 0}%` }} /></div>
          <div className="row between" style={{ fontSize: 11.5 }}><span className="faint">{fr ? 'percentile dans l’historique' : 'percentile in record'} {f?.record.start?.slice(0, 4)}–{f?.record.end?.slice(0, 4)}</span><span className="mono">p{f ? f.hdw_percentile_in_record.toFixed(0) : '—'}</span></div>
          <div className="row between" style={{ fontSize: 12 }}><span className="faint">{fr ? 'Détections FIRMS, 7 j' : 'FIRMS detections, 7 d'}</span><span className="row" style={{ gap: 6 }}><span className="mono">{fire.data?.firms.by_region[id] ?? 0}</span><OriginBadge origin="observed" /></span></div>
        </section>
        <div className="row wrap" style={{ gap: 6 }}>
          <Link className="btn sm" to={`/temporal?region=${id}`}>{fr ? 'Séries temporelles' : 'Time series'} <ArrowUpRight /></Link>
          <Link className="btn sm ghost" to="/drought">{fr ? 'Sécheresse' : 'Drought'}</Link>
          <Link className="btn sm ghost" to="/fire">{fr ? 'Feux' : 'Fire'}</Link>
        </div>
      </div>
    </>
  )
}

function Gauge({ label, v, cls }: { label: string; v: number | null; cls?: string | null }) {
  const c = v === null ? 0 : Math.max(-3, Math.min(3, v))
  return (
    <div className="gauge">
      <div className="row between" style={{ fontSize: 12 }}><span className="faint">{label}</span><span><span className="mono">{fmt(v, 2)}</span> <span className="faint">{cls ?? ''}</span></span></div>
      <div className="gauge-track"><span className="gauge-mid" />{v !== null && <i style={{ left: `${((c + 3) / 6) * 100}%` }} />}</div>
    </div>
  )
}

/** Monthly SPI-3 as a one-row diverging heat strip; months without a value stay empty (hatched). */
function SpiStrip({ series }: { series: { month: string; spi3: number | null }[] }) {
  return (
    <div className="spi-strip" role="img" aria-label="Monthly SPI-3, last six years">
      {series.map((s) => <i key={s.month} title={`${s.month.slice(0, 7)}: ${s.spi3 === null ? 'no data' : s.spi3.toFixed(2)}`} className={s.spi3 === null ? 'na' : ''} style={s.spi3 === null ? undefined : { background: spiColor(s.spi3) }} />)}
    </div>
  )
}

/* ============================================================================ § 02 — environmental signals */
function Signals({ lang }: { lang: Lang }) {
  const fr = lang === 'fr'
  const drought = useDrought()
  const fire = useFire()
  const land = useLand()
  const floodAreas = useFloodAreas()
  const iriqui = floodAreas.data?.[0]
  const fl = useFloodReport(iriqui?.key ?? null)
  const geo = useRegionsGeo()
  const nameOf = (id: string) => (geo.data?.features.find((f) => f.properties?.region_id === id)?.properties as any)?.name ?? prettyRegion(id)
  const l0 = land.data?.[0]

  return (
    <div className="signals">
      {/* Flood — water, a ladder of evidence */}
      <article className="signal dom-flood">
        <header><span className="sig-n mono">02.1</span><IcoFlood /><h4>{fr ? 'Observations d’inondation' : 'Flood observations'}</h4><OriginBadge origin="model" /></header>
        <div className="sig-fig">{fl.data ? fmt(fl.data.ablation[FULL_KEY]?.xgboost.pooled_oof.pr_auc ?? null, 3) : '—'}<small>PR-AUC</small></div>
        <p className="sig-cap">{fr ? 'Validation spatiale par blocs, Iriqui (sept. 2024). Chaque palier ajoute une modalité.' : 'Spatial block validation, Iriqui (Sept. 2024). Each rung adds a modality.'}</p>
        {fl.data && <FloodLadder r={fl.data} fr={fr} />}
        <footer><span className="mono">Sentinel-1/2 · CHIRPS · DEM</span><Link to="/flood">{fr ? 'Inondation' : 'Flood'} <ArrowUpRight /></Link></footer>
      </article>

      {/* Fire — thermal detections, one column per day */}
      <article className="signal dom-fire">
        <header><span className="sig-n mono">02.2</span><IcoFire /><h4>{fr ? 'Observations de feux' : 'Fire observations'}</h4><OriginBadge origin="observed" /></header>
        <div className="sig-fig">{fire.data?.firms.detections ?? '—'}<small>{fr ? 'détections · 7 j' : 'detections · 7 d'}</small></div>
        <p className="sig-cap">{fr ? 'Anomalies thermiques VIIRS/MODIS par jour UTC — instantanés au passage du satellite, pas un flux en direct.' : 'VIIRS/MODIS thermal anomalies per UTC day — snapshots at overpass time, not a live feed.'}</p>
        {fire.data && <FireColumns byDay={fire.data.firms.by_day} />}
        <footer><span className="mono">NASA FIRMS · {fire.data?.firms.acquired_at?.slice(0, 10)}</span><Link to="/fire">{fr ? 'Feux' : 'Fire'} <ArrowUpRight /></Link></footer>
      </article>

      {/* Vegetation — a proportion of land, strata-like */}
      <article className="signal dom-land">
        <header><span className="sig-n mono">02.3</span><IcoLand /><h4>{fr ? 'Évolution de la végétation' : 'Vegetation change'}</h4><OriginBadge origin="derived" /></header>
        <div className="sig-fig">{l0 ? fmt(l0.area_km2.persistent_decline, 1) : '—'}<small>km² {fr ? 'en déclin' : 'in decline'}</small></div>
        <p className="sig-cap">{fr ? 'Tendance NDVI significative (Mann-Kendall p < 0,05) sur la végétation analysée, oasis du Moyen Drâa.' : 'Significant NDVI trend (Mann-Kendall p < 0.05) over analysed vegetation, Middle Drâa oases.'}{l0 && ` ${l0.years[0]}–${l0.years.at(-1)}.`}</p>
        {l0 && <LandSplit a={l0.area_km2} fr={fr} />}
        <footer><span className="mono">Sentinel-2 L2A · {fr ? 'annuel' : 'annual'}</span><Link to="/land">{fr ? 'Terres' : 'Land'} <ArrowUpRight /></Link></footer>
      </article>

      {/* Drought — every region on one diverging axis */}
      <article className="signal dom-drought">
        <header><span className="sig-n mono">02.4</span><IcoDrought /><h4>{fr ? 'Indicateurs de sécheresse' : 'Drought indicators'}</h4><OriginBadge origin="derived" /></header>
        <div className="sig-fig">{drought.data ? Object.values(drought.data.regions).filter((r) => (r.spi3.value ?? 0) <= -1).length : '—'}<small>/ 12 {fr ? 'régions ≤ −1' : 'regions ≤ −1'}</small></div>
        <p className="sig-cap">{fr ? 'SPI-3 de chaque région (référence 1991–2020), sur un même axe sec ↔ humide.' : 'Each region’s SPI-3 (1991–2020 reference) on one dry ↔ wet axis.'}</p>
        {drought.data && <SpiDots regions={drought.data.regions} nameOf={nameOf} fr={fr} />}
        <footer><span className="mono">NASA POWER · {Object.values(drought.data?.regions ?? {})[0]?.spi3.month?.slice(0, 7)}</span><Link to="/drought">{fr ? 'Sécheresse' : 'Drought'} <ArrowUpRight /></Link></footer>
      </article>
    </div>
  )
}

/** PR-AUC as modalities are added, against the prevalence floor (a random classifier) and the topographic heuristic. */
function FloodLadder({ r, fr }: { r: any; fr: boolean }) {
  const rows: { k: string; v: number | null; ref?: boolean }[] = [
    { k: fr ? 'aléatoire (prévalence)' : 'random (prevalence)', v: r.data?.prevalence ?? null, ref: true },
    { k: fr ? 'heuristique topographique' : 'topographic heuristic', v: (Object.values(r.baselines ?? {})[0] as any)?.pooled_oof.pr_auc ?? null, ref: true },
    { k: 'satellite', v: r.ablation?.satellite?.xgboost.pooled_oof.pr_auc ?? null },
    { k: '+ ' + (fr ? 'météorologie' : 'meteorology'), v: r.ablation?.['satellite+meteorological']?.xgboost.pooled_oof.pr_auc ?? null },
    { k: '+ ' + (fr ? 'géospatial' : 'geospatial'), v: r.ablation?.['satellite+meteorological+geospatial']?.xgboost.pooled_oof.pr_auc ?? null },
    { k: '+ ' + (fr ? 'historique' : 'historical'), v: r.ablation?.[FULL_KEY]?.xgboost.pooled_oof.pr_auc ?? null },
  ]
  const W = 260, L = 0, R = 52, rowH = 25
  const x = (v: number) => L + v * (W - L - R)
  const steps = rows.slice(2).filter((s) => s.v !== null)
  return (
    <svg className="sig-viz" viewBox={`0 0 ${W} ${rows.length * rowH + 16}`} role="img" aria-label="PR-AUC by modality">
      {[0, 0.5, 1].map((t) => <g key={t}><line x1={x(t)} x2={x(t)} y1={0} y2={rows.length * rowH} className="sv-grid" /><text x={x(t)} y={rows.length * rowH + 12} className="sv-tick" textAnchor="middle">{t}</text></g>)}
      <path d={steps.map((s, i) => `${i ? 'L' : 'M'}${x(s.v!)},${(rows.indexOf(s) + 0.5) * rowH}`).join('')} className="sv-ladder" />
      {rows.map((s, i) => s.v !== null && (
        <g key={s.k}>
          <line x1={x(0)} x2={x(s.v)} y1={(i + 0.5) * rowH} y2={(i + 0.5) * rowH} className={s.ref ? 'sv-ref' : 'sv-stem'} />
          <circle cx={x(s.v)} cy={(i + 0.5) * rowH} r={s.ref ? 3 : 4} className={s.ref ? 'sv-dot-ref' : 'sv-dot'} />
          <text x={W} y={(i + 0.5) * rowH + 3.5} className="sv-val" textAnchor="end">{s.v.toFixed(3)}</text>
          <text x={4} y={(i + 0.5) * rowH - 5} className="sv-lab">{s.k}</text>
        </g>
      ))}
    </svg>
  )
}

function FireColumns({ byDay }: { byDay: Record<string, number> }) {
  const e = Object.entries(byDay)
  const mx = Math.max(1, ...e.map(([, n]) => n))
  const W = 260, H = 120, bw = W / Math.max(1, e.length)
  return (
    <svg className="sig-viz" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="FIRMS detections per day">
      <line x1={0} x2={W} y1={H} y2={H} className="sv-base" />
      {e.map(([d, n], i) => {
        const h = (n / mx) * (H - 18)
        return (
          <g key={d}>
            <title>{`${d}: ${n}`}</title>
            <rect x={i * bw + bw * 0.3} width={bw * 0.4} y={H - h} height={h} className="sv-col" rx={1} />
            <text x={i * bw + bw / 2} y={H - h - 5} className="sv-val" textAnchor="middle">{n}</text>
            <text x={i * bw + bw / 2} y={H + 13} className="sv-tick" textAnchor="middle">{d.slice(8)}</text>
          </g>
        )
      })}
    </svg>
  )
}

/** Analysed vegetated area split into significant decline, significant greening and no significant trend. */
function LandSplit({ a, fr }: { a: Record<string, number>; fr: boolean }) {
  const tot = a.analysed_vegetated || 1
  const parts = [
    { k: fr ? 'déclin' : 'decline', v: a.persistent_decline ?? 0, c: TREND_RAMP[0][1] },
    { k: fr ? 'sans tendance' : 'no trend', v: Math.max(0, tot - (a.persistent_decline ?? 0) - (a.greening ?? 0)), c: 'var(--surface-3)' },
    { k: fr ? 'verdissement' : 'greening', v: a.greening ?? 0, c: TREND_RAMP[2][1] },
  ]
  return (
    <div className="sig-viz land-split">
      <div className="ls-bar" role="img" aria-label="Share of analysed vegetated area">
        {parts.map((p) => <i key={p.k} style={{ flexGrow: p.v, background: p.c }} title={`${p.k}: ${p.v.toFixed(2)} km²`} />)}
      </div>
      <div className="ls-strata" aria-hidden>{Array.from({ length: 4 }, (_, i) => <span key={i} />)}</div>
      <dl className="ls-legend">
        {parts.map((p) => (
          <div key={p.k}><dt><i className="swatch" style={{ background: p.c }} />{p.k}</dt><dd className="mono">{p.v.toFixed(2)} km² · {((p.v / tot) * 100).toFixed(1)} %</dd></div>
        ))}
      </dl>
    </div>
  )
}

function SpiDots({ regions, nameOf, fr }: { regions: Record<string, { spi3: { value: number | null } }>; nameOf: (id: string) => string; fr: boolean }) {
  const e = Object.entries(regions).filter(([, r]) => r.spi3.value !== null).sort((a, b) => a[1].spi3.value! - b[1].spi3.value!)
  const W = 260, H = 120, x = (v: number) => 8 + ((Math.max(-3, Math.min(3, v)) + 3) / 6) * (W - 16)
  return (
    <svg className="sig-viz" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="SPI-3 by region">
      <rect x={x(-3)} width={x(-1) - x(-3)} y={0} height={H} className="sv-dryband" />
      {[-2, -1, 0, 1, 2].map((t) => <g key={t}><line x1={x(t)} x2={x(t)} y1={0} y2={H} className={t === 0 ? 'sv-zero' : 'sv-grid'} /><text x={x(t)} y={H + 13} className="sv-tick" textAnchor="middle">{t > 0 ? `+${t}` : t}</text></g>)}
      {e.map(([id, r], i) => {
        const cy = 8 + (i / Math.max(1, e.length - 1)) * (H - 16)
        return (
          <g key={id}>
            <title>{`${nameOf(id)}: ${r.spi3.value!.toFixed(2)}`}</title>
            <line x1={x(0)} x2={x(r.spi3.value!)} y1={cy} y2={cy} className="sv-stem" />
            <circle cx={x(r.spi3.value!)} cy={cy} r={3.6} fill={spiColor(r.spi3.value!)} className="sv-ring" />
          </g>
        )
      })}
      {e[0] && <text x={x(e[0][1].spi3.value!) + 7} y={11} className="sv-val">{nameOf(e[0][0]).split('-')[0]}</text>}
      <text x={x(-3)} y={-4} className="sv-tick" textAnchor="start">{fr ? 'sec' : 'dry'}</text>
      <text x={x(3)} y={-4} className="sv-tick" textAnchor="end">{fr ? 'humide' : 'wet'}</text>
    </svg>
  )
}

/* ============================================================================ § 03 — temporal intelligence */
function Temporal({ lang }: { lang: Lang }) {
  const fr = lang === 'fr'
  const drought = useDrought()
  const s = (drought.data?.national_series ?? [])
  const lastValid = s.reduce((acc, p, i) => (p.spi12_mean !== null ? i : acc), -1)
  const series = lastValid >= 0 ? s.slice(0, lastValid + 1) : []
  const valid = series.filter((p) => p.spi12_mean !== null)
  const minI = series.reduce((acc, p, i) => (p.spi12_mean !== null && (acc < 0 || p.spi12_mean < series[acc].spi12_mean!) ? i : acc), -1)
  const dryMonths = valid.filter((p) => p.spi12_mean! <= -1).length
  const recent = valid.slice(-60), early = valid.slice(0, 60)
  const share = (a: typeof valid) => (a.length ? (a.filter((p) => p.spi12_mean! <= -1).length / a.length) * 100 : 0)
  return (
    <div className="temporal">
      <div className="temporal-chart">
        {series.length > 0 ? (
          <LineChart x={series.map((p) => p.month.slice(0, 7))} zeroLine bands={DRY_WET} height={300}
            formatX={(m) => m.slice(0, 4)} formatY={(v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1))}
            series={[{ key: 'n', label: fr ? 'SPI-12, moyenne nationale' : 'SPI-12, national mean', color: 'var(--dom-drought)', values: series.map((p) => p.spi12_mean) }]}
            annotations={[
              ...(minI >= 0 ? [{ i: minI, label: `${fr ? 'minimum' : 'driest'} ${series[minI].month.slice(0, 7)} · ${series[minI].spi12_mean!.toFixed(2).replace('-', '−')}`, align: 'right' as const, row: 1 }] : []),
              { i: series.length - 1, label: `${fr ? 'dernier' : 'latest'} ${series.at(-1)!.month.slice(0, 7)} · ${fmt(series.at(-1)!.spi12_mean, 2)}`, align: 'right' as const },
            ]} />
        ) : <div className="skeleton" style={{ height: 300 }} />}
        <div className="chart-foot"><OriginBadge origin="derived" /><span className="faint">{fr ? 'Moyenne non pondérée des 12 régions · bandes : sécheresse modérée (≤ −1), sévère (≤ −1,5), extrême (≤ −2)' : 'Unweighted mean of the 12 regions · bands: moderate (≤ −1), severe (≤ −1.5), extreme (≤ −2) drought'}</span></div>
      </div>
      <aside className="temporal-notes">
        <div className="tn">
          <div className="eyebrow">{fr ? 'Mois en sécheresse' : 'Months in drought'}</div>
          <div className="tn-v">{valid.length ? dryMonths : '—'}<small>/ {valid.length}</small></div>
          <p>{fr ? 'mois avec SPI-12 national ≤ −1 depuis' : 'months with national SPI-12 ≤ −1 since'} {valid[0]?.month.slice(0, 4)}</p>
        </div>
        <div className="tn">
          <div className="eyebrow">{fr ? 'Cinq dernières années' : 'Last five years'}</div>
          <div className="tn-v">{valid.length ? share(recent).toFixed(0) : '—'}<small>%</small></div>
          <p>{fr ? 'des mois ≤ −1, contre' : 'of months ≤ −1, against'} <b className="mono">{share(early).toFixed(0)} %</b> {fr ? 'sur les cinq premières' : 'in the first five'} ({early[0]?.month.slice(0, 4)}–{early.at(-1)?.month.slice(0, 4)})</p>
        </div>
        <p className="tn-note"><Info style={{ width: 12, verticalAlign: -2 }} /> {fr ? 'Description de la série servie, pas une tendance testée ni une prévision.' : 'A description of the served series — not a tested trend or a forecast.'} <Link to="/temporal">{fr ? 'Analyse temporelle' : 'Temporal analysis'} →</Link></p>
      </aside>
    </div>
  )
}

/* ============================================================================ § 04 — provenance */
function Provenance({ lang }: { lang: Lang }) {
  const fr = lang === 'fr'
  const ds = useDatasets()
  const rows = [...(ds.data ?? [])].sort((a, b) => (a.origin === b.origin ? a.id.localeCompare(b.id) : a.origin === 'observed' ? -1 : 1))
  return (
    <div className="table-wrap prov">
      <table className="data">
        <thead><tr>
          <th>{fr ? 'Jeu de données' : 'Dataset'}</th><th>{fr ? 'Origine' : 'Origin'}</th><th>{fr ? 'Source' : 'Source'}</th>
          <th>{fr ? 'Période observée' : 'Observed period'}</th><th>{fr ? 'Collecté' : 'Collected'}</th><th className="num">{fr ? 'Lacunes' : 'Missing'}</th><th>{fr ? 'Licence' : 'Licence'}</th>
        </tr></thead>
        <tbody>
          {ds.isLoading && Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={7}><div className="skeleton" style={{ height: 14 }} /></td></tr>)}
          {rows.map((d) => {
            const mf = d.quality?.missing_fraction
            return (
              <tr key={d.id}>
                <td><Link to={`/data?dataset=${encodeURIComponent(d.id)}`} className="prov-name">{d.name}</Link><div className="mono faint" style={{ fontSize: 10.5 }}>{d.id}</div></td>
                <td><OriginBadge origin={d.origin} /></td>
                <td style={{ maxWidth: 260 }}>{d.source}</td>
                <td className="mono" style={{ whiteSpace: 'nowrap' }}>{d.observation_start?.slice(0, 10) ?? '—'} → {d.observation_end?.slice(0, 10) ?? '—'}</td>
                <td className="mono" style={{ whiteSpace: 'nowrap' }}>{d.acquired_at.slice(0, 10)}</td>
                <td className="num">{typeof mf === 'number' ? `${(mf * 100).toFixed(1)} %` : <span className="faint">n/a</span>}</td>
                <td className="faint" style={{ maxWidth: 160 }}>{d.license}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
