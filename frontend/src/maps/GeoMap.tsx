import { nightMap } from '../theme/tokens'
import clsx from 'clsx'
// MapLibre GL wrapper. Basemaps are raster tiles that need no API key; data layers are declared as props
// and diffed into the map so React state (layer toggles, opacity, region selection) drives the map.
import { useRegionsGeo } from '../hooks/useApi'
import * as maplibregl from 'maplibre-gl'
import type { LngLatBoundsLike, Map as MLMap } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DIVERGING_RAMP, HEAT_RAMP, T_ANOM_RAMP } from '../charts/scales'
import type { StyleSpecification } from 'maplibre-gl'
import pise from '../map/pise.json'

// The base style lives in src/map/pise.json; overlay paints come from its metadata.
const STYLE = pise as unknown as StyleSpecification & { metadata: any }
const OV = STYLE.metadata['pise:overlay']

export type Basemap = 'relief' | 'satellite' | 'night' | 'none'
/** a slow camera tour over these views (hero); stops under prefers-reduced-motion */
export type Tour = { center: [number, number]; zoom: number; bearing?: number; pitch?: number; padding?: { top: number; bottom: number; left: number; right: number }; still?: boolean }[]
const NIGHT = nightMap
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export interface RasterOverlay { id: string; url: string; bounds: number[]; opacity: number }
export interface GeoOverlay {
  id: string
  data: GeoJSON.FeatureCollection
  kind: 'choropleth' | 'outline' | 'points' | 'columns'
  property?: string // choropleth / points value property
  opacity?: number
  selectedId?: string | null
  idProperty?: string
  /** colour ramp for choropleths: SPI (diverging), temperature anomaly, or fire-weather percentile */
  ramp?: 'diverging' | 'heat' | 'tanom'
  /** provenance grammar on the map: observed = solid, derived = hatched, model = dotted at 70 % */
  origin?: 'observed' | 'derived' | 'model' | 'synthetic'
  /** columns: metres of height per unit of `property`, and the value at the top of the colour ramp */
  heightPerUnit?: number
  vmax?: number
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

/** 8×8 pattern tiles for the provenance grammar on polygons (hatched = derived, dotted = model estimate). */
function patternImage(kind: 'hatch' | 'dots') {
  const c = document.createElement('canvas'); c.width = c.height = 8
  const g = c.getContext('2d')!
  g.strokeStyle = g.fillStyle = OV.patternInk; g.lineWidth = 1
  if (kind === 'hatch') { g.beginPath(); g.moveTo(0, 8); g.lineTo(8, 0); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke() }
  else { g.beginPath(); g.arc(2, 2, 0.9, 0, Math.PI * 2); g.arc(6, 6, 0.9, 0, Math.PI * 2); g.fill() }
  return g.getImageData(0, 0, 8, 8)
}

/** True geographic graticule (every 2°) over the Morocco extent — drawn, not decorative. */
const GRATICULE: GeoJSON.FeatureCollection = (() => {
  const f: GeoJSON.Feature[] = []
  for (let lon = -20; lon <= 2; lon += 2) f.push({ type: 'Feature', properties: { k: 'm' }, geometry: { type: 'LineString', coordinates: Array.from({ length: 23 }, (_, i) => [lon, 16 + i]) } })
  for (let lat = 18; lat <= 38; lat += 2) f.push({ type: 'Feature', properties: { k: 'p' }, geometry: { type: 'LineString', coordinates: Array.from({ length: 27 }, (_, i) => [-22 + i, lat]) } })
  return { type: 'FeatureCollection', features: f }
})()
const dms = (v: number, pos: string, neg: string) => `${Math.abs(v)}°${v < 0 ? neg : pos}`

export const MOROCCO_BOUNDS: LngLatBoundsLike = [[-17.5, 20.5], [-0.8, 36.2]]

function choroplethColor(property: string, ramp: 'diverging' | 'heat' | 'tanom' = 'diverging'): any {
  const stops = ramp === 'heat' ? HEAT_RAMP.flatMap(([t, c]) => [t * 100, c]) : (ramp === 'tanom' ? T_ANOM_RAMP : DIVERGING_RAMP).flatMap(([t, c]) => [-2 + t * 4, c])
  return ['case', ['==', ['get', property], null], OV.noValue, ['interpolate', ['linear'], ['get', property], ...stops]]
}

export function GeoMap({
  basemap = 'relief', rasters = [], overlays = [], bounds = MOROCCO_BOUNDS, onClick, onFeatureClick, labels = true, interactive = true, className, tooltip, padding = 30, ticks = 'both', pulse = false, tour, terrain, pitch,
}: {
  /** camera tilt in degrees (0 = flat) */
  pitch?: number
  /** 3D relief from the DEM source, with this vertical exaggeration (Morocco's Atlas needs ~1.5–2 to read at country scale) */
  terrain?: number
  /** FIRMS points breathe (a halo that grows and fades); off under prefers-reduced-motion */
  pulse?: boolean
  tour?: Tour
  /** graticule edge labels: hide the side a floating panel covers */
  ticks?: 'both' | 'top' | 'none'
  tooltip?: (overlayId: string, props: Record<string, any>) => ReactNode | null; padding?: number | { top: number; bottom: number; left: number; right: number }
  basemap?: Basemap; rasters?: RasterOverlay[]; overlays?: GeoOverlay[]; bounds?: LngLatBoundsLike; onClick?: (lon: number, lat: number) => void
  onFeatureClick?: (overlayId: string, props: Record<string, any>, lngLat: [number, number]) => void; labels?: boolean; interactive?: boolean; className?: string
}) {
  const el = useRef<HTMLDivElement>(null)
  const regionsGeo = useRegionsGeo()
  const map = useRef<MLMap | null>(null)
  const [ready, setReady] = useState(false)
  const [acquiring, setAcquiring] = useState(true)
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const [grid, setGrid] = useState<{ lons: { v: number; x: number }[]; lats: { v: number; y: number }[] }>({ lons: [], lats: [] })
  const [hover, setHover] = useState<{ x: number; y: number; id: string; props: Record<string, any> } | null>(null)
  const basemapRef = useRef(basemap)
  const pulseRef = useRef(pulse)
  useEffect(() => { pulseRef.current = pulse }, [pulse])
  useEffect(() => { basemapRef.current = basemap }, [basemap])
  const handlers = useRef({ onClick, onFeatureClick, tooltip })
  handlers.current = { onClick, onFeatureClick, tooltip }

  // init
  useEffect(() => {
    if (!el.current) return
    const m = new maplibregl.Map({
      container: el.current,
      style: structuredClone(STYLE),
      bounds, fitBoundsOptions: { padding: fitPadding(el.current, padding) }, attributionControl: { compact: true }, interactive,
      maxZoom: 16, minZoom: 3, maxPitch: 72,
    })
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right')
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')
    m.on('load', () => {
      m.addImage('atlas-hatch', patternImage('hatch'))
      m.addImage('atlas-dots', patternImage('dots'))
      void (m.getSource('graticule') as maplibregl.GeoJSONSource).setData(GRATICULE)
      setReady(true); if (import.meta.env.DEV) { const w = window as any; w.__tmMap = m; (w.__tmMaps ??= []).push(m) } m.once('idle', () => setAcquiring(false))
    })
    let raf = 0
    const ticks = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        // the rulers assume a flat, north-up map: tilted or rotated, their spacing would mislabel latitudes
        if (m.getPitch() > 1 || Math.abs(m.getBearing()) > 1) { setGrid({ lons: [], lats: [] }); return }
        const b = m.getBounds(), c = m.getContainer()
        const step = m.getZoom() >= 6.5 ? 1 : 2
        const lons: { v: number; x: number }[] = [], lats: { v: number; y: number }[] = []
        for (let lon = Math.ceil(b.getWest() / step) * step; lon <= b.getEast(); lon += step) lons.push({ v: lon, x: m.project([lon, b.getNorth()]).x })
        for (let lat = Math.ceil(b.getSouth() / step) * step; lat <= b.getNorth(); lat += step) lats.push({ v: lat, y: m.project([b.getWest(), lat]).y })
        const thin = <T,>(arr: T[], pos: (t: T) => number, gap: number) => { let last = -1e9; return arr.filter((t) => (Math.abs(pos(t) - last) >= gap ? ((last = pos(t)), true) : false)) }
        setGrid({
          lons: thin(lons.filter((l) => l.x > 30 && l.x < c.clientWidth - 60), (l) => l.x, 52),
          lats: thin(lats.filter((l) => l.y > 24 && l.y < c.clientHeight - 30), (l) => l.y, 34),
        })
      })
    }
    m.on('move', ticks)
    m.on('load', ticks)
    m.on('mousemove', (e) => {
      setCursor([e.lngLat.lng, e.lngLat.lat])
      const f = m.queryRenderedFeatures(e.point).find((x) => x.layer.id.startsWith('ov-') && /-(fill|pts|col)$/.test(x.layer.id))
      m.getCanvas().style.cursor = f ? 'pointer' : ''
      const ovId = f ? f.layer.id.replace(/^ov-/, '').replace(/-(fill|pts|col)$/, '') : ''
      // hover outline: every polygon overlay keeps a "-hov" line layer filtered to the hovered feature
      for (const l of m.getStyle().layers) if (l.id.endsWith('-hov')) m.setFilter(l.id, ['==', ['get', (l.metadata as any)?.idp ?? 'region_id'], f && l.id === `ov-${ovId}-hov` ? (f.properties as any)[(l.metadata as any)?.idp ?? 'region_id'] ?? '' : '__none__'])
      setHover(f && handlers.current.tooltip ? { x: e.point.x, y: e.point.y, id: ovId, props: f.properties as any } : null)
    })
    m.on('mouseout', () => { setCursor(null); setHover(null) })
    m.on('click', (e) => {
      // only the layers that carry the data: hatching (-prov), halos (-pulse) and outlines sit above them and would
      // otherwise answer the click with the wrong overlay id
      const feats = m.queryRenderedFeatures(e.point).filter((f) => f.layer.id.startsWith('ov-') && /-(fill|pts|col)$/.test(f.layer.id))
      if (feats.length && handlers.current.onFeatureClick) {
        const f = feats[0]
        handlers.current.onFeatureClick(f.layer.id.replace(/^ov-/, '').replace(/-(fill|pts|col)$/, ''), f.properties as any, [e.lngLat.lng, e.lngLat.lat])
      }
      handlers.current.onClick?.(e.lngLat.lng, e.lngLat.lat)
    })
    map.current = m
    return () => { cancelAnimationFrame(raf); m.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // basemap
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const sat = basemap === 'satellite', night = basemap === 'night'
    const vis = (id: string, on: boolean) => m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    vis('basemap-relief', basemap === 'relief'); vis('relief', basemap === 'relief' || night)
    vis('basemap-satellite', sat); vis('land', !sat)
    const satMeta = STYLE.metadata['pise:satellite']
    const paint = (id: string, k: string, v: unknown) => m.setPaintProperty(id, k as any, v)
    const base = (id: string, k: string) => (STYLE.layers.find((l: any) => l.id === id) as any).paint[k]
    paint('sea', 'background-color', night ? NIGHT.sea : base('sea', 'background-color'))
    paint('land', 'fill-color', night ? NIGHT.land : base('land', 'fill-color'))
    paint('land', 'fill-opacity', night ? 1 : base('land', 'fill-opacity'))
    paint('relief', 'raster-opacity', night ? 0.16 : base('relief', 'raster-opacity'))
    paint('mask', 'fill-color', night ? NIGHT.mask : base('mask', 'fill-color'))
    paint('mask-edge', 'line-color', night ? NIGHT.edge : base('mask-edge', 'line-color'))
    paint('graticule', 'line-color', night ? NIGHT.grid : base('graticule', 'line-color'))
    paint('mask', 'fill-opacity', sat ? satMeta['mask-opacity'] : night ? 0.85 : 0.72)
    paint('graticule', 'line-opacity', sat ? satMeta['graticule-opacity'] : night ? 0.07 : 0.09)
    for (const l of m.getStyle().layers) if (/^ov-.*-line$/.test(l.id)) paint(l.id, 'line-color', night ? NIGHT.line : OV.boundary['line-color'])
    // spotlight: Morocco is plaster land set into a pale sea; neighbours recede under a sand veil; the national edge in ink
    const mask = spotlight(regionsGeo.data)
    if (mask) {
      void (m.getSource('mask') as maplibregl.GeoJSONSource).setData(mask)
      void (m.getSource('land') as maplibregl.GeoJSONSource).setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: (mask.geometry as GeoJSON.Polygon).coordinates.slice(1).map((r) => [r]) } } as any)
    }
  }, [basemap, ready, labels, regionsGeo.data])

  // region labels — Schibsted Grotesk in ink on a plaster halo; Arabic toponyms shown when the data provides `name_ar`
  useEffect(() => {
    const m = map.current
    if (!m || !ready || !labels || !regionsGeo.data) return
    const size = (p: any) => (p?.bbox ? (p.bbox[2] - p.bbox[0]) * (p.bbox[3] - p.bbox[1]) : 0)
    const feats = [...regionsGeo.data.features].sort((x, y) => size(y.properties) - size(x.properties))
    const markers = feats.flatMap((f) => {
      const p = f.properties as any
      if (!p?.centroid) return []
      const div = document.createElement('div')
      div.className = 'region-label'
      div.textContent = p.name ?? ''
      if (p.name_ar) { const ar = document.createElement('span'); ar.lang = 'ar'; ar.dir = 'rtl'; ar.className = 'ar'; ar.textContent = p.name_ar; div.appendChild(ar) }
      return [new maplibregl.Marker({ element: div }).setLngLat(p.centroid).addTo(m)]
    })
    // collision: larger regions keep their label; a label that would overlap an earlier one is hidden
    const declutter = () => {
      const kept: DOMRect[] = []
      for (const mk of markers) {
        const e = mk.getElement()
        e.style.visibility = 'visible'
        const r = e.getBoundingClientRect()
        const hit = kept.some((k) => r.left < k.right + 4 && r.right > k.left - 4 && r.top < k.bottom + 2 && r.bottom > k.top - 2)
        if (hit) e.style.visibility = 'hidden'
        else kept.push(r)
      }
    }
    requestAnimationFrame(declutter)
    m.on('moveend', declutter); m.on('resize', declutter)
    return () => { m.off('moveend', declutter); m.off('resize', declutter); markers.forEach((mk) => mk.remove()) }
  }, [ready, labels, regionsGeo.data])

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
      const before = m.getLayer('mask') ? 'mask' : undefined
      if (!m.getSource(id)) {
        m.addSource(id, { type: 'image', url: r.url, coordinates: [[w, n], [e, n], [e, s], [w, s]] })
        m.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: REDUCED_MOTION ? 0 : 240, delay: 0 }, 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } }, before)
        requestAnimationFrame(() => { if (m.getLayer(id)) m.setPaintProperty(id, 'raster-opacity', r.opacity) })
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
        const base = l.id.replace(/-(fill|line|pts|sel|hov|prov|pulse|col)$/, '')
        if (!wanted.has(base)) m.removeLayer(l.id)
      }
    }
    for (const src of Object.keys(m.getStyle().sources)) if (src.startsWith('ov-') && !wanted.has(src)) m.removeSource(src)
    overlays.forEach((o) => {
      const id = `ov-${o.id}`
      const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined
      if (src) void src.setData(o.data)
      else m.addSource(id, { type: 'geojson', data: o.data })
      const idp = o.idProperty ?? 'region_id'
      const opacity = (o.opacity ?? 0.6) * (o.origin === 'model' || o.origin === 'synthetic' ? OV.modelOpacity : 1)
      if (o.kind === 'choropleth' || o.kind === 'outline') {
        if (!m.getLayer(`${id}-fill`))
          m.addLayer({ id: `${id}-fill`, type: 'fill', source: id, paint: { 'fill-color': o.kind === 'choropleth' ? choroplethColor(o.property!, o.ramp) : OV.outlineFill, 'fill-opacity': opacity } })
        else {
          m.setPaintProperty(`${id}-fill`, 'fill-color', o.kind === 'choropleth' ? choroplethColor(o.property!, o.ramp) : OV.outlineFill)
          m.setPaintProperty(`${id}-fill`, 'fill-opacity', opacity)
        }
        // provenance grammar: hatched (derived) or dotted (model) pattern over valued polygons
        const pat = o.kind === 'choropleth' && (o.origin === 'derived' ? 'atlas-hatch' : o.origin === 'model' || o.origin === 'synthetic' ? 'atlas-dots' : null)
        if (pat && !m.getLayer(`${id}-prov`)) m.addLayer({ id: `${id}-prov`, type: 'fill', source: id, paint: { 'fill-pattern': pat, 'fill-opacity': OV.patternOpacity }, filter: ['!=', ['get', o.property!], null] })
        if (!pat && m.getLayer(`${id}-prov`)) m.removeLayer(`${id}-prov`)
        if (!m.getLayer(`${id}-line`)) m.addLayer({ id: `${id}-line`, type: 'line', source: id, paint: { ...OV.boundary, ...(basemapRef.current === 'night' ? { 'line-color': NIGHT.line } : {}) } })
        m.setPaintProperty(`${id}-line`, 'line-dasharray', o.origin === 'model' || o.origin === 'synthetic' ? OV.modelDash : [1, 0])
        if (!m.getLayer(`${id}-hov`)) m.addLayer({ id: `${id}-hov`, type: 'line', source: id, metadata: { idp }, paint: { ...OV.hover }, filter: ['==', ['get', idp], '__none__'] })
        if (!m.getLayer(`${id}-sel`)) m.addLayer({ id: `${id}-sel`, type: 'line', source: id, paint: { ...OV.selected }, filter: ['==', ['get', idp], ''] })
        m.setFilter(`${id}-sel`, ['==', ['get', idp], o.selectedId ?? ''])
      } else if (o.kind === 'points') {
        if (!m.getLayer(`${id}-pts`))
          m.addLayer({
            id: `${id}-pts`, type: 'circle', source: id,
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['+', 2.2, ['min', 3, ['/', ['coalesce', ['get', 'frp'], 0], 15]]], 9, ['+', 4, ['min', 6, ['/', ['coalesce', ['get', 'frp'], 0], 8]]]],
              ...OV.points, 'circle-opacity': o.opacity ?? 0.95,
            },
          })
        else m.setPaintProperty(`${id}-pts`, 'circle-opacity', o.opacity ?? 0.95)
        if (pulseRef.current && !m.getLayer(`${id}-pulse`))
          m.addLayer({ id: `${id}-pulse`, type: 'circle', source: id, paint: { 'circle-color': OV.points['circle-color'], 'circle-radius': 4, 'circle-opacity': 0, 'circle-stroke-width': 0 } }, `${id}-pts`)
        m.moveLayer(`${id}-pts`)
      } else if (o.kind === 'columns') {
        // 3D columns: height ∝ value (linear, so heights compare honestly), colour on the fire-weather ramp
        const prop = o.property ?? 'count', top = Math.max(1, o.vmax ?? 1)
        const color: any = ['interpolate', ['linear'], ['get', prop], ...HEAT_RAMP.flatMap(([k, c]) => [1 + k * (top - 1), c])]
        const height: any = ['*', ['get', prop], o.heightPerUnit ?? 3000]
        if (!m.getLayer(`${id}-col`))
          m.addLayer({ id: `${id}-col`, type: 'fill-extrusion', source: id, paint: { 'fill-extrusion-color': color, 'fill-extrusion-height': height, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': o.opacity ?? 0.9, 'fill-extrusion-vertical-gradient': true } })
        else {
          m.setPaintProperty(`${id}-col`, 'fill-extrusion-color', color)
          m.setPaintProperty(`${id}-col`, 'fill-extrusion-height', height)
        }
      }
    })
  }, [overlays, ready])


  // breathing halo under fire points: one rAF loop for every *-pulse layer
  useEffect(() => {
    const m = map.current
    if (!m || !ready || !pulse || reducedMotion()) return
    let raf = 0
    const t0 = performance.now()
    const frame = (t: number) => {
      const k = ((t - t0) % 2200) / 2200
      for (const l of m.getStyle()?.layers ?? []) if (l.id.endsWith('-pulse')) {
        m.setPaintProperty(l.id, 'circle-radius', 3 + k * 14)
        m.setPaintProperty(l.id, 'circle-opacity', 0.45 * (1 - k))
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [ready, pulse])

  // 3D relief: drape every layer on the DEM, with a sky that fades into the plaster horizon
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    // the graticule is a flat-map reading aid; draped on relief it only cuts across the mountains
    m.setLayoutProperty('graticule', 'visibility', terrain ? 'none' : 'visible')
    if (!terrain) { m.setTerrain(null); return }
    const sky = STYLE.metadata['pise:terrain']
    m.setTerrain({ source: 'dem', exaggeration: terrain })
    m.setSky({ 'sky-color': sky.sky, 'horizon-color': sky.horizon, 'fog-color': sky.fog, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 })
  }, [ready, terrain])

  // camera tour (hero): ease from view to view, slowly, forever; never under reduced motion
  const tourKey = JSON.stringify(tour ?? null)
  useEffect(() => {
    const m = map.current
    if (!m || !ready || !tour?.length) return
    // reduced motion: no flight, but the first view is still shown (relief included), at once
    if (reducedMotion()) { const { still: _s, ...v } = tour.find((x) => x.still) ?? tour[0]; m.jumpTo(v); return }
    let i = 0, stop = false
    const next = () => { if (stop) return; const { still: _s, ...v } = tour[i++ % tour.length]; m.easeTo({ ...v, duration: 9000, easing: (x) => x * (2 - x) }); m.once('moveend', () => { if (!stop) setTimeout(next, 600) }) }
    const t = setTimeout(next, 1200)
    return () => { stop = true; clearTimeout(t); m.stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, tourKey])

  // bounds changes
  const bkey = JSON.stringify(bounds)
  useEffect(() => {
    // a toured map frames itself; fitting the bounds here would cancel the first view
    // framing and tilt move together (two separate animations would cancel each other); pitch 0 is the flat map
    const tilt = pitch === undefined ? {} : { pitch, bearing: pitch ? -12 : 0 }
    if (map.current && ready && !tour?.length) map.current.fitBounds(bounds, { padding: fitPadding(el.current, padding), duration: reducedMotion() ? 0 : 900, ...tilt })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bkey, ready, pitch])

  return (
    <div className={clsx('geomap', basemap === 'night' && 'night', className)}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} aria-label="Interactive map" role="region" aria-busy={acquiring} />
      {acquiring && <div className="map-scan" data-label="Acquiring tiles" aria-hidden />}
      {hover && tooltip && (() => { const c = tooltip(hover.id, hover.props); return c ? <div className="tooltip map-tip" style={{ left: hover.x, top: hover.y }}>{c}</div> : null })()}
      <div className="graticule-ticks" aria-hidden>
        {ticks !== 'none' && grid.lons.map((l) => <span key={'x' + l.v} className="gt gt-x" style={{ left: l.x }}>{dms(l.v, 'E', 'W')}</span>)}
        {ticks === 'both' && grid.lats.map((l) => <span key={'y' + l.v} className="gt gt-y" style={{ top: l.y }}>{dms(l.v, 'N', 'S')}</span>)}
      </div>
      {cursor && <div className="coord-readout">{Math.abs(cursor[1]).toFixed(3)}°{cursor[1] < 0 ? 'S' : 'N'} · {Math.abs(cursor[0]).toFixed(3)}°{cursor[0] < 0 ? 'W' : 'E'}</div>}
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

const REDUCED_MOTION = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** World polygon with Morocco's national outline as a hole: dims everything that is not the subject.
 * The outline is the ADM1 rings dissolved by edge cancellation — geoBoundaries regions share their border vertices
 * exactly, so every internal border appears twice and only the national boundary remains. */
function spotlight(geo: GeoJSON.FeatureCollection | undefined): GeoJSON.Feature | null {
  if (!geo?.features?.length) return null
  const rings: GeoJSON.Position[][] = []
  for (const f of geo.features) {
    const g = f.geometry
    if (g?.type === 'Polygon') rings.push(g.coordinates[0])
    else if (g?.type === 'MultiPolygon') for (const p of g.coordinates) rings.push(p[0])
  }
  const area = (r: GeoJSON.Position[]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + (q[0] - p[0]) * (q[1] + p[1]) }, 0)
  const key = (p: GeoJSON.Position) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`
  const count = new Map<string, number>()
  const edges: [GeoJSON.Position, GeoJSON.Position][] = []
  for (const r0 of rings) {
    const r = area(r0) > 0 ? [...r0].reverse() : r0 // all counter-clockwise, so boundary edges chain head to tail
    for (let i = 0; i + 1 < r.length; i++) {
      const a = key(r[i]), b = key(r[i + 1])
      if (a === b) continue
      const k = a < b ? a + '|' + b : b + '|' + a
      count.set(k, (count.get(k) ?? 0) + 1)
      edges.push([r[i], r[i + 1]])
    }
  }
  const next = new Map<string, GeoJSON.Position[]>()
  for (const [a, b] of edges) {
    const ka = key(a), kb = key(b)
    if (count.get(ka < kb ? ka + '|' + kb : kb + '|' + ka) !== 1) continue
    next.set(ka, [...(next.get(ka) ?? []), b])
  }
  const holes: GeoJSON.Position[][] = []
  for (const start of [...next.keys()]) {
    if (!next.get(start)?.length) continue
    const ring: GeoJSON.Position[] = []
    let k = start
    for (let guard = 0; guard < 200000; guard++) {
      const outs = next.get(k)
      if (!outs?.length) break
      const b = outs.shift()!
      ring.push(b)
      k = key(b)
      if (k === start) break
    }
    if (ring.length > 3) holes.push([ring[ring.length - 1], ...ring].reverse()) // clockwise: a hole in the counter-clockwise world ring
  }
  if (!holes.length) return null
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-179, -85], [179, -85], [179, 85], [-179, 85], [-179, -85]], ...holes] } }
}
