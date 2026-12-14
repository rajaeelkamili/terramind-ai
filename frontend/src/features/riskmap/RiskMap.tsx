import { useQuery } from '@tanstack/react-query'
import { Crosshair, Eye, EyeOff, Layers, MapPin, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { OriginBadge, fmt, prettyRegion } from '../../components/ui'
import { useFirms, useLayers, useRegionsGeo } from '../../hooks/useApi'
import { GeoMap, LegendScale, MOROCCO_BOUNDS, type Basemap, type GeoOverlay, type RasterOverlay } from '../../maps/GeoMap'
import { BASEMAP_LABEL } from '../../maps/basemaps'
import { api } from '../../services/api'
import { DIVERGING_RAMP } from '../../charts/scales'
import type { MapLayer } from '../../types/api'

const DOMAIN_LABEL: Record<string, string> = { shared: 'Reference', flood: 'Flood', drought: 'Drought', fire: 'Fire', land_degradation: 'Land degradation' }

interface Inspection { lon: number; lat: number; region: { id: string; name: string } | null; values: { layer: MapLayer; value: number | null }[] }

export default function RiskMap() {
  const layers = useLayers()
  const regionsGeo = useRegionsGeo()
  const firms = useFirms()
  const [params] = useSearchParams()
  const [active, setActive] = useState<Record<string, boolean>>({})
  const [opacity, setOpacity] = useState<Record<string, number>>({})
  const [basemap, setBasemap] = useState<Basemap>('dark')
  const [indicator, setIndicator] = useState<'spi3' | 'spi12' | 't_anom'>('spi3')
  const [month, setMonth] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [inspect, setInspect] = useState<Inspection | null>(null)
  const [compare, setCompare] = useState<{ a: string; b: string; mix: number } | null>(null)
  const [focus, setFocus] = useState<number[] | null>(null)

  // default active layers / deep link
  useEffect(() => {
    if (!layers.data || Object.keys(active).length) return
    const deep = params.get('layer')
    const init: Record<string, boolean> = { 'shared.regions': !deep, 'fire.firms': !deep }
    if (deep) init[deep] = true
    setActive(init)
    const l = layers.data.find((x) => x.id === deep)
    if (l?.bounds) setFocus(l.bounds)
  }, [layers.data, params, active])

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
      const a = L(compare.a), b = L(compare.b)
      return [a && { id: a.id, url: a.image_url!, bounds: a.bounds!, opacity: 1 - compare.mix }, b && { id: b.id, url: b.image_url!, bounds: b.bounds!, opacity: compare.mix }].filter(Boolean) as RasterOverlay[]
    }
    return (layers.data ?? []).filter((l) => l.kind === 'raster' && active[l.id] && l.bounds).map((l) => ({ id: l.id, url: l.image_url!, bounds: l.bounds!, opacity: opacity[l.id] ?? 0.85 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.data, active, opacity, compare])

  const overlays: GeoOverlay[] = useMemo(() => {
    const o: GeoOverlay[] = []
    if (regionsGeo.data && (active['shared.regions'] || active['drought.spi3'])) {
      let data = regionsGeo.data
      if (active['drought.spi3'] && indMap.data) {
        data = { ...data, features: data.features.map((f) => ({ ...f, properties: { ...f.properties, value: indMap.data!.values[f.properties!.region_id] ?? null } })) }
      }
      o.push({ id: 'regions', data, kind: active['drought.spi3'] ? 'choropleth' : 'outline', property: 'value', opacity: (opacity['drought.spi3'] ?? 0.6), selectedId: selected })
    }
    if (firms.data && active['fire.firms']) o.push({ id: 'firms', data: firms.data, kind: 'points', opacity: opacity['fire.firms'] ?? 0.95 })
    return o
  }, [regionsGeo.data, firms.data, active, indMap.data, opacity, selected])

  const onMapClick = async (lon: number, lat: number) => {
    const rasterLayers = (layers.data ?? []).filter((l) => l.kind === 'raster' && (active[l.id] || compare?.a === l.id || compare?.b === l.id))
    const [region, ...vals] = await Promise.all([
      api<{ region: { id: string; name: string } | null }>(`/regions/at?lon=${lon}&lat=${lat}`).then((r) => r.region).catch(() => null),
      ...rasterLayers.map((l) => api<{ value: number | null }>(`/maps/layers/${encodeURIComponent(l.id)}/value?lon=${lon}&lat=${lat}`).then((r) => ({ layer: l, value: r.value })).catch(() => ({ layer: l, value: null }))),
    ])
    setInspect({ lon, lat, region: region as any, values: vals as any })
    if (region) setSelected((region as any).id)
  }

  const activeLegend = (layers.data ?? []).filter((l) => active[l.id] && (l.kind === 'raster' || l.id === 'drought.spi3'))
  const months = indMap.data?.available_months ?? []
  const mIdx = months.indexOf(indMap.data?.month ?? '')
  const rasterIds = (layers.data ?? []).filter((l) => l.kind === 'raster').map((l) => l.id)

  return (
    <div className="page full" style={{ position: 'relative', height: '100%' }}>
      <GeoMap ticks="top" basemap={basemap} rasters={rasters} overlays={overlays} onClick={onMapClick} padding={{ top: 40, bottom: 40, left: 380, right: 70 }} bounds={focus ? [[focus[0], focus[1]], [focus[2], focus[3]]] : MOROCCO_BOUNDS} />

      {/* Layer control */}
      <div className="map-overlay rm-layers" style={{ left: 14, top: 14, width: 330, maxHeight: 'calc(100% - 28px)', overflow: 'auto' }}>
        <div className="panel-head" style={{ paddingBottom: 6 }}>
          <Layers style={{ width: 16, color: 'var(--accent)' }} />
          <div><h3>Layers</h3><p>Only layers backed by ingested data are listed.</p></div>
        </div>
        <div style={{ padding: '0 14px 10px' }}>
          <div className="seg" role="group" aria-label="Basemap" style={{ marginBottom: 10 }}>
            {(['dark', 'satellite', 'none'] as Basemap[]).map((b) => <button key={b} aria-pressed={basemap === b} onClick={() => setBasemap(b)}>{BASEMAP_LABEL[b]}</button>)}
          </div>
          {layers.isLoading && <div className="faint">Loading layers…</div>}
          {layers.error && <div className="faint">Layer registry unavailable.</div>}
          {Object.entries(byDomain).map(([dom, ls]) => (
            <div key={dom} style={{ marginBottom: 8 }}>
              <div className="nav-group" style={{ padding: '8px 0 6px' }}>{DOMAIN_LABEL[dom] ?? dom}</div>
              {ls.map((l) => (
                <div key={l.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--line-1)' }}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <button className="icon-btn" style={{ width: 26, height: 26, flex: 'none' }} aria-pressed={!!active[l.id]} aria-label={`Toggle ${l.title}`}
                      onClick={() => { setCompare(null); setActive((a) => ({ ...a, [l.id]: !a[l.id] })); if (!active[l.id] && l.bounds) setFocus(l.bounds) }}>
                      {active[l.id] ? <Eye style={{ width: 14, color: 'var(--accent)' }} /> : <EyeOff style={{ width: 14 }} />}
                    </button>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 500, color: active[l.id] ? 'var(--text-1)' : 'var(--text-2)' }}>{l.title}</div>
                      <div className="row" style={{ gap: 6, marginTop: 4 }}><OriginBadge origin={l.origin} />{l.period && <span className="faint mono" style={{ fontSize: 10.5 }}>{l.period}</span>}</div>
                    </div>
                  </div>
                  {active[l.id] && (
                    <div style={{ paddingLeft: 34, marginTop: 6 }}>
                      <input type="range" min={0} max={1} step={0.05} value={opacity[l.id] ?? (l.kind === 'raster' ? 0.85 : 0.6)} aria-label={`Opacity of ${l.title}`}
                        onChange={(e) => setOpacity((o) => ({ ...o, [l.id]: +e.target.value }))} style={{ width: '100%' }} />
                      {l.caveat && <div className="faint" style={{ fontSize: 11 }}>{l.caveat}</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
          <div className="nav-group" style={{ padding: '10px 0 6px' }}>Layer comparison</div>
          {compare ? (
            <div className="stack" style={{ gap: 6 }}>
              <select value={compare.a} onChange={(e) => setCompare({ ...compare, a: e.target.value })} aria-label="Layer A">{rasterIds.map((i) => <option key={i} value={i}>{L(i)?.title}</option>)}</select>
              <input type="range" min={0} max={1} step={0.02} value={compare.mix} onChange={(e) => setCompare({ ...compare, mix: +e.target.value })} aria-label="Crossfade A/B" />
              <select value={compare.b} onChange={(e) => setCompare({ ...compare, b: e.target.value })} aria-label="Layer B">{rasterIds.map((i) => <option key={i} value={i}>{L(i)?.title}</option>)}</select>
              <button className="btn sm ghost" onClick={() => setCompare(null)}>Exit comparison</button>
            </div>
          ) : (
            <button className="btn sm" disabled={rasterIds.length < 2} onClick={() => { const a = rasterIds[0], b = rasterIds[1]; setCompare({ a, b, mix: 0.5 }); const lb = L(a)?.bounds; if (lb) setFocus(lb) }}>
              Compare two raster layers
            </button>
          )}
        </div>
      </div>

      {/* Time selector for regional indicators */}
      {active['drought.spi3'] && (
        <div className="map-overlay rm-time" style={{ left: 360, right: 380, bottom: 16, padding: '10px 14px' }}>
          <div className="row between" style={{ marginBottom: 6 }}>
            <div className="row">
              <div className="seg">{(['spi3', 'spi12', 't_anom'] as const).map((k) => <button key={k} aria-pressed={indicator === k} onClick={() => setIndicator(k)}>{k === 't_anom' ? 'Temp. anomaly' : k.toUpperCase()}</button>)}</div>
              <OriginBadge origin="derived" />
            </div>
            <span className="mono" style={{ fontSize: 13 }}>{indMap.data?.month ?? '—'}</span>
          </div>
          <input type="range" min={0} max={Math.max(0, months.length - 1)} value={mIdx < 0 ? months.length - 1 : mIdx} style={{ width: '100%' }} aria-label="Month"
            onChange={(e) => setMonth(months[+e.target.value])} />
          <div className="legend-scale"><span>{months[0]}</span><span>regional means · NASA POWER</span><span>{months[months.length - 1]}</span></div>
        </div>
      )}

      {/* Legend + inspection: nothing is drawn until there is something to read */}
      {activeLegend.length === 0 && !inspect ? (
        <div className="map-overlay rm-hint" style={{ right: 60, top: 14 }}><Crosshair />Click the map to inspect · activate a raster for its legend</div>
      ) : <div className="map-overlay rm-legend" style={{ right: 60, top: 14, width: 300, maxHeight: 'calc(100% - 28px)', overflow: 'auto' }}>
        <div className="panel-head" style={{ paddingBottom: 4 }}><h3>Legend</h3></div>
        <div style={{ padding: '0 14px 12px' }} className="stack">
          {activeLegend.length === 0 && <div className="faint" style={{ fontSize: 12 }}>No raster or indicator layer active.</div>}
          {activeLegend.map((l) => (
            <div key={l.id}>
              <div style={{ fontSize: 12, marginBottom: 5 }}>{l.id === 'drought.spi3' ? (indicator === 't_anom' ? 'Temperature anomaly (°C)' : indicator.toUpperCase()) : l.title}</div>
              <LegendScale palette={l.id === 'drought.spi3' ? DIVERGING_RAMP : l.legend.palette} vmin={l.id === 'drought.spi3' ? -2 : l.legend.vmin} vmax={l.id === 'drought.spi3' ? 2 : l.legend.vmax} units={l.units} discrete={l.legend.discrete} />
            </div>
          ))}
        </div>
        <div className="divider" style={{ margin: 0 }} />
        <div className="panel-head" style={{ paddingBottom: 4 }}><Crosshair style={{ width: 15, color: 'var(--accent)' }} /><h3>Inspection</h3>
          {inspect && <div className="tools"><button className="icon-btn" style={{ width: 26, height: 26 }} aria-label="Clear" onClick={() => setInspect(null)}><X style={{ width: 14 }} /></button></div>}
        </div>
        <div style={{ padding: '0 14px 14px', fontSize: 12.5 }}>
          {!inspect ? <div className="faint">Click anywhere on the map to read values of the active layers and the region at that point.</div> : (
            <>
              <div className="row" style={{ gap: 6 }}><MapPin style={{ width: 14 }} /><span className="mono">{inspect.lat.toFixed(4)}, {inspect.lon.toFixed(4)}</span></div>
              <dl className="kv" style={{ marginTop: 8 }}>
                <dt>Region</dt><dd style={{ fontFamily: 'var(--font-ui)' }}>{inspect.region?.name ?? 'outside regions'}</dd>
                {active['drought.spi3'] && selected && <><dt>{indicator} ({indMap.data?.month})</dt><dd>{fmt(indMap.data?.values[selected] ?? null, 2)}</dd></>}
                {inspect.values.map((v) => (
                  <Fragment key={v.layer.id}><dt title={v.layer.title}>{v.layer.title.slice(0, 30)}</dt><dd>{v.value === null ? 'no data' : `${fmt(v.value, 3)} ${v.layer.units}`}</dd></Fragment>
                ))}
              </dl>
              {selected && <div className="faint" style={{ marginTop: 8 }}>Polygon: {prettyRegion(selected)} — see <Link to={`/temporal?region=${selected}`}>temporal analysis</Link>.</div>}
            </>
          )}
        </div>
      </div>}
    </div>
  )
}
