import { act, fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rampColor } from '../src/charts/scales'
import { Chapter, Seg, Stage } from '../src/components/kit'
import { CountUp } from '../src/components/kit/CountUp'
import { renderApp } from './helpers/app'

afterEach(() => vi.unstubAllGlobals())

describe('rampColor', () => {
  it('interpolates each channel between two stops', () => {
    const ramp = [[0, '#000000'], [1, '#ff8040']] as const
    expect(rampColor(ramp, 0.5).replace(/\s/g, '')).toMatch(/^(rgb\(12[78],64,32\)|#(7f|80)4020)$/i)
  })
})

describe('Seg', () => {
  const Demo = ({ spy }: { spy: (v: string) => void }) => {
    const [v, set] = useState<'a' | 'b' | 'c'>('a')
    return <Seg label="Choice" value={v} onChange={(x) => { spy(x); set(x) }} options={[['a', 'A'], ['b', 'B'], ['c', 'C']]} />
  }
  it('moves the choice and the focus with the arrow keys, wrapping at both ends', () => {
    const spy = vi.fn()
    renderApp(<Demo spy={spy} />)
    const radio = (name: string) => screen.getByRole('radio', { name })
    radio('A').focus()
    fireEvent.keyDown(radio('A'), { key: 'ArrowLeft' })
    expect(radio('C')).toHaveFocus()
    expect(radio('C')).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(radio('C'), { key: 'ArrowRight' })
    expect(radio('A')).toHaveFocus()
    fireEvent.keyDown(radio('A'), { key: 'x' })
    expect(spy.mock.calls).toEqual([['c'], ['a']])
  })
})

describe('CountUp', () => {
  it('keeps the thousands grouping while counting and ends on the exact text', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const step = (t: number) => act(() => frames.pop()!(t))
    const { container } = renderApp(<CountUp text="12,040.5" ms={1000} />)
    const shown = () => container.querySelector('[aria-hidden]')!.textContent
    expect(shown()).toBe('0.0')
    step(1)
    step(501) // half way: 1 − 0.5⁴ = 93.75 % of the value
    expect(shown()).toBe('11,288.0')
    step(1001)
    expect(shown()).toBe('12,040.5')
  })
})

describe('Stage', () => {
  it('marks the last chapter that has passed the reading line', async () => {
    const onActive = vi.fn()
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 9000, configurable: true })
    const { container } = renderApp(
      <MemoryRouter>
        <Stage active="a" onActive={onActive} chapters={['a', 'b', 'c'].map((id) => ({ id, label: id }))} head="Head" map={<i />}>
          {['a', 'b', 'c'].map((id) => <Chapter key={id} id={id} n="1" title={id}>text</Chapter>)}
        </Stage>
      </MemoryRouter>,
    )
    const tops: Record<string, number> = { a: -600, b: 100, c: 2000 }
    container.querySelectorAll<HTMLElement>('[data-chapter]').forEach((el) => { el.getBoundingClientRect = () => ({ top: tops[el.dataset.chapter!] }) as DOMRect })
    fireEvent.scroll(window)
    await vi.waitFor(() => expect(onActive).toHaveBeenLastCalledWith('b'))
    Reflect.deleteProperty(document.documentElement, 'scrollHeight')
  })
})
