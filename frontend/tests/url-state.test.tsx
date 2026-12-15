import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { BrowserRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { useUrlChoice, useUrlQuery, useUrlValue } from '../src/hooks/useUrlState'

const wrapper = ({ children }: { children: ReactNode }) => <BrowserRouter>{children}</BrowserRouter>
const at = (url: string) => window.history.replaceState(null, '', url)
const CH = ['now', 'where', 'history'] as const

describe('view state in the address', () => {
  beforeEach(() => at('/fire'))

  it('reads a linked value and falls back to the default on an unknown one', () => {
    at('/fire?chapter=history')
    expect(renderHook(() => useUrlChoice('chapter', CH), { wrapper }).result.current[0]).toBe('history')
    at('/fire?chapter=nonsense')
    expect(renderHook(() => useUrlChoice('chapter', CH), { wrapper }).result.current[0]).toBe('now')
  })
  it('leaves defaults out of the address and adds no history entry', () => {
    const { result } = renderHook(() => useUrlChoice('chapter', CH), { wrapper })
    const before = window.history.length
    act(() => result.current[1]('where'))
    expect(result.current[0]).toBe('where')
    expect(window.location.search).toBe('?chapter=where')
    act(() => result.current[1]('now'))
    expect(window.location.search).toBe('')
    expect(window.history.length).toBe(before)
  })
  it('keeps both values when two are written in the same event', () => {
    const { result } = renderHook(() => ({ ch: useUrlChoice('chapter', CH), region: useUrlValue('region') }), { wrapper })
    act(() => { result.current.ch[1]('history'); result.current.region[1]('oriental') })
    expect(window.location.search).toBe('?chapter=history&region=oriental')
    expect([result.current.ch[0], result.current.region[0]]).toEqual(['history', 'oriental'])
  })
  it('never writes onto another page: a late event from a page being left is dropped', () => {
    const { result } = renderHook(() => useUrlQuery(), { wrapper })
    at('/drought')
    act(() => result.current[1]({ chapter: 'where' }))
    expect(window.location.pathname + window.location.search).toBe('/drought')
  })
})
