// PISÉ kit — styles in src/styles/kit.css.
import clsx from 'clsx'
import type { Origin } from '../../types/api'

/** Axis-free sparkline; its stroke follows the provenance grammar. */
export function Sparkline({ values, origin = 'observed', color }: { values: (number | null)[]; origin?: Origin | string; color?: string }) {
  const v = values.map((x) => (x === null || Number.isNaN(x) ? null : x))
  const nums = v.filter((x): x is number => x !== null)
  if (nums.length < 2) return null
  const lo = Math.min(...nums), hi = Math.max(...nums)
  const W = 120, H = 28
  let d = '', pen = false
  v.forEach((x, i) => {
    if (x === null) { pen = false; return }
    const px = (i / (v.length - 1)) * W, py = H - 2 - ((x - lo) / (hi - lo || 1)) * (H - 4)
    d += `${pen ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`
    pen = true
  })
  return (
    <svg className={clsx('spark', `prov-${origin}`)} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke={color ?? 'currentColor'} strokeWidth="1.4" vectorEffect="non-scaling-stroke"
        strokeDasharray={origin === 'derived' ? '5 3' : origin === 'model' || origin === 'synthetic' ? '1.5 3' : undefined} />
    </svg>
  )
}
