import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../src/app/Shell'
import DataSources from '../src/features/data/DataSources'
import Fire from '../src/features/fire/Fire'
import Region from '../src/features/region/Region'
import Reports from '../src/features/reports/Reports'
import Settings from '../src/features/settings/Settings'
import Temporal from '../src/features/temporal/Temporal'
import { auth } from '../src/services/api'
import { FIXTURES, axisLabels, fakeApi, newClient, renderApp } from './helpers/app'
import { FakeMap, stubCanvas } from './helpers/fakeMap'

vi.mock('maplibre-gl', async () => (await import('./helpers/fakeMap')).fakeMaplibre())

const at = (url: string) => window.history.replaceState(null, '', url)
const page = (ui: ReactNode, path = '*', client = newClient()) => renderApp(<BrowserRouter><Routes><Route path={path} element={ui} /></Routes></BrowserRouter>, client)
const analyst = { id: 1, email: 'analyst@example.test', full_name: 'Test Analyst', role: 'analyst', is_active: true }

beforeEach(() => { localStorage.clear(); stubCanvas(); window.scrollTo = vi.fn() as any })
afterEach(() => vi.unstubAllGlobals())

describe('Settings', () => {
  it('signs in, sends the token from then on, and signs out', async () => {
    const calls = fakeApi({ ...FIXTURES, '/auth/me': analyst, 'POST /auth/login': { access_token: 'test-token', token_type: 'bearer', expires_in: 60, user: analyst } })
    page(<Settings />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: analyst.email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'not-a-real-one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    const out = await screen.findByRole('button', { name: 'Sign out' })
    expect(auth.token).toBe('test-token')
    expect(calls.find((c) => c.path === '/auth/me')?.auth).toBe('Bearer test-token')
    // the page refreshes what it shows with the new rights
    await waitFor(() => expect(calls.filter((c) => c.path === '/health').length).toBeGreaterThan(1))

    fireEvent.click(out)
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(auth.token).toBeNull()
  })
})

describe('Reports', () => {
  it('creates a report, refreshes the list and opens it', async () => {
    const report = { id: 7, title: 'Test report', scope: 'region', scope_id: 'alpha', created_at: '2001-03-01T00:00:00', content: { title: 'Opened report', origin: 'real', generated_at: '2001-03-01', scope: 'region', scope_id: 'alpha', sections: [] } }
    let saved: unknown[] = []
    auth.set('test-token')
    const calls = fakeApi({ ...FIXTURES, '/auth/me': analyst, 'GET /reports': () => saved, 'POST /reports': () => { saved = [report]; return report }, '/reports/7': report })
    page(<Reports />)
    const go = await screen.findByRole('button', { name: 'Generate report' })
    await waitFor(() => expect(go).toBeEnabled())
    fireEvent.click(go)
    expect(await screen.findByText('Opened report')).toBeInTheDocument()
    expect(screen.getByText('Test report')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ scope: 'region', scope_id: 'alpha' })
  })
})

describe('DataSources', () => {
  it('lists both sections and shows the licence of the linked dataset', async () => {
    at('/data?dataset=d1')
    fakeApi({ ...FIXTURES, '/datasets/d1/provenance': { nodes: [], edges: [] }, '/datasets': [{
      id: 'd1', name: 'Test dataset', domain: 'test', origin: 'observed', source: 'Test source', source_url: '', source_key: null, format: 'csv', license: 'Test licence', acquired_at: '2001-03-01T00:00:00',
      observation_start: null, observation_end: null, bbox: null, spatial_resolution: '1 km', crs: 'EPSG:4326', files: [], parents: [], processing: [], quality: {}, status: 'ok', notes: '',
    }] })
    page(<DataSources />)
    expect(await screen.findByText('Test licence')).toBeInTheDocument()
    expect(screen.getAllByText('Catalogue').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Connectors').length).toBeGreaterThan(0)
  })
})

describe('series are shown in date order, whatever order the API sends', () => {
  it('Temporal: annual rainfall', async () => {
    at('/temporal?region=alpha')
    fakeApi(FIXTURES)
    const { container } = page(<Temporal />)
    await waitFor(() => expect(axisLabels(container, /^0[123]$/)).toEqual(['01', '02', '03']))
  })
  it('Fire: detections per day', async () => {
    at('/fire')
    fakeApi(FIXTURES)
    const { container } = page(<Fire />)
    await waitFor(() => expect(axisLabels(container, /^03-0\d$/)).toEqual(['03-01', '03-02', '03-03']))
  })
  it('Region: annual rainfall', async () => {
    at('/region/alpha')
    fakeApi(FIXTURES)
    const { container } = page(<Region />, '/region/:id')
    await waitFor(() => expect(axisLabels(container, /^0[123]$/)).toEqual(['01', '02', '03']))
  })
})

describe('Region map', () => {
  it('draws Morocco from the region shapes and opens the region that is clicked', async () => {
    at('/region/alpha')
    fakeApi(FIXTURES)
    const client = newClient()
    page(<Region />, '/region/:id', client)
    await waitFor(() => expect(FakeMap.last?.getSource('ov-regions')).toBeDefined())
    const map = FakeMap.last!
    expect(map.getSource('graticule').data.features.length).toBeGreaterThan(0)
    await waitFor(() => expect(map.getSource('land').data.geometry.coordinates.length).toBeGreaterThan(0))
    expect(map.getSource('mask').data.geometry.type).toBe('Polygon')
    const source = map.getSource('ov-regions')
    await waitFor(() => expect(source.data.features[0].properties.spi3).toBe(0.1))
    // newer values go into the same source: it is updated, not rebuilt
    const s = FIXTURES['/drought/summary'] as any
    act(() => { client.setQueryData(['drought'], { ...s, regions: { ...s.regions, alpha: { ...s.regions.alpha, spi3: { value: -1.5 } } } }) })
    await waitFor(() => expect(source.data.features[0].properties.spi3).toBe(-1.5))
    expect(map.getSource('ov-regions')).toBe(source)

    const click = { point: { x: 1, y: 1 }, lngLat: { lng: -5, lat: 33 } }
    map.hits = [{ layer: { id: 'ov-regions-fill' }, properties: { region_id: 'alpha' } }]
    act(() => map.fire('click', click))
    expect(window.location.pathname).toBe('/region/alpha')
    map.hits = [{ layer: { id: 'ov-regions-fill' }, properties: { region_id: 'beta' } }]
    act(() => map.fire('click', click))
    await waitFor(() => expect(window.location.pathname).toBe('/region/beta'))
  })
})

describe('Shell', () => {
  const app = () => renderApp(<BrowserRouter><Routes><Route element={<Shell />}><Route index element={<a href="/elsewhere">Go</a>} /><Route path="*" element={<p>Other page</p>} /></Route></Routes></BrowserRouter>)

  it('finds a region whatever the accents and opens its page', async () => {
    at('/')
    fakeApi(FIXTURES)
    app()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const box = within(screen.getByRole('dialog')).getByRole('combobox')
    fireEvent.change(box, { target: { value: 'beta' } })
    await screen.findByRole('option', { name: /Béta/ })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(window.location.pathname).toBe('/region/beta'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes the search and the index when the veil behind them is pressed, not when they are', () => {
    at('/')
    fakeApi(FIXTURES)
    const { container } = app()
    for (const [opener, sheet] of [[/search/i, '.search-sheet'], [/menu|index/i, '.index-sheet']] as const) {
      fireEvent.click(screen.getByRole('button', { name: opener }))
      fireEvent.mouseDown(container.querySelector(sheet)!)
      expect(container.querySelector(sheet)).not.toBeNull()
      fireEvent.mouseDown(container.querySelector('.sheet-veil')!)
      expect(container.querySelector(sheet)).toBeNull()
    }
  })

  it('changes page inside a view transition, and only for a plain click', async () => {
    at('/')
    fakeApi(FIXTURES)
    const start = vi.fn((cb: () => Promise<void>) => { void cb() })
    ;(document as any).startViewTransition = start
    try {
      app()
      const link = screen.getByText('Go')
      link.addEventListener('click', (e) => { if (e.ctrlKey) e.preventDefault() }) // jsdom cannot open a tab
      fireEvent.click(link, { ctrlKey: true })
      expect(start).not.toHaveBeenCalled()
      fireEvent.click(link)
      expect(await screen.findByText('Other page')).toBeInTheDocument()
      expect(start).toHaveBeenCalledOnce()
      expect(window.location.pathname).toBe('/elsewhere')
    } finally { delete (document as any).startViewTransition }
  })
})
