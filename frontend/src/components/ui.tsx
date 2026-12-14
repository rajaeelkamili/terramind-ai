import clsx from 'clsx'
import { AlertTriangle, Beaker, Compass, Cpu, Layers3, Target, Database, FlaskConical, Info, Inbox, Loader2, Radar, Satellite, ServerCrash, Sigma } from 'lucide-react'
import type { ReactNode } from 'react'
import { MISSIONS, type MissionKey } from '../app/missions'
import { useI18n } from '../app/i18n'
import { ApiError } from '../services/api'
import { regionName } from '../services/queryClient'
import type { Origin } from '../types/api'

const ORIGIN_META: Record<Origin, { label: string; icon: ReactNode; title: string }> = {
  observed: { label: 'Observed', icon: <Satellite />, title: 'Values published by the source as observations / historical records' },
  derived: { label: 'Derived', icon: <Sigma />, title: 'Deterministic transformation of observed data (index, indicator, mask)' },
  model: { label: 'Model estimate', icon: <Cpu />, title: 'Output of a statistical / ML model — an estimate, not an observation' },
  synthetic: { label: 'Synthetic', icon: <FlaskConical />, title: 'Generated for demonstration — not real data' },
}

export function OriginBadge({ origin }: { origin: Origin | string }) {
  const m = ORIGIN_META[origin as Origin]
  if (!m) return <span className="badge neutral">{origin}</span>
  return (
    <span className={clsx('badge', origin)} title={m.title}>
      {m.icon}
      {m.label}
    </span>
  )
}

const MATURITY: Record<string, string> = {
  baseline: 'info', prototype: 'warning', experimental: 'derived', validated: 'good', unavailable: 'neutral', 'synthetic-demo': 'synthetic',
}
export function MaturityBadge({ maturity }: { maturity: string }) {
  return (
    <span className={clsx('badge', MATURITY[maturity] ?? 'neutral')} title="Model maturity level">
      <Beaker />
      {maturity}
    </span>
  )
}

export function Panel({ title, subtitle, tools, children, foot, className, flush, style }: {
  title?: ReactNode; subtitle?: ReactNode; tools?: ReactNode; children: ReactNode; foot?: ReactNode; className?: string; flush?: boolean; style?: React.CSSProperties
}) {
  return (
    <section className={clsx('panel', className)} style={style}>
      {(title || tools) && (
        <header className="panel-head">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {tools && <div className="tools">{tools}</div>}
        </header>
      )}
      <div className={clsx('panel-body', flush && 'flush')}>{children}</div>
      {foot && <footer className="panel-foot">{foot}</footer>}
    </section>
  )
}

export function Stat({ label, value, unit, meta, accent }: { label: string; value: ReactNode; unit?: string; meta?: ReactNode; accent?: string }) {
  return (
    <div className="stat" style={accent ? ({ '--stat-accent': accent } as React.CSSProperties) : undefined}>
      <div className="label">{label}</div>
      <div className={clsx('value', typeof value === 'string' && !/^[\s−+-]*[\d.]/.test(value) && 'word')}>
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {meta && <div className="meta">{meta}</div>}
    </div>
  )
}

export function Skeleton({ h = 16, w = '100%', style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} aria-hidden />
}

export function LoadingBlock({ h = 220, label = 'Loading' }: { h?: number; label?: string }) {
  return (
    <div style={{ height: h, display: 'grid', gap: 10, alignContent: 'start' }} role="status" aria-label={label}>
      <Skeleton h={14} w="40%" />
      <Skeleton h={h - 60} />
      <Skeleton h={12} w="70%" />
    </div>
  )
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="state">
      {icon ?? <Inbox />}
      <h4>{title}</h4>
      {children && <p>{children}</p>}
    </div>
  )
}

export function ErrorState({ error, what }: { error: unknown; what?: string }) {
  if (error instanceof ApiError && error.notAvailable) {
    return (
      <div className="state">
        <Radar />
        <h4>{what ?? 'Analysis'} not produced yet</h4>
        <p>{error.message}</p>
      </div>
    )
  }
  const msg = error instanceof Error ? error.message : 'Unknown error'
  return (
    <div className="state error" role="alert">
      {error instanceof ApiError && error.status === 0 ? <ServerCrash /> : <AlertTriangle />}
      <h4>Could not load {what ?? 'data'}</h4>
      <p>{msg}</p>
    </div>
  )
}

/** Render children only when a react-query result is ready; otherwise loading / error / empty states. */
export function Async<D>({ q, what, h, empty, children }: {
  q: { data?: D; isLoading: boolean; error: unknown }; what?: string; h?: number; empty?: (d: D) => boolean; children: (d: D) => ReactNode
}) {
  if (q.isLoading) return <LoadingBlock h={h} />
  if (q.error) return <ErrorState error={q.error} what={what} />
  if (q.data === undefined) return null
  if (empty?.(q.data)) return <EmptyState title={`No ${what ?? 'data'} yet`} />
  return <>{children(q.data)}</>
}

export function Callout({ kind = 'info', children }: { kind?: 'info' | 'warning'; children: ReactNode }) {
  return (
    <div className={clsx('callout', kind)}>
      {kind === 'warning' ? <AlertTriangle /> : <Info />}
      <div>{children}</div>
    </div>
  )
}

export function Spinner() {
  return <Loader2 className="spin" style={{ animation: 'spin 1s linear infinite' }} />
}

export const MODALITY_COLOR: Record<string, string> = {
  satellite: 'var(--series-1)',
  meteorological: 'var(--series-2)',
  geospatial: 'var(--series-3)',
  historical: 'var(--series-4)',
}

export function ModalityTag({ m }: { m: string }) {
  return (
    <span className="row" style={{ gap: 6, display: 'inline-flex' }}>
      <span className="swatch" style={{ background: MODALITY_COLOR[m] ?? 'var(--text-3)' }} />
      <span>{m}</span>
    </span>
  )
}

export function fmt(v: number | null | undefined, digits = 3, unit = '') {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return `${v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(digits, Math.abs(v) < 10 ? digits : 0) })}${unit}`
}

export function prettyRegion(id: string) {
  return regionName(id)
}

export function DataNote({ children }: { children: ReactNode }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <Database style={{ width: 12, height: 12 }} />
      {children}
    </span>
  )
}

/** The business function of a page: question answered, decision supported, evidence scope. */
export function Mission({ k }: { k: MissionKey }) {
  const { lang } = useI18n()
  const m = MISSIONS[k]
  const txt = m[lang] ?? m.en
  const L = lang === 'fr' ? ['Question traitée', 'Décision appuyée', 'Couverture des preuves'] : ['Question answered', 'Decision supported', 'Evidence scope']
  return (
    <section className={clsx('mission', `dom-${m.domain}`)} aria-label="Page purpose">
      <div><span className="mission-k"><Target />{L[0]}</span><p>{txt.question}</p></div>
      <div><span className="mission-k"><Compass />{L[1]}</span><p>{txt.decision}</p></div>
      <div><span className="mission-k"><Layers3 />{L[2]}</span><p>{txt.scope}</p></div>
    </section>
  )
}
