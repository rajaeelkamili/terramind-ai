// PISÉ kit — styles in src/styles/kit.css.
// Signature: OBSERVÉ → solid · DÉRIVÉ → 45° hatching · ESTIMÉ → dotted at 70 %.
import clsx from 'clsx'
import type { ReactNode } from 'react'
import { useI18n } from '../../app/i18n'
import type { Origin } from '../../types/api'
import { PROV, relTime } from './provenance'

/** The provenance mark alone (solid / hatched / dotted square). */
export function ProvMark({ type }: { type: Origin | string }) {
  return <i className={clsx('prov-mark', `prov-${type}`)} aria-hidden />
}

/** "● OBSERVÉ · Sentinel-1 · 12 déc. 2026 · il y a 3 h" — every figure carries one. */
export function ProvenanceTag({ type, source, date, compact }: { type: Origin | string; source?: ReactNode; date?: string | null; compact?: boolean }) {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const m = PROV[type]
  let when: string | null = null
  let ago: string | null = null
  if (date) {
    const d = new Date(date.length === 7 ? `${date}-01T00:00:00Z` : date)
    if (!Number.isNaN(d.getTime())) {
      when = date.length === 7
        ? d.toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
        : d.toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      ago = date.length > 10 ? relTime(d, fr) : null
    } else when = date
  }
  return (
    <span className={clsx('prov', `prov-${type}`, compact && 'compact')} title={m?.title}>
      <span className="prov-k"><ProvMark type={type} /><b>{m ? (fr ? m.fr : m.en) : type}</b></span>
      {!compact && source && <><span className="sep">·</span><span>{source}</span></>}
      {!compact && when && <><span className="sep">·</span><span>{when}</span></>}
      {!compact && ago && <><span className="sep">·</span><span className="ago">{ago}</span></>}
    </span>
  )
}

/** The permanent, tiny key to the provenance grammar (page footer). */
export function ProvenanceKey() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  return (
    <div className="prov-key" aria-label={fr ? 'Code de provenance' : 'Provenance code'}>
      {(['observed', 'derived', 'model'] as const).map((t) => (
        <span key={t}><ProvMark type={t} />{fr ? PROV[t].fr : PROV[t].en}</span>
      ))}
      <span className="prov-key-ai"><i aria-hidden />{fr ? 'Explication IA' : 'AI explanation'}</span>
    </div>
  )
}
