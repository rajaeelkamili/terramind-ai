import clsx from 'clsx'
import { AlertTriangle, Database, Info, Inbox, Loader2, Radar, ServerCrash } from 'lucide-react'
import type { ReactNode } from 'react'
import { MISSIONS, type MissionKey } from '../app/missions'
import { useI18n } from '../app/i18n'
import { ApiError } from '../services/api'
import { regionName } from '../services/queryClient'

const MATURITY: Record<string, string> = {
  baseline: 'info', prototype: 'warning', experimental: 'derived', validated: 'good', unavailable: 'neutral', 'synthetic-demo': 'synthetic',
}
export function MaturityBadge({ maturity }: { maturity: string }) {
  return (
    <span className={clsx('badge', MATURITY[maturity] ?? 'neutral')} title="Model maturity level">{maturity}</span>
  )
}

export function Skeleton({ h = 16, w = '100%', style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} aria-hidden />
}

export function LoadingBlock({ h = 220, label = 'Loading' }: { h?: number; label?: string }) {
  return (
    <div className="loading" style={{ height: h }} role="status" aria-label={label}>
      <Skeleton h={12} w="34%" />
      <Skeleton h={Math.max(24, h - 56)} />
      <Skeleton h={10} w="62%" />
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

export function ErrorState({ error, what, onRetry }: { error: unknown; what?: string; onRetry?: () => void }) {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const thing = what ?? (fr ? 'les données' : 'data')
  if (error instanceof ApiError && error.notAvailable) {
    return (
      <div className="state">
        <Radar />
        <h4>{fr ? `Pas encore calculé : ${thing}` : `Not produced yet: ${thing}`}</h4>
        <p>{error.message}</p>
      </div>
    )
  }
  const offline = error instanceof ApiError && error.status === 0
  // server messages are already sanitised by the API client (no stack traces); network failures get a plain sentence
  const msg = offline ? (fr ? 'Le serveur ne répond pas. Vérifiez qu’il est démarré.' : 'The server is not answering. Check that it is running.') : error instanceof Error ? error.message : (fr ? 'Erreur inconnue' : 'Unknown error')
  return (
    <div className="state error" role="alert">
      {offline ? <ServerCrash /> : <AlertTriangle />}
      <h4>{fr ? `Impossible de charger ${thing}` : `Could not load ${thing}`}</h4>
      <p>{msg}</p>
      {onRetry && <button className="btn sm ghost" onClick={onRetry}>{fr ? 'Réessayer' : 'Try again'}</button>}
    </div>
  )
}

/** Render children only when a react-query result is ready; otherwise loading / error / empty states. */
export function Async<D>({ q, what, h, empty, children }: {
  q: { data?: D; isLoading: boolean; error: unknown; refetch?: () => unknown }; what?: string; h?: number; empty?: (d: D) => boolean; children: (d: D) => ReactNode
}) {
  const { lang } = useI18n()
  if (q.isLoading) return <LoadingBlock h={h} label={lang === 'fr' ? 'Chargement' : 'Loading'} />
  if (q.error) return <ErrorState error={q.error} what={what} onRetry={q.refetch ? () => void q.refetch!() : undefined} />
  if (q.data === undefined) return null
  if (empty?.(q.data)) return <EmptyState title={lang === 'fr' ? `Rien pour l’instant : ${what ?? 'données'}` : `No ${what ?? 'data'} yet`} />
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
  return <Loader2 className="spin" aria-hidden />
}

export const MODALITY_COLOR: Record<string, string> = {
  satellite: 'var(--series-1)',
  meteorological: 'var(--series-2)',
  geospatial: 'var(--series-3)',
  historical: 'var(--series-4)',
}

export function ModalityTag({ m }: { m: string }) {
  return (
    <span className="modality"><i className="swatch" style={{ background: MODALITY_COLOR[m] ?? 'var(--ink-3)' }} />{m}</span>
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
    <span className="data-note"><Database aria-hidden />{children}</span>
  )
}

/** The question a page answers (from missions.ts), used as the page lede. */
export function useMission(k: MissionKey) {
  const { lang } = useI18n()
  const m = MISSIONS[k]
  return m[lang] ?? m.en
}
