// MapLibre GL wrapper. Basemaps are raster tiles that need no API key; data layers are declared as props
// and diffed into the map so React state (layer toggles, opacity, region selection) drives the map.
import * as maplibregl from 'maplibre-gl'
import type { LngLatBoundsLike, Map as MLMap } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DIVERGING_RAMP, HEAT_RAMP } from '../charts/scales'

export type Basemap = 'dark' | 'satellite' | 'none'

export interface RasterOverlay { id: string; url: string; bounds: number[]; opacity: number }
export interface GeoOverlay {
  id: string
  data: GeoJSON.FeatureCollection
  kind: 'choropleth' | 'outline' | 'points'
  property?: string // choropleth / points value property
  opacity?: number
  selectedId?: string | null
  idProperty?: string
  /** colour ramp for choropleths: diverging (SPI, anomalies) or single-hue sequential (percentiles) */
  ramp?: 'diverging' | 'heat'
}



/** Shrink panel padding when the map is too small to honour it (fitBounds fails if padding exceeds the canvas). */
function fitPadding(el: HTMLElement | null, p: number | { top: number; bottom: number; left: number; right: number }) {
  if (typeof p === 'number' || !el) return p
  const w = el.clientWidth, h = el.clientHeight
  const kx = Math.min(1, (w * 0.7) / (p.left + p.right || 1)), ky = Math.min(1, (h * 0.7) / (p.top + p.bottom || 1))
  return { left: p.left * kx, right: p.right * kx, top: p.top * ky, bottom: p.bottom * ky }
}

// Resolve the worker through Vite so it loads in dev and in the production bundle.
maplibregl.setWorkerUrl(workerUrl)

const BASEMAPS: Record<Exclude<Basemap, 'none'>, { tiles: string[]; attribution: string; maxzoom: number }> = {
  dark: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Basemap © <a href="https://www.esri.com">Esri</a>, HERE, Garmin, © OpenStreetMap contributors, and the GIS user community',
    maxzoom: 16,
  },
  satellite: {
    tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
    attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless 2016</a> by EOX IT Services GmbH (CC BY 4.0; contains modified Copernicus Sentinel data 2016)',
    maxzoom: 15,
  },
}

export const MOROCCO_BOUNDS: LngLatBoundsLike = [[-17.5, 20.5], [-0.8, 36.2]]

function choroplethColor(property: string, ramp: 'diverging' | 'heat' = 'diverging'): any {
  const stops = ramp === 'heat' ? HEAT_RAMP.flatMap(([t, c]) => [t * 100, c]) : DIVERGING_RAMP.flatMap(([t, c]) => [-2 + t * 4, c])
  return ['case', ['==', ['get', property], null], 'rgba(0,0,0,0)', ['interpolate', ['linear'], ['get', property], ...stops]]
}

export function GeoMap({
  basemap = 'dark', rasters = [], overlays = [], bounds = MOROCCO_BOUNDS, onClick, onFeatureClick, labels = true, interactive = true, className, tooltip, padding = 30,
}: {
  tooltip?: (overlayId: string, props: Record<string, any>) => ReactNode | null; padding?: number | { top: number; bottom: number; left: number; right: number }
  basemap?: Basemap; rasters?: RasterOverlay[]; overlays?: GeoOverlay[]; bounds?: LngLatBoundsLike; onClick?: (lon: number, lat: number) => void
  onFeatureClick?: (overlayId: string, props: Record<string, any>, lngLat: [number, number]) => void; labels?: boolean; interactive?: boolean; className?: string
}) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const [ready, setReady] = useState(false)
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const [hover, setHover] = useState<{ x: number; y: number; id: string; props: Record<string, any> } | null>(null)
  const handlers = useRef({ onClick, onFeatureClick, tooltip })
  handlers.current = { onClick, onFeatureClick, tooltip }

  // init
  useEffect(() => {
    if (!el.current) return
    const m = new maplibregl.Map({
      container: el.current,
      style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#081321' } }] },
      bounds, fitBoundsOptions: { padding: fitPadding(el.current, padding) }, attributionControl: { compact: true }, interactive,
      maxZoom: 16, minZoom: 3,
    })
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right')
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')
    m.on('load', () => setReady(true))
    m.on('mousemove', (e) => {
      setCursor([e.lngLat.lng, e.lngLat.lat])
      const f = m.queryRenderedFeatures(e.point).find((x) => x.layer.id.startsWith('ov-') && /-(fill|pts)$/.test(x.layer.id))
      m.getCanvas().style.cursor = f ? 'pointer' : ''
      const ovId = f ? f.layer.id.replace(/^ov-/, '').replace(/-(fill|pts)$/, '') : ''
      // hover outline: every polygon overlay keeps a "-hov" line layer filtered to the hovered feature
      for (const l of m.getStyle().layers) if (l.id.endsWith('-hov')) m.setFilter(l.id, ['==', ['get', (l.metadata as any)?.idp ?? 'region_id'], f && l.id === `ov-${ovId}-hov` ? (f.properties as any)[(l.metadata as any)?.idp ?? 'region_id'] ?? '' : '__none__'])
      setHover(f && handlers.current.tooltip ? { x: e.point.x, y: e.point.y, id: ovId, props: f.properties as any } : null)
    })
    m.on('mouseout', () => { setCursor(null); setHover(null) })
    m.on('click', (e) => {
      const feats = m.queryRenderedFeatures(e.point).filter((f) => f.layer.id.startsWith('ov-') && !f.layer.id.endsWith('-line'))
      if (feats.length && handlers.current.onFeatureClick) {
        const f = feats[0]
        handlers.current.onFeatureClick(f.layer.id.replace(/^ov-/, '').replace(/-(fill|pts)$/, ''), f.properties as any, [e.lngLat.lng, e.lngLat.lat])
      }
      handlers.current.onClick?.(e.lngLat.lng, e.lngLat.lat)
    })
    map.current = m
    return () => { m.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // basemap
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    for (const id of ['basemap', 'labels']) {
      if (m.getLayer(id)) m.removeLayer(id)
      if (m.getSource(id)) m.removeSource(id)
    }
    if (basemap !== 'none') {
      const b = BASEMAPS[basemap]
      m.addSource('basemap', { type: 'raster', tiles: b.tiles, tileSize: 256, attribution: b.attribution, maxzoom: b.maxzoom })
      m.addLayer({ id: 'basemap', type: 'raster', source: 'basemap', paint: { 'raster-opacity': basemap === 'satellite' ? 0.9 : 1, 'raster-saturation': basemap === 'satellite' ? -0.25 : 0 } }, m.getStyle().layers[1]?.id)
    }
    if (labels) {
      m.addSource('labels', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 })
      m.addLayer({ id: 'labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.75 } })
    }
  }, [basemap, ready, labels])

  // raster overlays
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const wanted = new Set(rasters.map((r) => `rs-${r.id}`))
    for (const l of m.getStyle().layers) {
      if (l.id.startsWith('rs-') && !wanted.has(l.id)) { m.removeLayer(l.id); m.removeSource(l.id) }
    }
    rasters.forEach((r) => {
      const id = `rs-${r.id}`
      const [w, s, e, n] = r.bounds
      const before = m.getLayer('labels') ? 'labels' : undefined
      if (!m.getSource(id)) {
        m.addSource(id, { type: 'image', url: r.url, coordinates: [[w, n], [e, n], [e, s], [w, s]] })
        m.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': r.opacity, 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } }, before)
      } else {
        m.setPaintProperty(id, 'raster-opacity', r.opacity)
        m.moveLayer(id, before)
      }
    })
  }, [rasters, ready])

  // vector overlays
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const wanted = new Set(overlays.map((o) => `ov-${o.id}`))
    for (const l of [...m.getStyle().layers]) {
      if (l.id.startsWith('ov-')) {
        const base = l.id.replace(/-(fill|line|pts|sel|hov)$/, '')
        if (!wanted.has(base)) m.removeLayer(l.id)
      }
    }
    for (const src of Object.keys(m.getStyle().sources)) if (src.startsWith('ov-') && !wanted.has(src)) m.removeSource(src)
    overlays.forEach((o) => {
      const id = `ov-${o.id}`
      const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined
      if (src) src.setData(o.data)
      else m.addSource(id, { type: 'geojson', data: o.data })
      const idp = o.idProperty ?? 'region_id'
      if (o.kind === 'choropleth' || o.kind === 'outline') {
        if (!m.getLayer(`${id}-fill`))
          m.addLayer({ id: `${id}-fill`, type: 'fill', source: id, paint: { 'fill-color': o.kind === 'choropleth' ? choroplethColor(o.property!, o.ramp) : 'rgba(24,198,176,0.02)', 'fill-opacity': o.opacity ?? 0.6 } }, m.getLayer('labels') ? 'labels' : undefined)
        else {
          m.setPaintProperty(`${id}-fill`, 'fill-color', o.kind === 'choropleth' ? choroplethColor(o.property!, o.ramp) : 'rgba(24,198,176,0.02)')
          m.setPaintProperty(`${id}-fill`, 'fill-opacity', o.opacity ?? 0.6)
        }
        if (!m.getLayer(`${id}-line`)) m.addLayer({ id: `${id}-line`, type: 'line', source: id, paint: { 'line-color': 'rgba(148,169,188,0.45)', 'line-width': 0.8 } })
        if (!m.getLayer(`${id}-hov`)) m.addLayer({ id: `${id}-hov`, type: 'line', source: id, metadata: { idp }, paint: { 'line-color': '#eaf2f8', 'line-width': 1.4, 'line-opacity': 0.8 }, filter: ['==', ['get', idp], '__none__'] })
        if (!m.getLayer(`${id}-sel`)) m.addLayer({ id: `${id}-sel`, type: 'line', source: id, paint: { 'line-color': '#18c6b0', 'line-width': 2.6, 'line-blur': 0.4 }, filter: ['==', ['get', idp], ''] })
        m.setFilter(`${id}-sel`, ['==', ['get', idp], o.selectedId ?? ''])
      } else if (o.kind === 'points') {
        if (!m.getLayer(`${id}-pts`))
          m.addLayer({
            id: `${id}-pts`, type: 'circle', source: id,
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['+', 2.2, ['min', 3, ['/', ['coalesce', ['get', 'frp'], 0], 15]]], 9, ['+', 4, ['min', 6, ['/', ['coalesce', ['get', 'frp'], 0], 8]]]],
              'circle-color': '#f5b942', 'circle-stroke-color': '#07111f', 'circle-stroke-width': 1, 'circle-opacity': o.opacity ?? 0.95,
            },
          })
        else m.setPaintProperty(`${id}-pts`, 'circle-opacity', o.opacity ?? 0.95)
        m.moveLayer(`${id}-pts`)
      }
    })
  }, [overlays, ready])

  // bounds changes
  const bkey = JSON.stringify(bounds)
  useEffect(() => {
    if (map.current && ready) map.current.fitBounds(bounds, { padding: fitPadding(el.current, padding), duration: 900 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bkey, ready])

  return (
    <div className={className ?? 'map-root'}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} aria-label="Interactive map" role="region" />
      {hover && tooltip && (() => { const c = tooltip(hover.id, hover.props); return c ? <div className="tooltip map-tip" style={{ left: hover.x, top: hover.y }}>{c}</div> : null })()}
      {cursor && <div className="coord-readout">{cursor[1].toFixed(4)}°N {Math.abs(cursor[0]).toFixed(4)}°{cursor[0] < 0 ? 'W' : 'E'}</div>}
    </div>
  )
}

export function LegendScale({ palette, vmin, vmax, units, discrete }: { palette: [number, string][]; vmin: number; vmax: number; units?: string; discrete?: Record<string, string> | null }) {
  if (discrete) {
    return (
      <div className="stack" style={{ gap: 4 }}>
        {Object.entries(discrete).map(([k, lbl]) => {
          const t = (Number(k) - vmin) / (vmax - vmin || 1)
          const col = palette.reduce((acc, [p, c]) => (p <= t + 1e-9 ? c : acc), palette[0]?.[1])
          return <span key={k} className="row" style={{ gap: 8, fontSize: 11.5 }}><i className="swatch" style={{ background: k === '0' && palette.length === 2 ? 'transparent' : col, border: '1px solid var(--line-2)' }} />{lbl}</span>
        })}
      </div>
    )
  }
  const grad = `linear-gradient(90deg, ${palette.map(([p, c]) => `${c} ${p * 100}%`).join(', ')})`
  return (
    <div>
      <div className="legend-bar" style={{ background: grad }} />
      <div className="legend-scale"><span>{fmtN(vmin)}</span><span>{units}</span><span>{fmtN(vmax)}</span></div>
    </div>
  )
}

const fmtN = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : v.toFixed(2))
