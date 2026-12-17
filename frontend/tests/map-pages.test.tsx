// The pages built on layers and service checks, in both languages. All values are invented for the tests.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DataSources from '../src/features/data/DataSources'
import Flood from '../src/features/flood/Flood'
import Monitoring from '../src/features/monitoring/Monitoring'
import RiskMap from '../src/features/riskmap/RiskMap'
import SatelliteExplorer from '../src/features/satellite/SatelliteExplorer'
import Temporal from '../src/features/temporal/Temporal'
import { FIXTURES, axisLabels, fakeApi, renderApp } from './helpers/app'
import { FakeMap, stubCanvas } from './helpers/fakeMap'

vi.mock('maplibre-gl', async () => (await import('./helpers/fakeMap')).fakeMaplibre())

const BOX = [-7, 29, -6, 30]
const layer = (id: string, title: string, over = {}) => ({
  id, title, domain: 'flood', kind: 'raster', origin: 'derived', category: 'observation', description: 'Test area', units: '', palette: '', vmin: 0, vmax: 1,
  bounds: BOX, period: '', source_datasets: ['d1'], caveat: '', image_url: `/${id}.png`, discrete: null, legend: { palette: [[0, '#000000'], [1, '#ffffff']], vmin: 0, vmax: 1, units: '', discrete: null }, ...over,
})
const LAYERS = [layer('flood.demo.flood_label', 'Test water', { period: '2001-03' }), layer('flood.demo.pre_ndvi', 'Test greenness')]
const area = { key: 'demo', name: 'Test basin', event: 'Test event', event_date: '2001-03-01', bbox: BOX, bounds_wgs84: BOX, origin: 'real', resolution_m: 20, steps: {}, has_model: false, created_at: '2001-03-01', references: [] }
const manifest = (water: object) => ({ bounds_wgs84: BOX, area: { references: [] }, grid: { width: 1, height: 1, transform: [20], crs: 'EPSG:32629' }, steps: { post_event_water: { status: 'ok', ...water } } })
const system = { uptime_s: 3600, requests_total: 1, server_errors_total: 0, mean_latency_ms: 1, jobs: {}, jobs_mode: 'test', recent_failed_jobs: [], data_freshness: [], database: 'test', note: 'Test note' }

const open = (ui: ReactNode, url: string, lang: 'en' | 'fr' = 'en') => {
  localStorage.setItem('tm.lang', lang)
  window.history.replaceState(null, '', url)
  return renderApp(<BrowserRouter>{ui}</BrowserRouter>)
}
/** The definition written beside a term: <dt>term</dt><dd>…</dd> */
const valueOf = async (term: string) => (await screen.findByText(term, { selector: 'dt' })).nextElementSibling!.textContent

beforeEach(() => { localStorage.clear(); stubCanvas(); window.scrollTo = vi.fn() as any })
afterEach(() => vi.unstubAllGlobals())

describe('Flood', () => {
  it('shows the share of the area the satellite covered', async () => {
    fakeApi({ ...FIXTURES, '/flood/areas': [area], '/maps/layers': LAYERS, '/flood/demo/manifest': manifest({ coverage: 0.825 }) })
    open(<Flood />, '/flood')
    await waitFor(async () => expect(await valueOf('Post-event coverage')).toBe('82.5 %'))
  })
  it('shows a dash, never zero, when the coverage is not known', async () => {
    fakeApi({ ...FIXTURES, '/flood/areas': [area], '/maps/layers': LAYERS, '/flood/demo/manifest': manifest({ dates: ['2001-03-02'] }) })
    open(<Flood />, '/flood', 'fr')
    await waitFor(async () => expect(await valueOf('Dates S2 après')).toBe('2001-03-02'))
    expect(await valueOf('Couverture après')).toBe('— %')
  })
})

describe('Monitoring', () => {
  it('names the version, environment and data mode of the running service', async () => {
    fakeApi({ ...FIXTURES, '/monitoring/system': system })
    open(<Monitoring />, '/monitoring')
    expect(await screen.findByText('vtest · test · mode real')).toBeInTheDocument()
  })
  it('leaves them blank rather than guessing when the API does not answer', async () => {
    const { '/health': _health, ...rest } = FIXTURES
    fakeApi({ ...rest, '/monitoring/system': system })
    open(<Monitoring />, '/monitoring', 'fr')
    expect(await screen.findByText('v— · — · mode —')).toBeInTheDocument()
    expect(screen.getAllByText('État du service').length).toBeGreaterThan(0)
  })
})

describe('Satellite explorer', () => {
  for (const [lang, side, fade] of [['en', 'Side by side', 'Cross-fade'], ['fr', 'Côte à côte', 'Fondu']] as const)
    it(`switches between two maps and one cross-faded map (${lang})`, async () => {
      fakeApi({ ...FIXTURES, '/maps/layers': LAYERS })
      const { container } = open(<SatelliteExplorer />, '/satellite', lang)
      const mode = within(await screen.findByRole('radiogroup', { name: 'Mode' }))
      expect(mode.getByRole('radio', { name: side })).toHaveAttribute('aria-checked', 'true')
      expect(container.querySelectorAll('.geomap')).toHaveLength(2)
      fireEvent.click(mode.getByRole('radio', { name: fade }))
      expect(container.querySelectorAll('.geomap')).toHaveLength(1)
    })
})

describe('Layer map', () => {
  it('names each layer with its kind of evidence and its period, and draws it when ticked', async () => {
    fakeApi({ ...FIXTURES, '/maps/layers': LAYERS })
    open(<RiskMap />, '/map')
    const box = await screen.findByRole('checkbox', { name: /Test water/ })
    const row = box.closest('label')!
    expect(row.querySelector('.prov-derived')).not.toBeNull()
    expect(row).toHaveTextContent('2001-03')
    expect(screen.getByRole('checkbox', { name: /Test greenness/ }).closest('label')).not.toHaveTextContent('2001')

    fireEvent.click(box)
    expect(box).toBeChecked()
    await waitFor(() => expect(FakeMap.last!.getLayer('rs-flood.demo.flood_label')).toBeDefined())
    act(() => { fireEvent.click(box) })
    await waitFor(() => expect(FakeMap.last!.getLayer('rs-flood.demo.flood_label')).toBeUndefined())
  })
})

describe('pages without their data', () => {
  it('Temporal: says the annual totals are not available instead of drawing an empty chart', async () => {
    const { annual_precip_mm: _years, ...region } = FIXTURES['/drought/regions/alpha'] as any
    fakeApi({ ...FIXTURES, '/drought/regions/alpha': region })
    const { container } = open(<Temporal />, '/temporal?region=alpha', 'fr')
    expect(await screen.findByText('Non disponible.')).toBeInTheDocument()
    expect(axisLabels(container, /^0[123]$/)).toEqual([])
  })
  it('Data sources: names both sections in French', async () => {
    fakeApi(FIXTURES)
    open(<DataSources />, '/data', 'fr')
    expect((await screen.findAllByText('Connecteurs')).length).toBeGreaterThan(0)
  })
})
