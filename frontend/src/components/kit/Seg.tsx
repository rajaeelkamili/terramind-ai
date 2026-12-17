// PISÉ kit — segmented choice (a real radio group: arrow keys move, one value is pressed).
import clsx from 'clsx'
import type { KeyboardEvent, ReactNode } from 'react'

export function Seg<T extends string>({ value, onChange, options, label, size }: {
  value: T; onChange: (v: T) => void; options: readonly (readonly [T, ReactNode])[]; label: string; size?: 'sm'
}) {
  const i = options.findIndex(([k]) => k === value)
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = options[(i + d + options.length) % options.length][0]
    onChange(n)
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-k="${n}"]`)?.focus()
  }
  return (
    <div className={clsx('seg', size)} role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} data-k={k} role="radio" aria-checked={k === value} tabIndex={k === value ? 0 : -1} onClick={() => onChange(k)} onKeyDown={onKey}>{l}</button>
      ))}
    </div>
  )
}
