// PISÉ kit — a single figure, set like a number in a survey report: label, value, unit, provenance.
// No box and no icon tile: facts sit on the page, separated by hairlines when they form a row (.facts).
import clsx from 'clsx'
import type { ReactNode } from 'react'
import type { Origin } from '../../types/api'
import { Live } from './CountUp'
import { ProvenanceTag } from './ProvenanceTag'
import { Sparkline } from './Sparkline'

export function Fact({ label, value, unit, origin, source, date, note, spark, size = 'md', tone }: {
  label: ReactNode; value: ReactNode; unit?: ReactNode
  /** provenance of the figure; omit only for system metrics that are not environmental data */
  origin?: Origin | string; source?: ReactNode; date?: string | null
  note?: ReactNode; spark?: (number | null)[]; size?: 'md' | 'lg'; tone?: 'flood' | 'fire' | 'drought' | 'land'
}) {
  const word = typeof value === 'string' && !/\d/.test(value)
  return (
    <div className={clsx('fact', `fact-${size}`, tone && `tone-${tone}`, origin && `prov-${origin}`)}>
      <div className="fact-label">{label}</div>
      <div className={clsx('fact-value', word && 'word')}><Live v={value} />{unit && <span className="fact-unit">{unit}</span>}</div>
      {spark && <Sparkline values={spark} origin={origin} />}
      {note && <div className="fact-note">{note}</div>}
      {origin && <ProvenanceTag type={origin} source={source} date={date} />}
    </div>
  )
}

/** A row of facts separated by hairlines; wraps on narrow screens. */
export function Facts({ children, cols }: { children: ReactNode; cols?: number }) {
  return <div className="facts" style={cols ? ({ '--cols': cols } as React.CSSProperties) : undefined}>{children}</div>
}
