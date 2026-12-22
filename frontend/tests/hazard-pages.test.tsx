// The hazard pages once every analysis has run: chapters, map clicks, choices and both languages.
// All values are invented for the tests (see helpers/full.ts).
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Drought from '../src/features/drought/Drought'
import Fire from '../src/features/fire/Fire'
import Flood from '../src/features/flood/Flood'
import Land from '../src/features/land/Land'
import Overview from '../src/features/overview/Overview'
import Region from '../src/features/region/Region'
import RiskMap from '../src/features/riskmap/RiskMap'
import { auth } from '../src/services/api'
import { fakeApi, renderApp } from './helpers/app'
import { FakeMap, stubCanvas } from './helpers/fakeMap'
import { FULL, analyst, area } from './helpers/full'

vi.mock('maplibre-gl', async () => (await import('./helpers/fakeMap')).fakeMaplibre())

type Lang = 'en' | 'fr'
const LANGS: Lang[] = ['en', 'fr']
const open = (ui: ReactNode, url: string, lang: Lang = 'en') => {
  localStorage.setItem('tm.lang', lang)
  window.history.replaceState(null, '', url)
  return renderApp(<BrowserRouter>{ui}</BrowserRouter>)
}
const chapter = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`#ch-${id}`)!
const query = () => new URLSearchParams(window.location.search)
const at = { point: { x: 1, y: 1 }, lngLat: { lng: -6.7, lat: 30.7 } }
/** The map answers a click or a pointer move with this feature. */
const hit = (layer: string, properties: object, ev: 'click' | 'mousemove' = 'click') => {
  FakeMap.last!.hits = [{ layer: { id: layer }, properties }]
  act(() => FakeMap.last!.fire(ev, at))
}
const drawn = (id: string) => waitFor(() => expect(FakeMap.last!.getSource(id)).toBeDefined())
const without = (...keys: string[]) => Object.fromEntries(Object.entries(FULL).filter(([k]) => !keys.includes(k)))

beforeEach(() => {
  localStorage.clear(); auth.set(null); stubCanvas()
  window.scrollTo = vi.fn() as any
  Element.prototype.scrollIntoView = vi.fn()
  ;(globalThis as any).CSS ??= {}
  ;(globalThis as any).CSS.escape ??= (s: string) => s
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Flood with a trained model', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`keeps what was observed apart from what the model says of a clicked pixel (${lang})`, async () => {
      const calls = fakeApi(FULL)
      const { container } = open(<Flood />, '/flood?chapter=model', lang)
      await drawn('rs-flood.demo.susceptibility')
      act(() => FakeMap.last!.fire('click', at))
      await screen.findByText('0.654')
      expect(calls.at(-1)!.path).toBe('/flood/demo/inspect?lon=-6.7&lat=30.7')
      const model = chapter(container, 'model')
      expect(within(model).getByText(fr ? 'pas de donnée (nuage / lacune)' : 'no data (cloud / gap)')).toBeInTheDocument()
      expect(within(model).getByText('+1.50')).toBeInTheDocument()
      expect(within(model).getByText('-0.75')).toBeInTheDocument()
      expect(model).toHaveTextContent(fr ? 'Entrées manquantes à ce pixel : f_ndvi' : 'Missing inputs at this pixel: f_ndvi')
      expect(await within(model).findByText('0.412')).toBeInTheDocument() // the best fusion
      fireEvent.click(within(model).getByRole('checkbox'))
      await drawn('rs-flood.demo.flood_label') // the observation is laid over the estimate only on request
    })
    it(`scores every combination, says which way is better and shows the loss with larger blocks (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Flood />, '/flood', lang)
      await screen.findByText(fr ? 'Plus haut = meilleur.' : 'Higher is better.')
      const exp = within(chapter(container, 'experiments'))
      expect(exp.getAllByText('0.310')).toHaveLength(1)
      expect(exp.getByText('-0.125')).toBeInTheDocument()
      fireEvent.click(exp.getByRole('radio', { name: 'BRIER' }))
      expect(exp.getByText(fr ? 'Plus bas = meilleur.' : 'Lower is better.')).toBeInTheDocument()
      fireEvent.mouseEnter(container.querySelectorAll('svg[aria-label="Reliability diagram"] circle')[1])
      expect(chapter(container, 'experiments').querySelector('.calib .tooltip')).toHaveTextContent('observed 0.600')
      expect(within(chapter(container, 'explain')).getByText('75%')).toBeInTheDocument()
      const data = chapter(container, 'data')
      expect(data).toHaveTextContent('Test failure')
      expect(data).toHaveTextContent('Test reference')
      expect(data).toHaveTextContent('Test limitation')
    })
  }

  it('shows the chosen observation and changes study area', async () => {
    fakeApi(FULL)
    open(<Flood />, '/flood')
    fireEvent.click(await screen.findByRole('radio', { name: /Test greenness/ }))
    await drawn('rs-flood.demo.pre_ndvi')
    expect(query().get('layer')).toBe('flood.demo.pre_ndvi')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'second' } })
    expect(await screen.findByRole('heading', { level: 1, name: 'Second basin' })).toBeInTheDocument()
    expect(query().get('area')).toBe('second')
  })
  it('says when the click is outside the area, and when the pixel cannot be read', async () => {
    const routes: Record<string, unknown> = { ...FULL, '/flood/demo/inspect': { inside: false } }
    fakeApi(routes)
    open(<Flood />, '/flood?chapter=model')
    await drawn('rs-flood.demo.susceptibility')
    act(() => FakeMap.last!.fire('click', at))
    expect(await screen.findByText('Outside the study area')).toBeInTheDocument()
    delete routes['/flood/demo/inspect']
    act(() => FakeMap.last!.fire('click', at))
    expect(await screen.findByText(/the pixel/)).toBeInTheDocument()
  })
  it('offers the experiment to analysts only when no model exists', async () => {
    const routes = { ...FULL, '/flood/areas': [{ ...area, key: 'second', has_model: false }], 'POST /jobs': { id: 1 }, '/auth/me': analyst }
    const calls = fakeApi(routes)
    open(<Flood />, '/flood')
    expect((await screen.findAllByText('Sign in as an analyst (Settings) to start jobs.')).length).toBe(3)
    act(() => auth.set('test-token'))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Run experiment' }))[0])
    expect(await screen.findByRole('button', { name: /Job queued/ })).toBeDisabled()
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ kind: 'flood_experiment', params: { area: 'second' } })
  })
  it('says how to begin when no area has been ingested, or that the areas cannot be read', async () => {
    fakeApi({ ...FULL, '/flood/areas': [] })
    const first = open(<Flood />, '/flood')
    expect(await screen.findByText('No flood study area ingested')).toBeInTheDocument()
    first.unmount()
    fakeApi(without('/flood/areas'))
    open(<Flood />, '/flood', 'fr')
    expect(await screen.findByText(/les zones d’étude/)).toBeInTheDocument()
  })
})

describe('Drought with its series', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`opens the history of the region picked in the table (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Drought />, '/drought', lang)
      const row = (await screen.findAllByRole('row')).find((r) => r.textContent!.includes('-1.52'))!
      expect(within(row).getByText(fr ? 'aride' : 'arid')).toBeInTheDocument()
      fireEvent.mouseEnter(row); fireEvent.mouseLeave(row); fireEvent.focus(row); fireEvent.blur(row)
      fireEvent.keyDown(row, { key: 'Enter' })
      expect(query().get('region')).toBe('alpha')
      const time = within(chapter(container, 'time'))
      expect(await time.findByRole('img', { name: 'SPI-3, SPI-12 over time' })).toBeInTheDocument()
      fireEvent.click(time.getByRole('button', { name: fr ? 'Revenir au national' : 'Back to national' }))
      expect(query().get('region')).toBeNull()
      expect(within(chapter(container, 'now')).getByText('1 / 2')).toBeInTheDocument()
      expect(chapter(container, 'method')).toHaveTextContent('Test drought limit')
    })
    it(`reads one cell of the region by month table, and says when it is empty (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Drought />, '/drought', lang)
      await waitFor(() => expect(container.querySelectorAll('.hm-cell').length).toBe(72))
      const cells = container.querySelectorAll('.hm-cell')
      fireEvent.mouseEnter(cells[0])
      expect(container.querySelector('.hm-read')).toHaveTextContent('2001-01 · SPI3 -2.00')
      fireEvent.mouseEnter(cells[5])
      expect(container.querySelector('.hm-read')).toHaveTextContent(fr ? 'pas de valeur' : 'no value')
      fireEvent.mouseLeave(container.querySelector('.hm')!)
      expect(container.querySelector('.hm-read')).not.toHaveTextContent('2001')
      fireEvent.click(container.querySelector('.hm-row .nm')!)
      expect(query().get('region')).toBe('alpha')
    })
    it(`compares the forecast methods, best first (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Drought />, '/drought', lang)
      await screen.findByText('Test forecast task')
      const outlook = chapter(container, 'outlook')
      expect([...outlook.querySelectorAll('[role=listitem]')].map((r) => r.textContent!.slice(0, 8))).toEqual(['method A', 'method B'])
      await waitFor(() => expect(outlook).toHaveTextContent('12.5'))
      expect(outlook.querySelector('.prov-model')).not.toBeNull()
    })
  }
  it('follows the month picked on the stripes, the indicator and the region under the pointer', async () => {
    fakeApi(FULL)
    const { container } = open(<Drought />, '/drought')
    const strip = await screen.findByRole('slider', { name: /National SPI-12 stripes/ })
    await waitFor(() => expect(container.querySelector('.map-stamp')).toHaveTextContent('200312'))
    fireEvent.keyDown(strip, { key: 'PageDown' })
    await waitFor(() => expect(container.querySelector('.map-stamp')).toHaveTextContent('200212'))
    expect(query().get('month')).toBe('2002-12')
    hit('ov-regions-fill', { region_id: 'alpha', value: -1.52 }, 'mousemove')
    expect(container.querySelector('.map-tip')).toHaveTextContent('SPI-3 · 2002-12 -1.52')
    hit('ov-regions-fill', { region_id: 'beta', value: null })
    expect(query().get('region')).toBe('beta')
    fireEvent.click(screen.getAllByRole('radio', { name: 'SPI-12' })[0])
    expect(query().get('indicator')).toBe('spi12')
  })
})

describe('Fire with its detections', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`ranks regions by fire weather and draws the daily history of the one picked (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Fire />, '/fire', lang)
      const rows = (await screen.findAllByRole('row')).slice(1)
      expect(rows.map((r) => r.children[2].textContent)).toEqual(['91', '35'])
      fireEvent.mouseEnter(rows[0]); fireEvent.mouseLeave(rows[0]); fireEvent.focus(rows[0]); fireEvent.blur(rows[0])
      fireEvent.click(rows[0])
      expect(query().get('region')).toBe('beta')
      const history = chapter(container, 'history')
      await waitFor(() => expect(history).toHaveTextContent(`2001-01-01 → 2003-12-31 · 1000 ${fr ? 'jours' : 'days'}`))
      fireEvent.keyDown(rows[1], { key: 'Enter' })
      expect(query().get('region')).toBe('alpha')
      expect(chapter(container, 'method')).toHaveTextContent('Test reason')
    })
    it(`shows the raw attributes of a clicked dot, and counts dots per hexagon (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Fire />, '/fire', lang)
      await drawn('ov-firms')
      hit('ov-firms-pts', { region_id: 'alpha', acq_date: '2004-01-03', frp: 7.5 })
      const now = chapter(container, 'now')
      expect(now).toHaveTextContent('acq_date2004-01-03')
      expect(now).not.toHaveTextContent('region_id')
      hit('ov-firms-pts', { acq_date: '2004-01-03', frp: 7.5 }, 'mousemove')
      expect(container.querySelector('.map-tip')).toHaveTextContent('FRP 7.5 MW')

      fireEvent.click(screen.getByRole('radio', { name: fr ? 'Colonnes 3D' : '3D columns' }))
      await drawn('ov-hex')
      const counts = FakeMap.last!.getSource('ov-hex').data.features.map((f: any) => f.properties.count)
      expect(counts.reduce((a: number, b: number) => a + b, 0)).toBe(3)
      hit('ov-hex-col', { count: 2, frp_max: 7.5 }, 'mousemove')
      expect(container.querySelector('.map-tip')).toHaveTextContent(fr ? '2 détections' : '2 detections')
    })
  }
  it('colours the regions in the weather chapter and opens the one clicked', async () => {
    fakeApi(FULL)
    const { container } = open(<Fire />, '/fire?chapter=where')
    await waitFor(() => expect(FakeMap.last!.getSource('ov-regions')?.data.features[1].properties.pct).toBe(91))
    hit('ov-regions-fill', { region_id: 'beta', pct: 91 }, 'mousemove')
    expect(container.querySelector('.map-tip')).toHaveTextContent('HDW percentile 91')
    hit('ov-regions-fill', { region_id: 'beta' })
    expect(query().get('region')).toBe('beta')
  })
  it('keeps the weather when only the detections are missing', async () => {
    fakeApi(without('/fire/detections'))
    open(<Fire />, '/fire', 'fr')
    expect(await screen.findByText('Météo du feu par région')).toBeInTheDocument()
    expect((await screen.findAllByText(/FIRMS/)).length).toBeGreaterThan(1)
    expect(FakeMap.last!.getSource('ov-firms')).toBeUndefined()
  })
})

describe('Land with an analysis', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`shows the place first, then the chosen change layer (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Land />, '/land', lang)
      expect(await screen.findByRole('heading', { level: 2, name: 'Test oasis' })).toBeInTheDocument()
      expect(FakeMap.last!.getSource('rs-land.oasis.ndvi_slope')).toBeUndefined()
      fireEvent.click(screen.getByRole('button', { name: new RegExp(fr ? 'Ce qui a changé' : 'What changed') }))
      await drawn('rs-land.oasis.ndvi_slope')
      fireEvent.click(screen.getByRole('radio', { name: 'trend' }))
      await drawn('rs-land.oasis.trend_class')
      await waitFor(() => expect(FakeMap.last!.getSource('rs-land.oasis.ndvi_slope')).toBeUndefined())
      const change = chapter(container, 'change')
      expect(change).toHaveTextContent('Test caveat')
      expect(change).toHaveTextContent(fr ? 'signal de dépistage, pas un diagnostic' : 'screening signal, not a diagnosis')
      const vci = [...chapter(container, 'years').querySelectorAll('[role=listitem]')].map((r) => r.textContent)
      expect(vci).toEqual(['200140', '200260', '2003—']) // a missing year is a dash, not zero
    })
  }
})

describe('Region page', () => {
  const page = (url: string, lang: Lang = 'en') => {
    localStorage.setItem('tm.lang', lang)
    window.history.replaceState(null, '', url)
    return renderApp(<BrowserRouter><Routes><Route path="/region/:id" element={<Region />} /></Routes></BrowserRouter>)
  }
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`ranks the region per hazard, never as one score, and links its studies (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = page('/region/alpha?chapter=studies', lang)
      await drawn('ov-study-demo')
      await drawn('ov-study-oasis')
      const ranks = [...chapter(container, 'compare').querySelectorAll('tbody tr')].map((r) => r.lastElementChild!.textContent)
      expect(ranks).toEqual(fr ? ['1re / 2', '1re / 2', '2e / 2'] : ['1st / 2', '1st / 2', '2nd / 2'])
      expect(chapter(container, 'studies')).toHaveTextContent('Test basin — 2001-03-01')
      expect(chapter(container, 'studies')).toHaveTextContent('Test oasis — 2001–2003')
      expect(await within(chapter(container, 'water')).findByText(fr ? 'aride' : 'arid')).toBeInTheDocument()
      hit('ov-study-demo-fill', { key: 'demo', name: 'Test basin' }, 'mousemove')
      expect(container.querySelector('.map-tip')).toHaveTextContent('Test basin')
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'beta' } })
      await waitFor(() => expect(window.location.pathname).toBe('/region/beta'))
      expect(chapter(container, 'studies')).toHaveTextContent(fr ? 'Aucune étude inondation ni sols' : 'No flood or land study covers')
    })
    it(`draws only its own detections (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = page('/region/alpha?chapter=fire', lang)
      await drawn('ov-firms')
      expect(FakeMap.last!.getSource('ov-firms').data.features).toHaveLength(2)
      hit('ov-firms-pts', { acq_date: '2004-01-03', frp: 7.5 }, 'mousemove')
      expect(container.querySelector('.map-tip')).toHaveTextContent('2004-01-03FRP 7.5 MW')
      hit('ov-regions-fill', { region_id: 'beta', spi3: 0.75 }, 'mousemove')
      expect(container.querySelector('.map-tip')).toHaveTextContent(fr ? 'Cliquer pour ouvrir sa fiche' : 'Click to open its page')
    })
    it(`offers the known regions when the address names another (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = page('/region/atlantis', lang)
      expect(await screen.findByText(fr ? 'Cette région n’est pas sur la carte.' : 'This region is not on the map.')).toBeInTheDocument()
      expect([...container.querySelectorAll('.region-list a')].map((a) => a.getAttribute('href'))).toEqual(['/region/alpha', '/region/beta'])
    })
  }
})

describe('Overview with every analysis', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`draws the evidence of each chapter (${lang})`, async () => {
      fakeApi(FULL)
      for (const [id, source, caption] of [
        ['drought', 'ov-regions', 'SPI-3'], ['fire', 'ov-firms', 'HDW'], ['flood', 'rs-flood.demo.flood_label', 'Test water'],
        ['land', 'rs-land.oasis.trend_class', 'Oasis — trend'], ['record', 'ov-regions', 'SPI-12'],
      ] as const) {
        const { container, unmount } = open(<Overview />, `/?chapter=${id}`, lang)
        await drawn(source)
        await waitFor(() => expect(container.querySelector('.stage-caption')).toHaveTextContent(caption))
        unmount()
      }
    })
    it(`opens a region's card from the ranking and closes it (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<Overview />, '/', lang)
      await waitFor(() => expect(container.querySelectorAll('.dots-rank button')).toHaveLength(2))
      const first = container.querySelector('.dots-rank button')!
      fireEvent.mouseEnter(first)
      expect(query().get('region')).toBeNull() // pointing is only a preview
      fireEvent.click(first)
      expect(query().get('region')).toBe('alpha')
      const card = screen.getByRole('dialog')
      expect(card).toHaveTextContent('-1.52 test class')
      fireEvent.click(within(card).getByRole('button', { name: fr ? 'Fermer' : 'Close' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      hit('ov-regions-fill', { region_id: 'beta', v: 0.75 }, 'mousemove')
      expect(container.querySelector('.map-tip')).toHaveTextContent('SPI-3 0.75')
      hit('ov-regions-fill', { region_id: 'beta' })
      expect(query().get('region')).toBe('beta')
      const doors = [...container.querySelectorAll('.doors a')].map((a) => a.textContent)
      expect(doors[0]).toContain('1/2'); expect(doors[1]).toContain('3'); expect(doors[3]).toContain('13')
      expect(await within(chapter(container, 'flood')).findByText('0.412')).toBeInTheDocument()
      expect([...chapter(container, 'record').querySelectorAll('tbody a')].map((a) => a.textContent)).toEqual(['First set', 'Second set']) // observed first
    })
  }
  it('keeps every figure blank when nothing has been ingested', async () => {
    fakeApi({})
    const { container } = open(<Overview />, '/')
    expect(await screen.findByText('No flood case study ingested.')).toBeInTheDocument()
    await waitFor(() => expect(container.querySelector('.doors')!.textContent!.match(/—/g)!.length).toBeGreaterThanOrEqual(4))
    expect(screen.getByText('Rain, region by region')).toBeInTheDocument()
  })
})

describe('Layer map in use', () => {
  for (const lang of LANGS) {
    const fr = lang === 'fr'
    it(`reads the values under a click, and says when there is none (${lang})`, async () => {
      fakeApi({ ...FULL, '/regions/at': { region: { id: 'alpha', name: 'Alpha' } }, '/maps/layers/flood.demo.pre_ndvi/value': { value: 0.4321 } })
      const { container } = open(<RiskMap />, '/map?layers=flood.demo.pre_ndvi,flood.demo.flood_label,drought.spi3', lang)
      await drawn('rs-flood.demo.pre_ndvi')
      await waitFor(() => expect(FakeMap.last!.getSource('ov-regions').data.features[0].properties.value).toBe(-1.52))
      act(() => FakeMap.last!.fire('click', at))
      expect(await screen.findByText('0.432 u')).toBeInTheDocument()
      const right = container.querySelector<HTMLElement>('.lm-right')!
      expect(right).toHaveTextContent(fr ? 'pas de donnée' : 'no data')
      expect(right).toHaveTextContent('30.7000, -6.7000')
      expect(right).toHaveTextContent('Alpha')
      fireEvent.click(within(right).getByRole('button', { name: fr ? 'Effacer' : 'Clear' }))
      expect(right).not.toHaveTextContent('30.7000')
    })
    it(`compares two rasters and leaves the comparison (${lang})`, async () => {
      fakeApi(FULL)
      open(<RiskMap />, '/map', lang)
      await screen.findByRole('checkbox', { name: /Test greenness/ })
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Comparer A / B' : 'Compare A / B' }))
      expect(query().get('compare')).toBe('flood.demo.flood_label,flood.demo.pre_ndvi')
      await drawn('rs-flood.demo.pre_ndvi')
      fireEvent.change(screen.getByRole('slider', { name: fr ? 'Fondu A/B' : 'Cross-fade A/B' }), { target: { value: '0.8' } })
      fireEvent.change(screen.getByRole('combobox', { name: 'B' }), { target: { value: 'land.oasis.ndvi_slope' } })
      fireEvent.change(screen.getByRole('combobox', { name: 'A' }), { target: { value: 'land.oasis.trend_class' } })
      expect(query().get('compare')).toBe('land.oasis.trend_class,land.oasis.ndvi_slope')
      fireEvent.click(screen.getByRole('button', { name: fr ? 'Quitter la comparaison' : 'Exit comparison' }))
      expect(query().get('compare')).toBeNull()
    })
    it(`lists the detections newest first and turns their layer on (${lang})`, async () => {
      fakeApi(FULL)
      const { container } = open(<RiskMap />, '/map?layers=', lang)
      await waitFor(() => expect(container.querySelectorAll('.feed li')).toHaveLength(3))
      const feed = [...container.querySelectorAll('.feed li')].map((l) => l.textContent!)
      expect(feed[0]).toContain('04/01 23:45'); expect(feed[0]).toContain(fr ? 'nuit' : 'night')
      expect(feed[1]).toContain('33.00, -5.00'); expect(feed[1]).not.toContain('MW')
      expect(container.querySelector('.cmd-feed')).toHaveTextContent(fr ? 'pas un flux en direct' : 'not a live stream')
      fireEvent.click(container.querySelector('.feed button')!)
      expect(query().get('layers')).toBe('fire.firms')
    })
  }
  it('moves through the months and writes the address once, on release', async () => {
    fakeApi(FULL)
    const { container } = open(<RiskMap />, '/map?layers=drought.spi3&month=1950-01')
    const slider = await screen.findByRole('slider', { name: 'Month' })
    await waitFor(() => expect(slider).toHaveValue('35')) // a month outside the record opens the latest one
    fireEvent.change(slider, { target: { value: '3' } })
    await waitFor(() => expect(container.querySelector('.lm-time')).toHaveTextContent('2001-04'))
    expect(query().get('month')).toBe('1950-01')
    fireEvent.pointerUp(slider)
    expect(query().get('month')).toBe('2001-04')
    fireEvent.click(screen.getByRole('radio', { name: 'T anom.' }))
    expect(container.querySelector('.lm-right')).toHaveTextContent('Temperature anomaly (°C)')
    fireEvent.change(screen.getByRole('slider', { name: 'Opacity of Test SPI' }), { target: { value: '0.3' } })
    await waitFor(() => expect(screen.getByRole('slider', { name: 'Opacity of Test SPI' })).toHaveValue('0.3'))
  })
  it('turns its sheets into drawers on a phone', async () => {
    const width = window.innerWidth
    window.innerWidth = 400
    try {
      fakeApi(FULL)
      const { container } = open(<RiskMap />, '/map')
      const left = container.querySelector('.lm-left')!
      fireEvent.click(await screen.findByRole('button', { name: 'Layers' }))
      expect(left).toHaveClass('open')
      fireEvent.click(within(left as HTMLElement).getByRole('button', { name: 'Close' }))
      expect(left).not.toHaveClass('open')
      act(() => FakeMap.last!.fire('click', at))
      await waitFor(() => expect(container.querySelector('.lm-right')).toHaveClass('open')) // a click opens the reading
      expect(container.querySelector('.lm-right')).toHaveTextContent('outside regions')
    } finally { window.innerWidth = width }
  })
  it('says when the layers or the detections cannot be read', async () => {
    fakeApi(without('/maps/layers', '/fire/detections'))
    open(<RiskMap />, '/map')
    expect(await screen.findByText('Layer registry unavailable.')).toBeInTheDocument()
    expect(await screen.findByText('Detections unavailable.')).toBeInTheDocument()
  })
})

