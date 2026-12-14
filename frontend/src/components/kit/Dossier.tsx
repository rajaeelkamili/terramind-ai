// PISÉ kit — the Dossier: the layout of tool and reference pages (no map at their heart). A page header, a sticky
// local table of contents that follows the reading position, and numbered sections ruled like a printed report.
import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { reducedMotion } from '../../app/motion'

export function Dossier({ head, sections, children, hazard }: { head: ReactNode; sections: { id: string; label: string }[]; children: ReactNode; hazard?: 'flood' | 'fire' | 'drought' | 'land' }) {
  const [active, setActive] = useState<string | undefined>(sections[0]?.id)
  const body = useRef<HTMLDivElement>(null)
  const ids = sections.map((s) => s.id).join('|')
  useEffect(() => {
    let raf = 0
    const pick = () => {
      raf = 0
      const els = [...(body.current?.querySelectorAll<HTMLElement>('[data-sec]') ?? [])]
      if (!els.length) return
      let cur = els[0]
      for (const el of els) if (el.getBoundingClientRect().top <= window.innerHeight * 0.3) cur = el
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1]
      setActive(cur.dataset.sec)
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(pick) }
    window.addEventListener('scroll', on, { passive: true })
    return () => { window.removeEventListener('scroll', on); cancelAnimationFrame(raf) }
  }, [ids])
  return (
    <div className={clsx('pad', hazard && `hz-${hazard}`)}>
      <header className="dossier-head">{head}</header>
      <div className="dossier">
        {sections.length > 1 ? (
          <nav className="toc" aria-label="Sections">
            {sections.map((s, i) => (
              <a key={s.id} href={`#sec-${s.id}`} className={clsx(active === s.id && 'on')} aria-current={active === s.id ? 'location' : undefined}
                onClick={(e) => { e.preventDefault(); document.getElementById(`sec-${s.id}`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); setActive(s.id) }}>
                <span>{String(i + 1).padStart(2, '0')}</span>{s.label}
              </a>
            ))}
          </nav>
        ) : <div />}
        <div className="dossier-body" ref={body}>{children}</div>
      </div>
    </div>
  )
}

export function Sec({ id, title, note, children }: { id: string; title: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="dossier-sec" id={`sec-${id}`} data-sec={id} aria-labelledby={`sec-${id}-t`}>
      <h2 id={`sec-${id}-t`}>{title}{note && <small>{note}</small>}</h2>
      <div className="sec-body">{children}</div>
    </section>
  )
}
