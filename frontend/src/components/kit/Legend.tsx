// PISÉ kit — styles in src/styles/kit.css.
import clsx from 'clsx'
import { rampColor } from '../../charts/scales'
import type { Origin } from '../../types/api'
import { ProvMark } from './ProvenanceTag'

/** Continuous legend; `pattern` shows the provenance of what is drawn. */
export function Legend({ ramp, lo, mid, hi, label, origin }: { ramp: readonly (readonly [number, string])[]; lo: string; mid?: string; hi: string; label?: string; origin?: Origin | string }) {
  const stops = ramp.map(([t]) => `${rampColor(ramp, t)} ${t * 100}%`).join(', ')
  return (
    <div className="ramp-legend">
      {label && <div className="rl-label">{origin && <ProvMark type={origin} />}{label}</div>}
      <div className={clsx('rl-bar', origin && `prov-${origin}`)} style={{ background: `linear-gradient(90deg, ${stops})` }} />
      <div className="rl-ticks mono"><span>{lo}</span>{mid && <span>{mid}</span>}<span>{hi}</span></div>
    </div>
  )
}
