// Layer map — the instrument. A full-height map between two sheets: the layer register on the left (every layer
// backed by ingested data, grouped by hazard, with opacity and an A/B comparison), the reading on the right (legend
// of what is drawn and the values under the last click). On phones the sheets become drawers over the map.
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Crosshair, Flame, Layers, MapPin, Radio, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DIVERGING_RAMP } from '../../charts/scales'
import { ProvenanceTag, Seg } from '../../components/kit'
import { fmt, prettyRegion } from '../../components/ui'
import { useFirms, useLayers, useRegionsGeo } from '../../hooks/useApi'
import { useUrlChoice, useUrlQuery, type UrlPatch } from '../../hooks/useUrlState'
import { GeoMap, LegendScale, MOROCCO_BOUNDS, type Basemap, type GeoOverlay, type RasterOverlay } from '../../maps/GeoMap'
import { BASEMAP_LABEL } from '../../maps/basemaps'
import { withValues } from '../../maps/regions'
import { api } from '../../services/api'
import type { MapLayer } from '../../types/api'
import { useI18n } from '../../app/i18n'

const DOMAIN_LABEL: Record<string, { en: string; fr: string; hz?: string }> = {
  shared: { en: 'Reference', fr: 'Référence' }, flood: { en: 'Flood', fr: 'Inondation', hz: 'hz-flood' }, drought: { en: 'Drought', fr: 'Sécheresse', hz: 'hz-drought' },
  fire: { en: 'Fire', fr: 'Feu', hz: 'hz-fire' }, land_degradation: { en: 'Land degradation', fr: 'Dégradation des terres', hz: 'hz-land' },
}
type Ind = 'spi3' | 'spi12' | 't_anom'
interface Inspection { lon: number; lat: number; region: { id: string; name: string } | null; values: { layer: MapLayer; value: number | null }[] }

const useNarrow = () => {
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.innerWidth < 900)
  useEffect(() => { const on = () => setN(window.innerWidth < 900); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  return n
}

const DEFAULT_LAYERS = ['shared.regions', 'fire.firms']

export default function RiskMap() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const layers = useLayers()
  const regionsGeo = useRegionsGeo()
  const firms = useFirms()
  const narrow = useNarrow()
  // what is on the map lives in the address (?layers=a,b&compare=a,b…); ?layer=x is the short form used by search
  const [query, setQuery] = useUrlQuery()
  const single = query.get('layer'), several = query.get('layers')
  const active = useMemo<Record<string, boolean>>(() => {
    const known = new Set(layers.data?.map((l) => l.id))
    const asked = (single !== null ? [single] : several !== null ? several.split(',') : DEFAULT_LAYERS).filter((id) => known.has(id))
    // a link whose layers no longer exist opens the default map; an empty list is a choice (everything off)
    const on = asked.length || several === '' ? asked : DEFAULT_LAYERS
    return layers.data ? Object.fromEntries(on.map((id) => [id, true])) : {}
  }, [layers.data, single, several])
  const setLayers = (next: Record<string, boolean>, more: UrlPatch = {}) => {
    const on = Object.keys(next).filter((id) => next[id])
    const isDefault = on.length === DEFAULT_LAYERS.length && DEFAULT_LAYERS.every((id) => next[id])
    setQuery({ layer: null, layers: isDefault ? null : on.join(','), ...more })
  }
  const [opacity, setOpacity] = useState<Record<string, number>>({})
  const [basemap, setBasemap] = useUrlChoice<Basemap>('basemap', ['night', 'relief', 'satellite'])
  const [indicator, setIndicator] = useUrlChoice<Ind>('indicator', ['spi3', 'spi12', 't_anom'])
  const urlMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.get('month') ?? '') ? query.get('month') : null
  const [month, setMonth] = useState<string | null>(urlMonth)
  const [seenMonth, setSeenMonth] = useState(urlMonth)
  if (urlMonth !== seenMonth) { setSeenMonth(urlMonth); setMonth(urlMonth) } // link or Back/Forward
  const [selected, setSelected] = useState<string | null>(null)
  const [inspect, setInspect] = useState<Inspection | null>(null)
  const [reading, setReading] = useState(false)
  const [mix, setMix] = useState(0.5)
  const pair = query.get('compare')
  const compare = useMemo(() => {
    const [a, b] = (pair ?? '').split(',')
    const ok = (id?: string) => !!layers.data?.some((l) => l.id === id && l.kind === 'raster')
    return ok(a) && ok(b) ? { a, b, mix } : null
  }, [pair, mix, layers.data])
  const setCompare = (c: { a: string; b: string } | null) => setQuery({ compare: c && `${c.a},${c.b}` })
  const [focus, setFocus] = useState<number[] | null>(null)
  const [drawer, setDrawer] = useState<'layers' | 'read' | null>(null)

  // a link to a study-area layer opens on that area, until the reader goes elsewhere
  const [opened] = useState(() => ({ layers: single ?? several, compare: pair }))
  const linked = (single ?? opened.compare ?? opened.layers ?? '').split(',').map((id) => layers.data?.find((l) => l.id === id)?.bounds).find(Boolean)
  const view = single !== null ? linked ?? focus : focus ?? linked

  const indMap = useQuery({
    queryKey: ['ind-map', indicator, month],
    queryFn: () => api<{ month: string; values: Record<string, number>; available_months: string[] }>(`/drought/indicator-map?indicator=${indicator}${month ? `&month=${month}` : ''}`),
    enabled: !!active['drought.spi3'],
    placeholderData: (p) => p,
  })

  const byDomain = useMemo(() => {
    const g: Record<string, MapLayer[]> = {}
    layers.data?.forEach((l) => (g[l.domain] ??= []).push(l))
    return g
  }, [layers.data])
  const L = (id: string) => layers.data?.find((l) => l.id === id)

  const rasters: RasterOverlay[] = useMemo(() => {
    if (compare) {
      const a = layers.data?.find((l) => l.id === compare.a), b = layers.data?.find((l) => l.id === compare.b)
      return [a && { id: a.id, url: a.image_url!, bounds: a.bounds!, opacity: 1 - compare.mix }, b && { id: b.id, url: b.image_url!, bounds: b.bounds!, opacity: compare.mix }].filter(Boolean) as RasterOverlay[]
    }
    return (layers.data ?? []).filter((l) => l.kind === 'raster' && active[l.id] && l.bounds).map((l) => ({ id: l.id, url: l.image_url!, bounds: l.bounds!, opacity: opacity[l.id] ?? 0.85 }))
  }, [layers.data, active, opacity, compare])

  const overlays: GeoOverlay[] = useMemo(() => {
    const o: GeoOverlay[] = []
    if (regionsGeo.data && (active['shared.regions'] || active['drought.spi3'])) {
      const choro = !!active['drought.spi3'] && !!indMap.data
      o.push({ id: 'regions', data: choro ? withValues(regionsGeo.data, 'value', indMap.data!.values) : regionsGeo.data, kind: choro ? 'choropleth' : 'outline', property: 'value', ramp: indicator === 't_anom' ? 'tanom' : 'diverging', origin: 'derived', opacity: opacity['drought.spi3'] ?? 0.7, selectedId: selected })
    }
    if (firms.data && active['fire.firms']) o.push({ id: 'firms', data: firms.data, kind: 'points', opacity: opacity['fire.firms'] ?? 0.95 })
    return o
  }, [regionsGeo.data, firms.data, active, indMap.data, opacity, selected, indicator])

  const onMapClick = async (lon: number, lat: number) => {
    setReading(true)
    const rasterLayers = (layers.data ?? []).filter((l) => l.kind === 'raster' && (active[l.id] || compare?.a === l.id || compare?.b === l.id))
    const [region, ...vals] = await Promise.all([
      api<{ region: { id: string; name: string } | null }>(`/regions/at?lon=${lon}&lat=${lat}`).then((r) => r.region).catch(() => null),
      ...rasterLayers.map((l) => api<{ value: number | null }>(`/maps/layers/${encodeURIComponent(l.id)}/value?lon=${lon}&lat=${lat}`).then((r) => ({ layer: l, value: r.value })).catch(() => ({ layer: l, value: null }))),
    ])
    setReading(false)
    setInspect({ lon, lat, region: region as any, values: vals as any })
    if (region) setSelected((region as any).id)
    if (narrow) setDrawer('read')
  }

  const activeLegend = (layers.data ?? []).filter((l) => active[l.id] && (l.kind === 'raster' || l.id === 'drought.spi3'))
  const months = indMap.data?.available_months ?? []
  if (month && months.length && !months.includes(month)) setMonth(null) // outside the record: latest month, not an empty map
  const mIdx = months.indexOf(indMap.data?.month ?? '')
  // the slider moves freely; the address is written once, when it is released
  const keepMonth = () => setQuery({ month: month === months[months.length - 1] ? null : month })
  const rasterIds = (layers.data ?? []).filter((l) => l.kind === 'raster').map((l) => l.id)
  // satellite feed: the latest FIRMS detections, newest first (a snapshot at acquisition time, not a live stream)
  const feed = useMemo(() => {
    const fs = (firms.data?.features ?? []) as GeoJSON.Feature<GeoJSON.Point, any>[]
    return [...fs].filter((f) => f.properties?.acq_datetime).sort((a, b) => String(b.properties.acq_datetime).localeCompare(String(a.properties.acq_datetime))).slice(0, 14)
  }, [firms.data])
  const acquired = (firms.data as any)?.acquired_at as string | undefined
  const nFires = firms.data?.features.length
  const stamp = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`
  const toggle = (l: MapLayer) => { setLayers({ ...active, [l.id]: !active[l.id] }, { compare: null }); if (!active[l.id] && l.bounds) setFocus(l.bounds) }

  return (
    <div className="lm cmd">
      <aside className={clsx('lm-sheet lm-left', drawer === 'layers' && 'open')} aria-label={fr ? 'Couches' : 'Layers'}>
        <header className="lm-h"><div><p className="cmd-kicker"><Radio aria-hidden />{fr ? 'Poste de commandement' : 'Command post'}</p><h1>{fr ? 'Tout le Maroc, couche par couche' : 'All of Morocco, layer by layer'}</h1><p>{fr ? 'Allumez les couches, cliquez la carte, lisez les valeurs. Seules les couches adossées à des données réelles sont listées.' : 'Switch layers on, click the map, read the values. Only layers backed by real data are listed.'}</p></div>
          {narrow && <button className="icon-btn" onClick={() => setDrawer(null)} aria-label={fr ? 'Fermer' : 'Close'}><X /></button>}</header>
        <div className="lm-sec">
          <Seg size="sm" label={fr ? 'Fond de carte' : 'Basemap'} value={basemap} onChange={setBasemap} options={(['night', 'relief', 'satellite'] as Basemap[]).map((b) => [b, BASEMAP_LABEL[b]] as const)} />
        </div>
        {layers.isLoading && <div className="lm-sec"><div className="skeleton" style={{ height: 200 }} /></div>}
        {layers.error ? <div className="lm-sec faint">{fr ? 'Registre des couches indisponible.' : 'Layer registry unavailable.'}</div> : null}
        {Object.entries(byDomain).map(([dom, ls]) => (
          <div key={dom} className={clsx('lm-group', DOMAIN_LABEL[dom]?.hz)}>
            <h2><i aria-hidden />{(DOMAIN_LABEL[dom] ?? { en: dom, fr: dom })[lang]}</h2>
            {ls.map((l) => (
              <div key={l.id} className={clsx('lm-layer', active[l.id] && 'on')}>
                <label className="lm-toggle">
                  <input type="checkbox" checked={!!active[l.id]} onChange={() => toggle(l)} />
                  <b>{l.title}</b>
                  <span className="lm-meta"><ProvenanceTag type={l.origin} compact />{l.period && <span className="mono faint">{l.period}</span>}</span>
                </label>
                {active[l.id] && (
                  <div className="lm-more">
                    <input type="range" min={0} max={1} step={0.05} value={opacity[l.id] ?? (l.kind === 'raster' ? 0.85 : 0.6)} aria-label={`${fr ? 'Opacité de' : 'Opacity of'} ${l.title}`}
                      onChange={(e) => setOpacity((o) => ({ ...o, [l.id]: +e.target.value }))} />
                    {l.caveat && <p className="faint">{l.caveat}</p>}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
        <div className="lm-group">
          <h2>{fr ? 'Comparer deux rasters' : 'Compare two rasters'}</h2>
          {compare ? (
            <div className="stack" style={{ gap: 8 }}>
              <select value={compare.a} onChange={(e) => setCompare({ ...compare, a: e.target.value })} aria-label="A">{rasterIds.map((i) => <option key={i} value={i}>A · {L(i)?.title}</option>)}</select>
              <input type="range" min={0} max={1} step={0.02} value={compare.mix} onChange={(e) => setMix(+e.target.value)} aria-label={fr ? 'Fondu A/B' : 'Cross-fade A/B'} />
              <select value={compare.b} onChange={(e) => setCompare({ ...compare, b: e.target.value })} aria-label="B">{rasterIds.map((i) => <option key={i} value={i}>B · {L(i)?.title}</option>)}</select>
              <button className="btn sm ghost" onClick={() => setCompare(null)}>{fr ? 'Quitter la comparaison' : 'Exit comparison'}</button>
            </div>
          ) : (
            <button className="btn sm ghost" disabled={rasterIds.length < 2} onClick={() => { const a = rasterIds[0], b = rasterIds[1]; setMix(0.5); setCompare({ a, b }); const lb = L(a)?.bounds; if (lb) setFocus(lb) }}>{fr ? 'Comparer A / B' : 'Compare A / B'}</button>
          )}
        </div>
      </aside>

      <div className="lm-map">
        <GeoMap ticks="both" pulse basemap={basemap} rasters={rasters} overlays={overlays} onClick={onMapClick} padding={narrow ? { top: 60, bottom: 40, left: 16, right: 16 } : 40}
          bounds={view ? [[view[0], view[1]], [view[2], view[3]]] : MOROCCO_BOUNDS} />
        {narrow && (
          <div className="lm-drawers" role="group" aria-label={fr ? 'Panneaux' : 'Panels'}>
            <button className="btn sm" aria-pressed={drawer === 'layers'} onClick={() => setDrawer(drawer === 'layers' ? null : 'layers')}><Layers />{fr ? 'Couches' : 'Layers'}</button>
            <button className="btn sm ghost" aria-pressed={drawer === 'read'} onClick={() => setDrawer(drawer === 'read' ? null : 'read')}><Crosshair />{fr ? 'Lecture' : 'Reading'}</button>
          </div>
        )}
        {active['drought.spi3'] && (
          <div className="map-float lm-time">
            <div className="row between wrap" style={{ marginBottom: 6 }}>
              <Seg size="sm" label={fr ? 'Indicateur' : 'Indicator'} value={indicator} onChange={setIndicator} options={[['spi3', 'SPI-3'], ['spi12', 'SPI-12'], ['t_anom', fr ? 'Anom. T' : 'T anom.']]} />
              <span className="mono" style={{ fontSize: 13 }}>{indMap.data?.month ?? '—'}</span>
            </div>
            <input type="range" min={0} max={Math.max(0, months.length - 1)} value={mIdx < 0 ? months.length - 1 : mIdx} aria-label={fr ? 'Mois' : 'Month'} onChange={(e) => setMonth(months[+e.target.value])}
              onPointerUp={keepMonth} onKeyUp={keepMonth} onBlur={keepMonth} />
            <div className="legend-scale"><span>{months[0]}</span><span><ProvenanceTag type="derived" source="NASA POWER" compact /></span><span>{months[months.length - 1]}</span></div>
          </div>
        )}
      </div>

      <aside className={clsx('lm-sheet lm-right', drawer === 'read' && 'open')} aria-label={fr ? 'Lecture' : 'Reading'}>
        {narrow && <header className="lm-h"><div><h1>{fr ? 'Lecture' : 'Reading'}</h1></div><button className="icon-btn" onClick={() => setDrawer(null)} aria-label={fr ? 'Fermer' : 'Close'}><X /></button></header>}
        <div className="lm-group cmd-feed">
          <h2><Flame aria-hidden />{fr ? 'Fil satellite' : 'Satellite feed'}{nFires !== undefined && <span className="cmd-count mono">{nFires}</span>}</h2>
          <p className="faint">{acquired ? (fr ? `Points chauds NASA FIRMS, 7 jours · instantané téléchargé le ${stamp(acquired)} UTC — pas un flux en direct.` : `NASA FIRMS hotspots, 7 days · snapshot downloaded ${stamp(acquired)} UTC — not a live stream.`) : (fr ? 'Points chauds NASA FIRMS, 7 jours.' : 'NASA FIRMS hotspots, 7 days.')}</p>
          {firms.isLoading && <div className="skeleton" style={{ height: 120, marginTop: 10 }} />}
          {firms.error ? <p className="faint">{fr ? 'Détections indisponibles.' : 'Detections unavailable.'}</p> : null}
          <ol className="feed">
            {feed.map((f, i) => {
              const [lon, lat] = f.geometry.coordinates
              return (
                <li key={i}><button onClick={() => { setLayers({ ...active, 'fire.firms': true }); setFocus([lon - 0.35, lat - 0.25, lon + 0.35, lat + 0.25]); if (narrow) setDrawer(null) }}>
                  <span className="feed-t mono">{stamp(f.properties.acq_datetime)}</span>
                  <span className="feed-r">{f.properties.region_id ? prettyRegion(f.properties.region_id) : `${lat.toFixed(2)}, ${lon.toFixed(2)}`}</span>
                  <span className="feed-m mono">{f.properties.frp != null ? `${fmt(f.properties.frp, 1)} MW` : ''} · {f.properties.daynight === 'N' ? (fr ? 'nuit' : 'night') : (fr ? 'jour' : 'day')}</span>
                </button></li>
              )
            })}
          </ol>
        </div>
        <div className="lm-group">
          <h2>{fr ? 'Légende' : 'Legend'}</h2>
          {activeLegend.length === 0 && <p className="faint">{fr ? 'Aucun raster ni indicateur actif.' : 'No raster or indicator layer active.'}</p>}
          {activeLegend.map((l) => (
            <div key={l.id} style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12.5, marginBottom: 6 }}>{l.id === 'drought.spi3' ? (indicator === 't_anom' ? (fr ? 'Anomalie de température (°C)' : 'Temperature anomaly (°C)') : indicator.toUpperCase().replace('SPI', 'SPI-')) : l.title}</div>
              <LegendScale palette={l.id === 'drought.spi3' ? DIVERGING_RAMP : l.legend.palette} vmin={l.id === 'drought.spi3' ? -2 : l.legend.vmin} vmax={l.id === 'drought.spi3' ? 2 : l.legend.vmax} units={l.units} discrete={l.legend.discrete} />
            </div>
          ))}
        </div>
        <div className="lm-group">
          <h2>{fr ? 'Au point cliqué' : 'At the clicked point'}{inspect && <button className="icon-btn" style={{ width: 26, height: 26, marginLeft: 'auto' }} aria-label={fr ? 'Effacer' : 'Clear'} onClick={() => setInspect(null)}><X /></button>}</h2>
          {reading && <p className="faint" role="status">{fr ? 'Lecture…' : 'Reading…'}</p>}
          {!inspect && !reading ? <p className="faint">{fr ? 'Cliquez la carte pour lire les valeurs des couches actives et la région en ce point.' : 'Click the map to read the active layers’ values and the region at that point.'}</p> : inspect && (
            <>
              <div className="row" style={{ gap: 6, fontSize: 12.5 }}><MapPin style={{ width: 14 }} /><span className="mono">{inspect.lat.toFixed(4)}, {inspect.lon.toFixed(4)}</span></div>
              <dl className="kv" style={{ marginTop: 8 }}>
                <dt>{fr ? 'Région' : 'Region'}</dt><dd>{inspect.region?.name ?? (fr ? 'hors régions' : 'outside regions')}</dd>
                {active['drought.spi3'] && selected && <><dt>{indicator} ({indMap.data?.month})</dt><dd>{fmt(indMap.data?.values[selected] ?? null, 2)}</dd></>}
                {inspect.values.map((v) => (
                  <Fragment key={v.layer.id}><dt title={v.layer.title}>{v.layer.title}</dt><dd>{v.value === null ? (fr ? 'pas de donnée' : 'no data') : `${fmt(v.value, 3)} ${v.layer.units}`}</dd></Fragment>
                ))}
              </dl>
              {selected && <p className="faint" style={{ fontSize: 12.5 }}>{prettyRegion(selected)} — <Link to={`/region/${selected}`}>{fr ? 'fiche région' : 'region page'} →</Link> · <Link to={`/temporal?region=${selected}`}>{fr ? 'analyse temporelle' : 'temporal analysis'} →</Link></p>}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
