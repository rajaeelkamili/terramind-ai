// Renders a page with the real router, query client and language provider over a fake API.
// Every value below is invented for the tests: none is an environmental measurement.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { vi } from 'vitest'
import { I18nProvider } from '../../src/app/i18n'

export interface Call { method: string; path: string; body: any; auth: string | null }

/** Answers `/api/v1<path>` from `routes` (exact path first, then without its query); anything else is a 404. */
export function fakeApi(routes: Record<string, unknown>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '')
    const method = init.method ?? 'GET'
    calls.push({ method, path, body: init.body ? JSON.parse(init.body as string) : null, auth: new Headers(init.headers).get('Authorization') })
    const key = [`${method} ${path}`, path, path.split('?')[0]].find((k) => k in routes)
    if (!key) return new Response(JSON.stringify({ error: { code: 'not_available', message: 'Not available' } }), { status: 404 })
    const r = routes[key]
    return new Response(JSON.stringify(typeof r === 'function' ? r(path) : r), { status: 200 })
  }))
  return calls
}

export const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })

export function renderApp(ui: ReactNode, client = newClient()) {
  return render(<QueryClientProvider client={client}><I18nProvider>{ui}</I18nProvider></QueryClientProvider>)
}

const square = (w: number, s: number) => ({ type: 'Polygon', coordinates: [[[w, s], [w + 2, s], [w + 2, s + 2], [w, s + 2], [w, s]]] })
const feature = (id: string, name: string, w: number, s: number) => ({
  type: 'Feature', geometry: square(w, s), properties: { region_id: id, name, bbox: [w, s, w + 2, s + 2], centroid: [w + 1, s + 1] },
})

const spi = (value: number) => ({ value, month: '2001-03', class: 'near normal' })
const drought = {
  latest_month: '2001-03', spi3: spi(0.1), spi12: spi(0.2), temp_anomaly_c: 0.3, unreliable_months_fraction_spi3: 0,
  // deliberately out of order: the pages must sort the years
  annual_precip_mm: { 2003: 30, 2001: 10, 2002: 20 },
  series: [{ month: '2001-02', precip_mm: 1, spi3: 0, spi12: 0, t_anom: 0 }, { month: '2001-03', precip_mm: 2, spi3: 0.1, spi12: 0.2, t_anom: 0.3 }],
}
const fire = { hdw_last7_mean: 1, hdw_percentile_in_record: 50, record: { start: '2001-01-01', end: '2001-03-01', days: 60 }, series: [{ date: '2001-03-01', hdw: 1, t_max: 1, rh: 1, wind: 1 }] }

export const FIXTURES: Record<string, unknown> = {
  '/health': { status: 'ok', version: 'test', env: 'test', data_mode: 'real', checks: {} },
  '/regions': [
    { id: 'alpha', name: 'Alpha', level: 'adm1', centroid_lon: -7, centroid_lat: 31, bbox: [-8, 30, -6, 32] },
    { id: 'beta', name: 'Béta', level: 'adm1', centroid_lon: -5, centroid_lat: 33, bbox: [-6, 32, -4, 34] },
  ],
  '/regions/geojson': { type: 'FeatureCollection', features: [feature('alpha', 'Alpha', -8, 30), feature('beta', 'Béta', -6, 32)] },
  '/drought/summary': { national_series: [], generated_at: '2001-03-01', origin: 'derived', method: 'test', limitations: [], source_datasets: [], regions: { alpha: drought, beta: drought } },
  '/drought/regions/alpha': drought,
  '/fire/summary': {
    generated_at: '2001-03-01', origin: 'derived', method: 'test', limitations: [], source_datasets: [],
    firms: { acquired_at: '2001-03-03', detections: 6, by_region: { alpha: 6 }, by_sensor: { TEST: 6 }, by_day: { '2001-03-03': 3, '2001-03-01': 1, '2001-03-02': 2 }, frp_total_mw: 1 },
    regions: { alpha: fire, beta: fire }, susceptibility_model: { status: 'none', reason: 'test' },
  },
  '/fire/regions/alpha/weather': fire,
  '/fire/detections': { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-7, 31] }, properties: { region_id: 'alpha', frp: 1 } }] },
  '/flood/areas': [], '/land-degradation/areas': [], '/datasets': [], '/datasets/sources': [], '/maps/layers': [], '/reports': [], '/jobs': [],
  '/insights': { generated_at: '2001-03-01', method: 'test', insights: [], unavailable: [] },
}

/** Axis labels of the bar chart whose labels all match `like`, in drawing order. */
export const axisLabels = (root: HTMLElement, like: RegExp) =>
  [...root.querySelectorAll('svg text[text-anchor="middle"]')].map((t) => t.textContent ?? '').filter((t) => like.test(t))
