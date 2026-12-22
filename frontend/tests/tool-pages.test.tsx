// The tool pages, the shell around them, the charts and the map itself. All values are invented for the tests.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/app/App'
import { preloadPage } from '../src/app/routes'
import { Shell } from '../src/app/Shell'
import { Bars, Calibration, ColumnBars, LineChart, Sparkline as ChartSparkline } from '../src/charts/charts'
import { AiNote, StripesTimeline } from '../src/components/kit'
import { HazardPhoto } from '../src/components/kit/HazardPhoto'
import { Sparkline } from '../src/components/kit/Sparkline'
import { Async, ErrorState } from '../src/components/ui'
import DataSources from '../src/features/data/DataSources'
import ModelLab from '../src/features/models/ModelLab'
import Monitoring from '../src/features/monitoring/Monitoring'
import Reports from '../src/features/reports/Reports'
import SatelliteExplorer from '../src/features/satellite/SatelliteExplorer'
import Settings from '../src/features/settings/Settings'
import Temporal from '../src/features/temporal/Temporal'
import { GeoMap, LegendScale } from '../src/maps/GeoMap'
import { ApiError, api, auth } from '../src/services/api'
import { FIXTURES, fakeApi, renderApp } from './helpers/app'
import { FakeMap, stubCanvas } from './helpers/fakeMap'
import { BOX, FULL, analyst } from './helpers/full'

vi.mock('maplibre-gl', async () => (await import('./helpers/fakeMap')).fakeMaplibre())

type Lang = 'en' | 'fr'
const LANGS: Lang[] = ['en', 'fr']
const show = (ui: ReactNode, url = '/', lang: Lang = 'en') => {
  localStorage.setItem('tm.lang', lang)
  window.history.replaceState(null, '', url)
  return renderApp(<BrowserRouter>{ui}</BrowserRouter>)
}
/** Give every element a size, so that a pointer position means something. */
const sized = (width: number, height = 100) =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) })
const motion = (reduced: boolean) => vi.spyOn(window, 'matchMedia').mockImplementation(((q: string) => ({ matches: reduced && q.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} })) as any)

beforeEach(() => {
  localStorage.clear(); auth.set(null); stubCanvas()
  window.scrollTo = vi.fn() as any
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers() })

describe('Data sources', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`filters the register and shows where a dataset comes from (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = show(<DataSources />, '/data', lang)
      fireEvent.click(await screen.findByRole('option', { name: /Second set/ }))
      expect(window.location.search).toBe('?dataset=d2')
      await waitFor(() => expect(container.querySelectorAll('.pchain-col')).toHaveLength(3)) // service → parent → dataset
      expect([...container.querySelectorAll('.pnode')].map((n) => n.lastChild!.textContent)).toEqual(['Origin service', 'Parent node', 'Focus node'])
      const card = container.querySelector('.ds-card')!
      expect(card).toHaveTextContent('test step'); expect(card).toHaveTextContent('Test notes'); expect(card).toHaveTextContent('"checked": true')
      fireEvent.click(screen.getByRole('option', { name: /First set/ }))
      expect(container.querySelector('.ds-card')).toHaveTextContent('+2') // 8 files, 6 listed
      expect(container.querySelector('.ds-card')).toHaveTextContent(fr ? 'Téléchargement brut' : 'Raw download')

      fireEvent.click(screen.getByRole('radio', { name: 'derived' }))
      expect(screen.getAllByRole('option')).toHaveLength(1)
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like it' } })
      expect(screen.getByText(fr ? 'Aucun jeu ne correspond.' : 'No dataset matches.')).toBeInTheDocument()
      expect(screen.getByText(fr ? 'prêt' : 'ready')).toBeInTheDocument()
      expect(screen.getByText(new RegExp(fr ? 'clé requise' : 'needs key'))).toHaveTextContent('api_key')
    })
  }
})

describe('Reports', () => {
  const content = { title: 'Alpha report', scope: 'region', scope_id: 'alpha', origin: 'real', generated_at: '2004-01-05', run_id: 'run-test', model_version: 'test-1', sections: [
    { heading: 'Figures', type: 'indicator', body: 'Test body', items: { count: 3, ratio: 0.123456, missing: null, words: ['a', 'b'] } },
    { heading: 'Limits', type: 'limitations', items: ['Test limit'] },
  ] }
  const report = { id: 7, title: 'Alpha report', scope: 'region', scope_id: 'alpha', content, created_at: '2004-01-05T10:00:00Z' }
  const job = (id: number, status: string, error: string | null = null) => ({ id, kind: 'test_job', params: {}, status, progress: 'step', result: null, error, worker: null, created_at: '2004-01-05T10:00:00Z', started_at: null, finished_at: null })
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`reads a stored report as a printed page, with what is missing said in words (${lang})`, async () => {
      fakeApi({ ...FULL, '/reports': [report], '/reports/7': report, '/jobs': [job(1, 'running'), job(2, 'failed', 'Test failure')] })
      window.print = vi.fn()
      const { container } = show(<Reports />, '/reports', lang)
      expect(await screen.findByText(fr ? 'Rôle analyste requis' : 'Analyst role required')).toBeInTheDocument()
      const row = await screen.findByRole('button', { name: /Alpha report/ })
      fireEvent.click(row)
      await screen.findByRole('article')
      const paper = container.querySelector('.paper')!
      expect(paper).toHaveTextContent('0.1235')
      expect(paper).toHaveTextContent(fr ? 'non disponible' : 'not available')
      expect(paper).toHaveTextContent('model test-1 · run run-test')
      fireEvent.click(within(paper as HTMLElement).getByRole('button'))
      expect(window.print).toHaveBeenCalled()
      fireEvent.click(row)
      expect(container.querySelector('.paper')).toBeNull()
      expect(await screen.findByText('Test failure')).toBeInTheDocument()
    })
    it(`composes a report on a flood area and reports a refusal (${lang})`, async () => {
      auth.set('test-token')
      const { '/reports': _reports, ...rest } = FULL // so that the API refuses the new report
      const calls = fakeApi({ ...rest, '/auth/me': analyst })
      show(<Reports />, '/reports', lang)
      fireEvent.click(await screen.findByRole('radio', { name: fr ? 'Zone d’étude inondation' : 'Flood study area' }))
      fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'second' } })
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Générer le rapport' : 'Generate report' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Not available')
      expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ scope: 'flood_area', scope_id: 'second' })
    })
  }
})

describe('Model lab', () => {
  const model = (id: string, maturity: string, m: object) => ({ id, name: `Model ${id}`, domain: 'flood', version: '1', maturity, task: 'test', algorithm: 'test', modalities: ['satellite'], features: [], training_datasets: ['d1'], metrics: m, artifact_path: null, run_id: null, limitations: [], created_at: '', updated_at: '' })
  const models = [
    model('a', 'experimental', { spatial_cv_pooled: { pr_auc: 0.4 } }), model('b', 'baseline', { xgboost_lags: { mae: 7.5 }, climatology: { mae: 9 } }),
    model('c', 'baseline', { s1: { iou_vs_optical: 0.81 } }), model('d', 'unavailable', {}),
  ]
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`states the key figure and the maturity of each model, against chance (${lang})`, async () => {
      fakeApi({ ...FULL, '/models': models, '/experiments': [] })
      const { container } = show(<ModelLab />, '/models', lang)
      await screen.findByRole('option', { name: /Model a/ })
      const card = () => container.querySelector('.ds-card')!
      expect(card()).toHaveTextContent('PR-AUC 0.400 (spatial CV)')
      for (const [id, text] of [['b', 'MAE 7.5 mm (clim. 9.0)'], ['c', 'IoU vs optical 0.81'], ['d', fr ? 'données étiquetées insuffisantes' : 'insufficient labelled data']]) {
        fireEvent.click(screen.getByRole('option', { name: new RegExp(`Model ${id}`) }))
        expect(card()).toHaveTextContent(text)
      }
      expect(await screen.findByText('fusion · early (XGBoost)')).toBeInTheDocument()
      expect(container.querySelector('#sec-fusion')).toHaveTextContent('0.0500') // the score of a random model
      expect(screen.getByText(fr ? 'Connexion requise' : 'Sign in required')).toBeInTheDocument()
    })
  }
  it('does not let a viewer start a job', async () => {
    auth.set('test-token')
    fakeApi({ ...FULL, '/models': [], '/auth/me': { ...analyst, role: 'viewer' } })
    show(<ModelLab />, '/models', 'fr')
    expect(await screen.findByText('Rôle analyste requis')).toBeInTheDocument()
  })
})

describe('Monitoring', () => {
  const system = { uptime_s: 7200, requests_total: 12345, server_errors_total: 2, mean_latency_ms: 4.5, jobs: { queued: 1 }, jobs_mode: 'worker', recent_failed_jobs: [{ id: 9, kind: 'test_job', error: 'Test failure', finished_at: '' }],
    data_freshness: [{ id: 'a', name: 'Old set', acquired_at: '2004-01-01T00:00:00Z', age_hours: 900, stale: true }, { id: 'b', name: 'New set', acquired_at: '2004-01-05T00:00:00Z', age_hours: 1, stale: false }], database: 'test', note: 'Test note' }
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`names what fails and what is stale, and keeps the audit log for admins (${lang})`, async () => {
      auth.set('test-token')
      fakeApi({ ...FULL, '/monitoring/system': system, '/health': { status: 'degraded', version: '1', env: 'test', data_mode: 'real', checks: { database: 'ok', cache: { ok: false, why: 'test' } } },
        '/auth/me': { ...analyst, role: 'admin' }, '/monitoring/audit': [{ at: '2004-01-05T10:00:00Z', actor: 'someone', action: 'login', target: 'self' }] })
      const { container } = show(<Monitoring />, '/monitoring', lang)
      expect(await screen.findByRole('heading', { level: 1, name: fr ? 'Service dégradé.' : 'Service degraded.' })).toBeInTheDocument()
      await waitFor(() => expect(container.querySelectorAll('.steps .ko')).toHaveLength(1))
      expect(container.querySelector('.steps .ko')).toHaveTextContent('cache')
      expect(screen.getByText('Old set').closest('tr')).toHaveTextContent(fr ? 'à rafraîchir' : 'stale')
      expect(screen.getByText('New set').closest('tr')).toHaveTextContent(fr ? 'à jour' : 'current')
      expect(screen.getByText(/#9 test_job/)).toBeInTheDocument()
      expect(await screen.findByText('someone')).toBeInTheDocument()
    })
  }
})

describe('Settings', () => {
  it('switches the language of the whole page and repeats the reason of a refused sign-in', async () => {
    fakeApi(FIXTURES)
    show(<Settings />, '/settings')
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'invented-for-test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not available')
    fireEvent.click(screen.getByRole('radio', { name: 'Français' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Compte, langue et données' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Se connecter' })).toBeInTheDocument()
  })
})

describe('Temporal and satellite', () => {
  it('changes region and window, and warns where the index is fragile', async () => {
    fakeApi(FULL)
    show(<Temporal />, '/temporal', 'fr')
    expect(await screen.findByText(/le SPI y est fragile/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'tout' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Béta' }))
    expect(window.location.search).toBe('?region=beta')
    await waitFor(() => expect(screen.queryByText(/le SPI y est fragile/)).toBeNull())
  })
  it('cross-fades the two chosen products and lists the acquisitions', async () => {
    const sets = (FULL['/datasets'] as any[]).map((d) => ({ ...d, name: `Sentinel-2 ${d.id}` }))
    fakeApi({ ...FULL, '/datasets': sets })
    show(<SatelliteExplorer />, '/satellite')
    fireEvent.change(await screen.findByRole('combobox', { name: /Left/ }), { target: { value: 'land.oasis.ndvi_slope' } })
    fireEvent.change(screen.getByRole('combobox', { name: /Right/ }), { target: { value: 'land.oasis.trend_class' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Cross-fade' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Cross-fade A/B' }), { target: { value: '0.25' } })
    await waitFor(() => expect(FakeMap.last!.getSource('rs-land.oasis.trend_class')).toBeDefined())
    expect(screen.getByRole('link', { name: 'Sentinel-2 d1' })).toHaveAttribute('href', '/data?dataset=d1')
  })
})

describe('Shell', () => {
  const shell = <Routes><Route element={<Shell />}><Route path="*" element={<p>Page</p>} /></Route></Routes>
  const insight = { type: 'indicator', domain: 'drought', title: 'Test finding', statement: 'Test statement', evidence: {}, source_datasets: [], caveat: 'Test caveat', severity: 'warning', region_id: null }
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`lists the notable indicators without calling them alerts (${lang})`, async () => {
      fakeApi({ ...FULL, '/insights': { generated_at: '', method: '', unavailable: [], insights: [insight, { ...insight, title: 'Quiet', severity: 'info' }] } })
      const { container } = show(shell, '/fire', lang)
      const bell = screen.getByRole('button', { name: fr ? 'Indicateurs notables' : 'Notable indicators' })
      await waitFor(() => expect(container.querySelector('.notif .dot')).not.toBeNull())
      fireEvent.click(bell)
      const pop = container.querySelector('.popover')!
      expect(pop).toHaveTextContent('Test finding'); expect(pop).not.toHaveTextContent('Quiet')
      expect(pop).toHaveTextContent(fr ? 'pas des alertes officielles' : 'not official alerts')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(container.querySelector('.popover')).toBeNull()
      fireEvent.click(bell)
      fireEvent.mouseDown(document.body)
      expect(container.querySelector('.popover')).toBeNull()
    })
  }
  it('moves through the search results with the arrows and says when nothing matches', async () => {
    fakeApi(FULL)
    show(shell)
    fireEvent.click(screen.getByRole('button', { name: /search/i }))
    const box = within(screen.getByRole('dialog')).getByRole('combobox')
    fireEvent.change(box, { target: { value: 'test' } })
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(3))
    const chosen = () => screen.getAllByRole('option').findIndex((o) => o.getAttribute('aria-selected') === 'true')
    fireEvent.keyDown(box, { key: 'ArrowDown' }); fireEvent.keyDown(box, { key: 'ArrowDown' }); fireEvent.keyDown(box, { key: 'ArrowUp' })
    expect(chosen()).toBe(1)
    fireEvent.change(box, { target: { value: 'zzzz' } })
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    fireEvent.change(box, { target: { value: 'greenness' } })
    fireEvent.click(await screen.findByRole('option', { name: /Test greenness/ }))
    expect(window.location.pathname + window.location.search).toBe('/map?layer=flood.demo.pre_ndvi')
  })
  it('marks demo data and a silent API in the bar, and shows who is signed in', async () => {
    auth.set('test-token')
    fakeApi({ ...FULL, '/auth/me': analyst, '/health': { status: 'ok', version: '1', env: 'test', data_mode: 'demo', checks: {} } })
    const first = show(shell)
    await waitFor(() => expect(first.container.querySelector('.status')).toHaveClass('demo'))
    const avatar = await screen.findByText('AN')
    fireEvent.click(avatar)
    expect(window.location.pathname).toBe('/settings')
    first.unmount()
    fakeApi({})
    const { container } = show(shell)
    await waitFor(() => expect(container.querySelector('.status')).toHaveClass('down'))
  })
})

describe('App', () => {
  it('opens the page of the address and says so when there is none', async () => {
    fakeApi(FULL)
    localStorage.setItem('tm.lang', 'en')
    window.history.replaceState(null, '', '/nowhere')
    const first = renderApp(<App />)
    expect(await screen.findByText('This page is not on the map.')).toBeInTheDocument()
    first.unmount()
    window.history.replaceState(null, '', '/settings')
    renderApp(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Account, language and data' }, { timeout: 5000 })).toBeInTheDocument()
  })
  it('loads every page ahead of a transition, and ignores an unknown address', async () => {
    const paths = ['/', '/map', '/flood', '/fire', '/drought', '/land', '/satellite', '/temporal', '/insights', '/data', '/models', '/reports', '/monitoring', '/settings', '/region/alpha']
    for (const p of paths) expect(await preloadPage(p), p).toHaveProperty('default')
    expect(await preloadPage('/nowhere')).toBeUndefined()
  }, 20_000)
})

describe('charts under the pointer', () => {
  it('LineChart reads the nearest point and writes a dash where there is none', () => {
    sized(100)
    const { container } = render(<LineChart x={['2001-01', '2001-02', '2001-03']} area yLabel="mm" annotations={[{ i: 0, label: 'first' }, { i: 2, label: 'last', align: 'right' }, { i: 1, label: 'gap' }]}
      series={[{ key: 'a', label: 'A', color: 'red', values: [1, null, 3] }, { key: 'b', label: 'B', color: 'blue', dashed: true, values: [2, 2.5, 4] }]} />)
    const zone = [...container.querySelectorAll('rect')].at(-1)!
    fireEvent.mouseMove(zone, { clientX: 52 })
    const tip = container.querySelector('.tooltip')!
    expect(tip).toHaveTextContent('2001-02'); expect(tip).toHaveTextContent('A—'); expect(tip).toHaveTextContent('B2.50')
    expect([...container.querySelectorAll('.annot')].map((a) => a.textContent)).toEqual(['first', 'last']) // no call-out on a gap
    fireEvent.mouseMove(zone, { clientX: 9999 })
    expect(container.querySelector('.tooltip')).toHaveTextContent('2001-03')
    fireEvent.mouseLeave(zone)
    expect(container.querySelector('.tooltip')).toBeNull()
  })
  it('LineChart breaks the line at a gap and stays empty without values', () => {
    const line = (values: (number | null)[]) => render(<LineChart x={['a', 'b', 'c', 'd']} series={[{ key: 'a', label: 'A', color: 'red', values }]} />).container.querySelector('path.series-line')!.getAttribute('d')!
    expect(line([1, 2, null, 4]).match(/M/g)).toHaveLength(2)
    expect(line([null, null, null, null])).toBe('')
  })
  it('bars and columns name what the pointer is on', () => {
    const { container } = render(<><ColumnBars data={[{ label: 'one', value: 3 }, { label: 'two', value: 6 }]} format={(v) => `${v} mm`} /><Bars err items={[{ label: 'x', value: 0.5, std: 0.1, color: 'red' }, { label: 'y', value: 0.2, color: 'red' }]} /></>)
    const column = container.querySelectorAll('svg > g:not(.axis)')[1]
    fireEvent.mouseEnter(column)
    expect(container.querySelector('.tooltip')).toHaveTextContent('twovalue 6 mm')
    fireEvent.mouseLeave(column)
    expect(container.querySelector('.tooltip')).toBeNull()
    const rows = screen.getAllByRole('listitem')
    fireEvent.mouseEnter(rows[0])
    expect(rows[1]).toHaveStyle({ opacity: 0.6 })
    fireEvent.mouseLeave(rows[0])
    expect(rows[1]).toHaveStyle({ opacity: 1 })
    expect(container.querySelectorAll('.mbar-err')).toHaveLength(1)
  })
  it('the reliability diagram counts the pixels of a point', () => {
    const { container } = render(<Calibration bins={[{ mean_predicted: 0.2, observed_frequency: 0.1, count: 12 }]} />)
    const dot = container.querySelector('circle')!
    fireEvent.mouseEnter(dot)
    expect(container.querySelector('.tooltip')).toHaveTextContent('pixels 12')
    fireEvent.mouseLeave(dot)
    expect(container.querySelector('.tooltip')).toBeNull()
  })
  it('sparklines need two values, break at gaps and carry the kind of evidence', () => {
    const { container, rerender } = render(<Sparkline values={[1, null]} />)
    expect(container.querySelector('svg')).toBeNull()
    rerender(<Sparkline values={[1, 2, null, 3]} origin="derived" />)
    expect(container.querySelector('path')!.getAttribute('d')!.match(/M/g)).toHaveLength(2)
    expect(container.querySelector('path')).toHaveAttribute('stroke-dasharray', '5 3')
    rerender(<Sparkline values={[2, 2]} origin="model" color="red" />)
    expect(container.querySelector('path')).toHaveAttribute('stroke-dasharray', '1.5 3')
    rerender(<ChartSparkline values={[1]} />)
    expect(container.querySelector('svg')).toBeNull()
    rerender(<ChartSparkline values={[1, null, 2]} />)
    expect(container.querySelector('path')!.getAttribute('d')).toMatch(/^M0\.0/)
  })
})

describe('stripes', () => {
  const months = Array.from({ length: 24 }, (_, i) => ({ month: `${2001 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, value: i === 3 ? null : i / 10 - 1, n: 12 }))
  const props = { series: months, current: '2001-06', playing: false, speed: 1 as const }
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`picks a month with the pointer and the keyboard, and reads it in words (${lang})`, () => {
      sized(240)
      const pick = vi.fn(), toggle = vi.fn(), speed = vi.fn()
      const { container } = show(<StripesTimeline {...props} onPick={pick} onToggle={toggle} onSpeed={speed} />, '/', lang)
      const strip = screen.getByRole('slider')
      fireEvent.click(strip, { clientX: 125 })
      for (const key of ['ArrowRight', 'ArrowLeft', 'PageUp', 'PageDown', 'a']) fireEvent.keyDown(strip, { key })
      expect(pick.mock.calls.map((c) => c[0])).toEqual(['2002-01', '2001-07', '2001-05', '2002-06', '2001-01'])
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Lecture' : 'Play' }))
      fireEvent.click(screen.getByRole('button', { name: fr ? '0,5×' : '0.5×' }))
      expect(toggle).toHaveBeenCalledOnce(); expect(speed).toHaveBeenCalledWith(0.5)
      fireEvent(strip, new MouseEvent('pointermove', { bubbles: true, clientX: 35 }))
      expect(container.querySelector('.stripes-read')).toHaveTextContent(`2001-04 · ${fr ? 'pas de donnée' : 'no data'} · 12`)
      fireEvent(strip, new MouseEvent('pointermove', { bubbles: true, clientX: 5 }))
      expect(container.querySelector('.stripes-read')).toHaveTextContent('−1.00')
    })
    it(`goes year by year, without playback, under reduced motion (${lang})`, () => {
      motion(true)
      const pick = vi.fn()
      show(<StripesTimeline {...props} onPick={pick} onToggle={vi.fn()} onSpeed={vi.fn()} />, '/', lang)
      expect(screen.queryByRole('button', { name: /Play|Lecture/ })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Année suivante' : 'Next year' }))
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Année précédente' : 'Previous year' }))
      expect(pick.mock.calls.map((c) => c[0])).toEqual(['2002-06', '2001-01'])
    })
  }
})

describe('GeoMap', () => {
  const collection = (props: object[]): any => ({ type: 'FeatureCollection', features: props.map((properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [-7, 31] } })) })
  const map = async (ui: ReactNode) => {
    fakeApi(FULL)
    const r = show(ui)
    await waitFor(() => expect(FakeMap.last!.getSource('graticule').data.features?.length).toBeGreaterThan(0))
    return r
  }
  it('marks a model estimate with dots and a derived value with hatching', async () => {
    const data = collection([{ region_id: 'alpha', v: 1 }])
    await map(<GeoMap basemap="night" pulse overlays={[{ id: 'm', data, kind: 'choropleth', property: 'v', origin: 'model', ramp: 'tanom' }, { id: 'd', data, kind: 'choropleth', property: 'v', origin: 'derived', ramp: 'heat' }, { id: 'o', data, kind: 'outline' }, { id: 'p', data, kind: 'points' }]} />)
    await waitFor(() => expect(FakeMap.last!.getLayer('ov-p-pulse')).toBeDefined())
    expect(FakeMap.last!.getLayer('ov-m-prov').paint['fill-pattern']).toBe('atlas-dots')
    expect(FakeMap.last!.getLayer('ov-d-prov').paint['fill-pattern']).toBe('atlas-hatch')
    expect(FakeMap.last!.getLayer('ov-o-prov')).toBeUndefined()
  })
  it('reads the position under the pointer and clears it when the pointer leaves', async () => {
    const { container } = await map(<GeoMap onClick={vi.fn()} />)
    act(() => FakeMap.last!.fire('mousemove', { point: { x: 1, y: 1 }, lngLat: { lng: -7.5, lat: 31.25 } }))
    expect(container.querySelector('.coord-readout')).toHaveTextContent('31.250°N · 7.500°W')
    act(() => FakeMap.last!.fire('mouseout'))
    expect(container.querySelector('.coord-readout')).toBeNull()
  })
  it('writes the degrees on the edges of a flat map only', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    const project = vi.spyOn(FakeMap.prototype, 'project').mockImplementation(((p: number[]) => ({ x: (p[0] + 18) * 45, y: (37 - p[1]) * 35 })) as any)
    const { container } = await map(<GeoMap padding={{ top: 10, bottom: 10, left: 700, right: 100 }} />)
    await waitFor(() => expect(container.querySelectorAll('.gt-x').length).toBeGreaterThan(2))
    expect([...container.querySelectorAll('.gt')].map((g) => g.textContent)).toEqual(expect.arrayContaining(['8°W', '30°N']))
    vi.spyOn(FakeMap.prototype, 'getPitch').mockReturnValue(50)
    act(() => FakeMap.last!.fire('move'))
    await waitFor(() => expect(container.querySelectorAll('.gt')).toHaveLength(0))
    expect(project).toHaveBeenCalled()
  })
  it('flies from view to view, but stays on the still view under reduced motion', async () => {
    const tour = [{ center: [-7, 31] as [number, number], zoom: 5 }, { center: [-6, 33] as [number, number], zoom: 7, still: true }]
    const ease = vi.spyOn(FakeMap.prototype, 'easeTo'), jump = vi.spyOn(FakeMap.prototype, 'jumpTo')
    const first = await map(<GeoMap tour={tour} terrain={1.5} />)
    await waitFor(() => expect(ease).toHaveBeenCalled(), { timeout: 3000 })
    expect((ease.mock.calls as any)[0][0]).toMatchObject({ zoom: 5 })
    expect(jump).not.toHaveBeenCalled()
    first.unmount(); ease.mockClear()
    motion(true)
    await map(<GeoMap tour={tour} pulse />)
    await waitFor(() => expect(jump).toHaveBeenCalledWith({ center: [-6, 33], zoom: 7 }))
    expect(ease).not.toHaveBeenCalled()
  })
  it('explains classes in words and a scale with its unit', () => {
    const palette: [number, string][] = [[0, '#000000'], [1, '#ffffff']]
    const { container, rerender } = render(<LegendScale palette={palette} vmin={0} vmax={1} discrete={{ 0: 'dry', 1: 'wet' }} />)
    expect(container).toHaveTextContent('drywet')
    rerender(<LegendScale palette={palette} vmin={0.25} vmax={150} units="m" />)
    expect(container.querySelector('.legend-scale')).toHaveTextContent('0.25m150')
  })
  it('uses the bounds of the study area', async () => {
    const fit = vi.spyOn(FakeMap.prototype, 'fitBounds')
    await map(<GeoMap bounds={[[BOX[0], BOX[1]], [BOX[2], BOX[3]]]} pitch={40} />)
    await waitFor(() => expect(fit).toHaveBeenCalled())
    expect((fit.mock.calls as any)[0][0]).toEqual([[-7, 30.5], [-6.5, 31]])
    expect((fit.mock.calls as any)[0][1]).toMatchObject({ pitch: 40, bearing: -12 })
  })
})

describe('small parts', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`an AI explanation is named as such and links to the data (${lang})`, () => {
      show(<AiNote dataLink="/data" meta="test">Text</AiNote>, '/', lang)
      expect(screen.getByText(fr ? 'Explication IA' : 'AI explanation')).toBeInTheDocument()
      expect(screen.getByRole('link')).toHaveAttribute('href', '/data')
    })
    it(`the photo curtain says which date is on each side (${lang})`, () => {
      vi.useFakeTimers()
      const { container } = show(<HazardPhoto hz="flood">Title</HazardPhoto>, '/', lang)
      container.querySelectorAll('img').forEach((i) => fireEvent.load(i))
      act(() => { vi.advanceTimersByTime(500) })
      const slider = screen.getByRole('slider')
      expect(slider).toHaveValue('34')
      fireEvent.change(slider, { target: { value: '60' } })
      expect(slider.getAttribute('aria-valuetext')).toMatch(fr ? /^60 % du 30 août 2024/ : /^60% from 30 Aug 2024/)
      expect(container.querySelector('.ph-photo')).toHaveClass('held')
    })
    it(`an error says what could not be loaded and can be tried again (${lang})`, () => {
      const retry = vi.fn()
      const { rerender } = show(<Async q={{ isLoading: false, error: new ApiError(500, 'internal', 'Internal error'), refetch: retry }} what="X">{() => null}</Async>, '/', lang)
      expect(screen.getByRole('alert')).toHaveTextContent(fr ? 'Impossible de charger X' : 'Could not load X')
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Réessayer' : 'Try again' }))
      expect(retry).toHaveBeenCalled()
      rerender(<></>)
      show(<ErrorState error={new ApiError(0, 'network', 'x')} />, '/', lang)
      expect(screen.getByRole('alert')).toHaveTextContent(fr ? 'Le serveur ne répond pas.' : 'The server is not answering.')
    })
  }
  it('the API client hides network and server details, and forgets a refused token', async () => {
    auth.set('old-token')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 401, statusText: 'Unauthorized' })))
    await expect(api('/x')).rejects.toMatchObject({ status: 401, code: 'http_401', message: 'Unauthorized' })
    expect(auth.token).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('socket detail') }))
    await expect(api('/x')).rejects.toMatchObject({ status: 0, code: 'network', message: 'The API is unreachable. Is the backend running?' })
  })
})
