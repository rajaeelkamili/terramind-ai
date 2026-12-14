// PISÉ kit — an AI-written explanation. Indigo is reserved for this: it can never be read as a measurement.
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../app/i18n'

export function AiNote({ children, dataLink, meta }: { children: ReactNode; dataLink?: string; meta?: ReactNode }) {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  return (
    <aside className="ai-note">
      <div className="ai-k"><Sparkles aria-hidden />{fr ? 'Explication IA' : 'AI explanation'}{meta && <span className="ai-meta">{meta}</span>}</div>
      <div className="ai-body">{children}</div>
      {dataLink && <Link className="ai-link" to={dataLink}>{fr ? 'Voir les données sources' : 'See the source data'} →</Link>}
    </aside>
  )
}
