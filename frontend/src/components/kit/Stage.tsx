// PISÉ kit — the Stage: the layout of every risk page. The map of Morocco is the page's ground and stays in view;
// the account of the evidence scrolls beside it in numbered chapters. The chapter in the reading band drives the
// map (the page passes `active` into its own map state), so reading and looking stay in step.
// Desktop: map left (sticky, full height), column right. Tablet/phone: map sticky on top, column below.
import clsx from 'clsx'
import { useEffect, useRef, type ReactNode } from 'react'
import { reducedMotion } from '../../app/motion'

export interface ChapterRef { id: string; label: string }

export function Stage({ hazard, head, map, mapCaption, chapters, active, onActive, children }: {
  hazard?: 'flood' | 'fire' | 'drought' | 'land'
  head: ReactNode
  map: ReactNode
  /** legend / caption pinned to the bottom edge of the map */
  mapCaption?: ReactNode
  chapters: ChapterRef[]
  active: string
  onActive: (id: string) => void
  children: ReactNode
}) {
  const col = useRef<HTMLDivElement>(null)
  const cb = useRef(onActive)
  useEffect(() => { cb.current = onActive })
  const ids = chapters.map((c) => c.id).join('|')

  // The chapter whose top has passed 40 % of the viewport is the active one. Computed on scroll (rAF-throttled)
  // so that chapters rendered later — after their data arrives — are picked up without re-observing.
  useEffect(() => {
    let raf = 0
    const pick = () => {
      raf = 0
      const els = [...(col.current?.querySelectorAll<HTMLElement>('[data-chapter]') ?? [])]
      if (!els.length) return
      const line = window.innerHeight * 0.4
      let cur = els[0]
      for (const el of els) if (el.getBoundingClientRect().top <= line) cur = el
      // at the very bottom of the page the last chapter wins even if it is short
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1]
      cb.current(cur.dataset.chapter!)
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(pick) }
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); cancelAnimationFrame(raf) }
  }, [ids])

  const jump = (id: string) => {
    const el = col.current?.querySelector<HTMLElement>(`[data-chapter="${id}"]`)
    el?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
    onActive(id)
  }

  return (
    <div className={clsx('stage', hazard && `hz-${hazard}`)}>
      <div className="stage-map">
        {map}
        {mapCaption && <div className="stage-caption">{mapCaption}</div>}
      </div>
      <div className="stage-col" ref={col}>
        <header className="stage-head">{head}</header>
        <nav className="chapter-bar" aria-label="Chapters">
          {chapters.map((c, i) => (
            <button key={c.id} aria-current={c.id === active ? 'step' : undefined} onClick={() => jump(c.id)}>
              <span className="cb-n">{String(i + 1).padStart(2, '0')}</span>{c.label}
            </button>
          ))}
        </nav>
        {children}
      </div>
    </div>
  )
}

export function Chapter({ id, n, title, lede, children }: { id: string; n: string; title: ReactNode; lede?: ReactNode; children: ReactNode }) {
  return (
    <section className="chapter" data-chapter={id} id={`ch-${id}`} aria-labelledby={`ch-${id}-t`}>
      <div className="chapter-n" aria-hidden>{n}</div>
      <h2 id={`ch-${id}-t`}>{title}</h2>
      {lede && <p className="chapter-lede">{lede}</p>}
      <div className="chapter-body">{children}</div>
    </section>
  )
}

/** Page header used at the top of a Stage column and of dossier pages. */
export function PageHead({ kicker, title, lede, question, aside }: { kicker: ReactNode; title: ReactNode; lede?: ReactNode; question?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="ph-kicker">{kicker}</div>
      {/* names of places (a study area, a region) can be long: they step down a size rather than wrap to 3 lines */}
      <h1 className={clsx('ph-title', typeof title === 'string' && title.length > 26 && 'long')}>{title}</h1>
      {lede && <p className="ph-lede">{lede}</p>}
      {question && <p className="ph-question"><span>?</span>{question}</p>}
      {aside && <div className="ph-aside">{aside}</div>}
    </div>
  )
}
