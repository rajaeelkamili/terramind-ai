// Pages that had no test: Overview, Drought, Land, Insights, Model lab. Every value is invented (see helpers/app.tsx).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Drought from '../src/features/drought/Drought'
import Insights from '../src/features/insights/Insights'
import Land from '../src/features/land/Land'
import ModelLab from '../src/features/models/ModelLab'
import Overview from '../src/features/overview/Overview'
import { auth } from '../src/services/api'
import { FIXTURES, fakeApi, newClient, renderApp } from './helpers/app'
import { stubCanvas } from './helpers/fakeMap'

vi.mock('maplibre-gl', async () => (await import('./helpers/fakeMap')).fakeMaplibre())

const page = (ui: ReactNode) => renderApp(<BrowserRouter><Routes><Route path="*" element={ui} /></Routes></BrowserRouter>, newClient())
const analyst = { id: 1, email: 'analyst@example.test', full_name: 'Test Analyst', role: 'analyst', is_active: true }

beforeEach(() => { localStorage.clear(); auth.set(null); stubCanvas(); window.scrollTo = vi.fn() as any; window.history.replaceState(null, '', '/') })
afterEach(() => vi.unstubAllGlobals())

// Beta is made severely dry, Alpha stays near normal
const base = FIXTURES['/drought/summary'] as any
const alpha = base.regions.alpha
const dryBeta = { ...alpha, spi3: { value: -1.6, month: '2001-03', class: 'severely dry' } }
const DRY = { ...FIXTURES, '/drought/summary': { ...base, regions: { alpha, beta: dryBeta } }, '/drought/regions/beta': dryBeta }

describe('Overview', () => {
  it('names the driest region and counts the regions in deficit and the hotspots', async () => {
    fakeApi(DRY)
    page(<Overview />)
    expect(await screen.findByText(/B[ée]ta is the driest region/)).toBeInTheDocument()
    expect(document.body.textContent).toMatch(/1\/2 regions in deficit/)
    expect(document.body.textContent).toMatch(/1 hotspots seen from space/)
    // the page says what it is not
    expect(screen.getByText(/Nothing here is an official warning/)).toBeInTheDocument()
  })
})

describe('Drought', () => {
  it('ranks the regions from driest to wettest', async () => {
    fakeApi(DRY)
    page(<Drought />)
    const lead = await screen.findByText(/shows the lowest SPI-3/)
    expect(lead.textContent).toMatch(/B[ée]ta shows the lowest SPI-3: -1\.60|B[ée]ta shows the lowest SPI-3: −1\.60/)
    const table = lead.closest('section') ?? document.body
    const rows = within(table as HTMLElement).getAllByRole('row').slice(1).map((r) => r.textContent ?? '')
    expect(rows[0]).toMatch(/B[ée]ta/)
    expect(rows[1]).toMatch(/Alpha/)
  })
})

describe('Land', () => {
  it('says how to produce the analysis when there is none', async () => {
    fakeApi(FIXTURES)
    page(<Land />)
    expect(await screen.findByText('No land-degradation analyses yet')).toBeInTheDocument()
    expect(screen.getByText(/python -m ai_engine.analyses land/)).toBeInTheDocument()
  })
})

describe('Insights', () => {
  const insight = (domain: string, title: string, severity: string) => ({
    type: 'indicator', domain, title, statement: `${title} statement`, evidence: { test: 1 }, source_datasets: ['test'], caveat: `${title} caveat`, severity, region_id: null,
  })
  it('shows each finding with its caveat, flags the ones beyond a threshold, lists what is unavailable and filters by domain', async () => {
    fakeApi({ ...FIXTURES, '/insights': { generated_at: '2001-03-01', method: 'test', unavailable: ['No test forecast'],
      insights: [insight('drought', 'Dry finding', 'warning'), insight('fire', 'Fire finding', 'info')] } })
    page(<Insights />)
    expect(await screen.findByText('Dry finding')).toBeInTheDocument()
    expect(screen.getByText('Fire finding')).toBeInTheDocument()
    expect(screen.getByText(/Dry finding caveat/)).toBeInTheDocument()
    expect(screen.getAllByText('beyond threshold')).toHaveLength(1)
    expect(screen.getByText('No test forecast')).toBeInTheDocument()

    const fire = screen.getAllByRole('radio').find((b) => /fire/i.test(b.textContent ?? b.getAttribute('aria-label') ?? ''))
      ?? screen.getAllByRole('button').find((b) => /^fire/i.test(b.textContent ?? ''))
    expect(fire).toBeDefined()
    fireEvent.click(fire!)
    await waitFor(() => expect(screen.queryByText('Dry finding')).not.toBeInTheDocument())
    expect(screen.getByText('Fire finding')).toBeInTheDocument()
  })
})

describe('Model lab', () => {
  const model = (id: string, maturity: string) => ({
    id, name: `Model ${id}`, domain: 'flood', version: '1', maturity, task: 'test', algorithm: 'test-algo', modalities: ['test'], features: [], training_datasets: [],
    metrics: { test_score: 0.5 }, artifact_path: null, run_id: `run-${id}`, limitations: [`Limit of ${id}`], created_at: '2001-03-01', updated_at: '2001-03-01',
  })
  const run = { run_id: 'run-x', experiment: 'test-exp', name: 'test-run', status: 'FINISHED', params: {}, metrics: { score: 0.12345, note: 'text' }, tags: {}, started_at: '2001-03-01', finished_at: '2001-03-01' }

  it('opens the experimental model first, shows its limits and the recorded runs, and submits a job', async () => {
    auth.set('test-token')
    const calls = fakeApi({ ...FIXTURES, '/auth/me': analyst, '/models': [model('a', 'unavailable'), model('b', 'experimental')], '/experiments': [run],
      '/jobs/kinds': [{ kind: 'test_job', description: 'test' }], 'POST /jobs': { id: 1, kind: 'test_job', status: 'queued' } })
    page(<ModelLab />)
    expect(await screen.findByRole('heading', { name: 'Model b' })).toBeInTheDocument()
    expect(screen.getByText('Limit of b')).toBeInTheDocument()
    // only numbers are shown as headline metrics, with three decimals
    expect(await screen.findByText('score=0.123')).toBeInTheDocument()

    const submit = await screen.findByRole('button', { name: /Submit job/ })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/jobs')?.body).toEqual({ kind: 'test_job', params: {} }))
  })
})
