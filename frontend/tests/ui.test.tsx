import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Bars, LineChart } from '../src/charts/charts'
import { ProvenanceTag } from '../src/components/kit'
import { Async, fmt, prettyRegion } from '../src/components/ui'
import { ApiError } from '../src/services/api'

describe('formatting', () => {
  it('renders missing values as an em dash, never as zero', () => {
    expect(fmt(null)).toBe('—')
    expect(fmt(undefined)).toBe('—')
    expect(fmt(Number.NaN)).toBe('—')
    expect(fmt(0.12345, 2)).toBe('0.12')
  })
  it('prettifies region ids', () => {
    expect(prettyRegion('draa-tafilalet')).toBe('Draa Tafilalet')
  })
})

describe('ProvenanceTag', () => {
  const label = { observed: 'Observed', derived: 'Derived', model: 'Estimated', synthetic: 'Synthetic' } as const
  for (const o of ['observed', 'derived', 'model', 'synthetic'] as const) {
    it(`labels ${o} data explicitly, with its grammar mark`, () => {
      const { container } = render(<ProvenanceTag type={o} source="NASA POWER" />)
      expect(screen.getByText(label[o])).toBeInTheDocument()
      expect(screen.getByText('NASA POWER')).toBeInTheDocument()
      expect(container.querySelector(`.prov-mark.prov-${o}`)).not.toBeNull()
    })
  }
})

describe('Async states', () => {
  it('shows a loading state', () => {
    const { container } = render(<Async q={{ isLoading: true, error: null }}>{() => <p>done</p>}</Async>)
    expect(container.textContent).not.toContain('done')
  })
  it('shows an explicit not-available state for missing analyses', () => {
    render(<Async q={{ isLoading: false, error: new ApiError(404, 'not_available', 'Drought indicators not computed yet') }} what="drought">{() => <p>done</p>}</Async>)
    expect(screen.queryByText('done')).toBeNull()
    expect(screen.getByText(/not computed yet/i)).toBeInTheDocument()
  })
  it('shows an empty state', () => {
    render(<Async q={{ isLoading: false, error: null, data: [] as number[] }} what="reports" empty={(d) => d.length === 0}>{() => <p>done</p>}</Async>)
    expect(screen.getByText(/No reports yet/)).toBeInTheDocument()
  })
  it('renders children with data', () => {
    render(<Async q={{ isLoading: false, error: null, data: 3 }}>{(d) => <p>value {d}</p>}</Async>)
    expect(screen.getByText('value 3')).toBeInTheDocument()
  })
})

describe('charts', () => {
  it('Bars renders a dash for null values instead of a bar value', () => {
    render(<Bars items={[{ label: 'a', value: 0.5, color: 'red' }, { label: 'b', value: null, color: 'blue' }]} />)
    expect(screen.getByText('0.500')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
  })
  it('LineChart shows a legend only for multiple series', () => {
    const { container, rerender } = render(<LineChart x={['a', 'b']} series={[{ key: 's', label: 'Only', color: 'red', values: [1, 2] }]} />)
    expect(container.querySelector('.legend')).toBeNull()
    rerender(<LineChart x={['a', 'b']} series={[{ key: 's', label: 'One', color: 'red', values: [1, 2] }, { key: 't', label: 'Two', color: 'blue', values: [2, null] }]} />)
    expect(screen.getByText('Two')).toBeInTheDocument()
  })
})
