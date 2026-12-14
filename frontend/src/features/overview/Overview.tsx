// Environmental Intelligence Center — the map is the workspace. One thematic lens at a time (drought, fire, flood,
// land); a left rail gives each domain's current headline from stored results, a right panel ranks regions or profiles
// the selected one across hazards, and a bottom strip carries the lens's evidence. Nothing is computed here that the
// API does not serve: months without data stay empty, and each figure carries its origin.
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowUpRight, CloudRain, Flame, Info, Layers, Sprout, Waves, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../app/i18n'
import { Sparkline } from '../../charts/charts'
import { OriginBadge, fmt, prettyRegion } from '../../components/ui'
import { useDrought, useDroughtRegion, useFire, useFirms, useFloodAreas, useFloodReport, useLand, useLayers, useRegionsGeo } from '../../hooks/useApi'
import { GeoMap, MOROCCO_BOUNDS, type Basemap, type GeoOverlay, type RasterOverlay } from '../../maps/GeoMap'
import { api } from '../../services/api'
import { DIVERGING_RAMP, HEAT_RAMP, spiColor } from '../../charts/scales'

type Lens = 'drought' | 'fire' | 'flood' | 'land'
type Indicator = 'spi3' | 'spi12' | 't_anom'
type Lang = 'en' | 'fr'

const LENS_ICON: Record<Lens, ReactNode> = { drought: <CloudRain />, fire: <Flame />, flood: <Waves />, land: <Sprout /> }

const T = {
  en: {
    lenses: 'Thematic lens', drought: 'Drought', fire: 'Fire weather', flood: 'Flood', land: 'Land degradation',
    rank: 'Region triage', rankSub: { drought: 'Driest first · click to open a region', fire: 'Most unusual fire weather first', flood: 'Case-study coverage', land: 'Case-study coverage' },
    open: 'Open module', month: 'Month', noData: 'no data',
    caseStudy: 'Single case study — no national flood model exists yet. The map frames the study area.',
    caseLand: 'Single case study — the Middle Drâa oases. The map frames the analysed area.',
  },
  fr: {
    lenses: 'Lentille thématique', drought: 'Sécheresse', fire: 'Météo du feu', flood: 'Inondation', land: 'Dégradation des terres',
    rank: 'Priorisation des régions', rankSub: { drought: 'La plus sèche d’abord · cliquez pour ouvrir', fire: 'Météo du feu la plus inhabituelle d’abord', flood: 'Couverture des études de cas', land: 'Couverture des études de cas' },
    open: 'Ouvrir le module', month: 'Mois', noData: 'aucune donnée',
    caseStudy: 'Étude de cas unique — aucun modèle inondation national n’existe encore. La carte cadre la zone d’étude.',
    caseLand: 'Étude de cas unique — les oasis du Moyen Drâa. La carte cadre la zone analysée.',
  },
}

const bbox2bounds = (b: number[]): [[number, number], [number, number]] => [[b[0], b[1]], [b[2], b[3]]]
const FULL_KEY = 'full (+historical)'

export default function Overview() {
  const { lang } = useI18n()
  const t = T[lang] ?? T.en
  const fr = lang === 'fr'
  const drought = useDrought()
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
      return [{ id: 'regions', data, kind: 'choropleth', property: 'value', opacity: 0.68, selectedId: selected, ramp: 'diverging' }]
    }
    if (lens === 'fire') {
      const o: GeoOverlay[] = [{ id: 'regions', data: geo.data, kind: 'choropleth', property: 'hdw_percentile', opacity: 0.62, selectedId: selected, ramp: 'heat' }]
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
  const firstSpi = drought.data && Object.values(drought.data.regions)[0]?.spi3.month?.slice(0, 7)
  const topFire = fire.data && Object.entries(fire.data.regions).sort((a, b) => b[1].hdw_percentile_in_record - a[1].hdw_percentile_in_record)[0]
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
    <div className="page full cc">
      <GeoMap basemap={basemap} overlays={overlays} rasters={rasters} bounds={bounds} tooltip={tooltip} className="map-root cc-map"
        padding={{ top: 80, bottom: 140, left: 320, right: 380 }}
        onFeatureClick={(id, p) => id === 'regions' && setSelected(p.region_id)} />

      <div className="cc-lensbar glass" role="toolbar" aria-label={t.lenses}>
        {(['drought', 'fire', 'flood', 'land'] as Lens[]).map((l) => (
          <button key={l} className={clsx('lens', `dom-${l}`)} aria-pressed={lens === l} aria-label={t[l]} title={t[l]} onClick={() => { setLens(l); if (l === 'flood' || l === 'land') { setSelected(null); setBasemap('satellite') } }}>
            {LENS_ICON[l]}<span>{t[l]}</span>
          </button>
        ))}
        <span className="cc-sep" />
        <div className="seg" role="group" aria-label="Basemap">
          {(['dark', 'satellite'] as Basemap[]).map((b) => <button key={b} aria-pressed={basemap === b} onClick={() => setBasemap(b)}>{b === 'satellite' ? 'Sentinel-2' : 'Dark'}</button>)}
        </div>
      </div>

      <aside className="cc-rail" aria-label="Domain pulse">
        <PulseCard lens="drought" active={lens === 'drought'} onClick={() => setLens('drought')} title={t.drought}
          headline={drought.data ? `${Object.values(drought.data.regions).filter((r) => (r.spi3.value ?? 0) <= -1).length}/12` : '—'}
          unit={fr ? 'régions avec SPI-3 ≤ −1' : 'regions with SPI-3 ≤ −1'} meta={firstSpi && `${fr ? 'mois' : 'month'} ${firstSpi}`}
          spark={drought.data?.national_series.slice(-60).map((p) => p.spi12_mean)} sparkLabel={fr ? 'SPI-12 national moyen, 5 ans' : 'National mean SPI-12, 5 years'} origin="derived" />
        <PulseCard lens="fire" active={lens === 'fire'} onClick={() => setLens('fire')} title={t.fire}
          headline={fire.data ? String(fire.data.firms.detections) : '—'} unit={fr ? 'détections FIRMS · 7 j' : 'FIRMS detections · 7 d'}
          meta={topFire && `HDW p${topFire[1].hdw_percentile_in_record.toFixed(0)} · ${prettyRegion(topFire[0])}`}
          spark={fire.data ? Object.values(fire.data.firms.by_day) : undefined} sparkLabel={fr ? 'détections par jour' : 'detections per day'} origin="observed" />
        <PulseCard lens="flood" active={lens === 'flood'} onClick={() => { setLens('flood'); setSelected(null); setBasemap('satellite') }} title={t.flood}
          headline={floodReport.data ? fmt(floodReport.data.ablation[FULL_KEY]?.xgboost.pooled_oof.pr_auc ?? null, 3) : '—'}
          unit={fr ? 'PR-AUC en validation spatiale' : 'PR-AUC, spatial validation'}
          meta={floodReport.data && `${fr ? 'référence topographique' : 'topographic baseline'} ${fmt(Object.values(floodReport.data.baselines)[0]?.pooled_oof.pr_auc ?? null, 3)}`} origin="model" />
        <PulseCard lens="land" active={lens === 'land'} onClick={() => { setLens('land'); setSelected(null); setBasemap('satellite') }} title={t.land}
          headline={land.data?.[0] ? fmt(land.data[0].area_km2.persistent_decline, 1) : '—'} unit={fr ? 'km² en déclin durable' : 'km² in persistent decline'}
          meta={land.data?.[0] && `${fmt(land.data[0].area_km2.greening, 1)} km² ${fr ? 'en verdissement' : 'greening'}`} origin="derived" />
      </aside>

      <aside className="cc-side glass" aria-label={t.rank}>
        {selected ? <Dossier id={selected} onClose={() => setSelected(null)} lang={lang} /> : (
          <>
            <header className="cc-side-head">
              <div><div className="eyebrow">{t.rank}</div><h3>{t[lens]}</h3><p>{t.rankSub[lens]}</p></div>
            </header>
            {lens === 'flood' || lens === 'land' ? (
              <div className="cc-case">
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
              <ol className="cc-rank">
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
      </aside>

      <div className="cc-strip glass">
        {lens === 'drought' && (
          <>
            <div className="row between" style={{ marginBottom: 8 }}>
              <div className="row">
                <div className="seg" role="group" aria-label="Indicator">
                  {(['spi3', 'spi12', 't_anom'] as Indicator[]).map((k) => <button key={k} aria-pressed={indicator === k} onClick={() => setIndicator(k)}>{k === 't_anom' ? (fr ? 'Anomalie T°' : 'T anomaly') : k.toUpperCase()}</button>)}
                </div>
                <OriginBadge origin="derived" />
                <span className="faint" style={{ fontSize: 11.5 }}>NASA POWER · {fr ? 'moyennes régionales' : 'regional means'}</span>
              </div>
              <span className="cc-month mono">{indMap.data?.month ?? '—'}</span>
            </div>
            <input className="cc-scrub" type="range" min={0} max={Math.max(0, months.length - 1)} value={mIdx < 0 ? Math.max(0, months.length - 1) : mIdx} aria-label={t.month}
              onChange={(e) => setMonth(months[+e.target.value])} />
            <div className="row between" style={{ marginTop: 6, alignItems: 'flex-start' }}>
              <span className="legend-scale" style={{ margin: 0 }}>{months[0]}</span>
              <Legend ramp={DIVERGING_RAMP} lo={indicator === 't_anom' ? '−2 °C' : (fr ? '−2 sec' : '−2 dry')} mid="0" hi={indicator === 't_anom' ? '+2 °C' : (fr ? '+2 humide' : '+2 wet')} />
              <span className="legend-scale" style={{ margin: 0 }}>{months.at(-1)}</span>
            </div>
          </>
        )}
        {lens === 'fire' && fire.data && (
          <div className="cc-firestrip">
            <div>
              <div className="eyebrow">{fr ? 'Détections FIRMS par jour (UTC)' : 'FIRMS detections per day (UTC)'}</div>
              <div className="cc-days">
                {Object.entries(fire.data.firms.by_day).map(([d, n]) => (
                  <div key={d} className="cc-day" title={`${d}: ${n}`}><b className="mono">{n}</b><span className="cc-track"><i style={{ height: `${(n / dayMax) * 100}%` }} /></span><span className="mono">{d.slice(5)}</span></div>
                ))}
              </div>
            </div>
            <div className="stack" style={{ gap: 8, minWidth: 230 }}>
              <Legend ramp={HEAT_RAMP} lo="p0" hi="p100" label={fr ? 'Percentile Hot-Dry-Windy dans l’historique' : 'Hot-Dry-Windy percentile in record'} />
              <span className="row" style={{ gap: 6, fontSize: 11.5, color: 'var(--text-2)' }}><i className="swatch" style={{ background: '#f5b942', borderRadius: 99 }} />{fr ? 'détection FIRMS (taille ∝ puissance radiative)' : 'FIRMS detection (size ∝ radiative power)'}</span>
              <span className="row" style={{ gap: 6 }}><OriginBadge origin="observed" /><span className="faint mono" style={{ fontSize: 10.5 }}>{fire.data.firms.acquired_at?.slice(0, 16).replace('T', ' ')} UTC</span></span>
            </div>
          </div>
        )}
        {lens === 'flood' && (
          <div className="cc-firestrip">
            <div className="stack" style={{ gap: 6 }}>
              <div className="eyebrow">{fr ? 'Couches affichées' : 'Layers shown'}</div>
              <span className="row" style={{ gap: 8, fontSize: 12 }}><Layers style={{ width: 14 }} />{fr ? 'Susceptibilité inondation (XGBoost, hors-pli)' : 'Flood susceptibility (XGBoost, out-of-fold)'} <OriginBadge origin="model" /></span>
              <span className="row" style={{ gap: 8, fontSize: 12 }}><Layers style={{ width: 14 }} />{fr ? 'Inondation observée (changement MNDWI Sentinel-2)' : 'Observed flooding (Sentinel-2 MNDWI change)'} <OriginBadge origin="derived" /></span>
            </div>
            <Link className="btn sm primary" to="/flood">{t.open} <ArrowUpRight /></Link>
          </div>
        )}
        {lens === 'land' && (
          <div className="cc-firestrip">
            <div className="stack" style={{ gap: 6 }}>
              <div className="eyebrow">{fr ? 'Tendance NDVI 2017–2025' : 'NDVI trend 2017–2025'}</div>
              <Legend ramp={[[0, '#c8743a'], [0.5, '#3b4757'], [1, '#00a888']]} lo={fr ? 'déclin' : 'decline'} hi={fr ? 'verdissement' : 'greening'} />
              <span className="faint" style={{ fontSize: 11.5 }}><Info style={{ width: 12, verticalAlign: -2 }} /> {fr ? 'Mann-Kendall p < 0,05, pixels végétalisés uniquement.' : 'Mann-Kendall p < 0.05, vegetated pixels only.'}</span>
            </div>
            <Link className="btn sm primary" to="/land">{t.open} <ArrowUpRight /></Link>
          </div>
        )}
      </div>
    </div>
  )
}

function bestFusion(f: Record<string, { pooled_oof: { pr_auc: number | null } }>) {
  const e = Object.entries(f ?? {}).sort((a, b) => (b[1].pooled_oof.pr_auc ?? 0) - (a[1].pooled_oof.pr_auc ?? 0))[0]
  return e ? `${e[0]} · ${fmt(e[1].pooled_oof.pr_auc, 3)}` : '—'
}

function Legend({ ramp, lo, mid, hi, label }: { ramp: [number, string][]; lo: string; mid?: string; hi: string; label?: string }) {
  return (
    <div className="cc-legend">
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

function PulseCard({ lens, active, onClick, title, headline, unit, meta, spark, sparkLabel, origin }: {
  lens: Lens; active: boolean; onClick: () => void; title: string; headline: string; unit: string; meta?: ReactNode; spark?: (number | null)[]; sparkLabel?: string; origin: string
}) {
  return (
    <button className={clsx('pulse-card glass', `dom-${lens}`)} aria-pressed={active} onClick={onClick}>
      <div className="pc-head"><span className="pc-icon">{LENS_ICON[lens]}</span><span className="pc-title">{title}</span><OriginBadge origin={origin} /></div>
      <div className="pc-value">{headline}</div>
      <div className="pc-unit">{unit}</div>
      {spark && spark.length > 1 && <div className="pc-spark" title={sparkLabel}><Sparkline values={spark} color="var(--dom)" w={252} h={26} /></div>}
      {meta && <div className="pc-meta">{meta}</div>}
    </button>
  )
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
      <header className="cc-side-head">
        <div><div className="eyebrow">{fr ? 'Fiche région · multi-aléas' : 'Region dossier · multi-hazard'}</div><h3>{p?.name ?? prettyRegion(id)}</h3><p>{p?.shapeISO} · geoBoundaries ADM1</p></div>
        <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={onClose} aria-label="Close dossier"><X style={{ width: 14 }} /></button>
      </header>
      <div className="dossier">
        <section className="dom-drought">
          <h4><CloudRain />{fr ? 'Sécheresse météorologique' : 'Meteorological drought'}<OriginBadge origin="derived" /></h4>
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
          <h4><Flame />{fr ? 'Météo du feu' : 'Fire weather'}<OriginBadge origin="derived" /></h4>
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
