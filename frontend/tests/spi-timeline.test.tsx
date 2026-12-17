import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSpiTimeline } from '../src/hooks/useSpiTimeline'
import { fakeApi, newClient } from './helpers/app'

afterEach(() => vi.unstubAllGlobals())

describe('drought time cursor', () => {
  it('starts again from the first month and loads the same month of the next years ahead', async () => {
    const months = [2001, 2002, 2003, 2004, 2005].flatMap((y) => Array.from({ length: 12 }, (_, m) => `${y}-${String(m + 1).padStart(2, '0')}`))
    const calls = fakeApi({ '/drought/indicator-map': (p: string) => ({ month: /month=([\d-]+)/.exec(p)?.[1] ?? months.at(-1), values: {}, available_months: months }) })
    const client = newClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useSpiTimeline('spi3'), { wrapper })
    await waitFor(() => expect(result.current.month).toBe('2005-12'))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.month).toBe('2001-01'))
    for (const m of ['2002-01', '2003-01', '2004-01']) await waitFor(() => expect(calls.some((c) => c.path.endsWith(`month=${m}`))).toBe(true))
    act(() => result.current.stop())
    expect(result.current.isPlaying).toBe(false)
  })
})
