// PISÉ kit — the Stage: the layout of every risk page. The map of Morocco is the page's ground and stays in view;
// the account of the evidence scrolls beside it in numbered chapters. The chapter in the reading band drives the
// map (the page passes `active` into its own map state), so reading and looking stay in step.
// Desktop: map left (sticky, full height), column right. Tablet/phone: map sticky on top, column below.
import clsx from 'clsx'
import { Layers, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { useI18n } from '../../app/i18n'
import { reducedMotion } from '../../app/motion'
import { isOwnWrite } from '../../hooks/useUrlState'
import type { Hazard } from '../../theme/tokens'
import { HazardPhoto } from './HazardPhoto'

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
  // while a chapter from the address is being brought into view, scroll events must not rewrite the active chapter
  const restoring = useRef(false)

  // The chapter whose top has passed 40 % of the viewport is the active one. Computed on scroll (rAF-throttled)
  // so that chapters rendered later — after their data arrives — are picked up without re-observing.
  useEffect(() => {
    let raf = 0
    const pick = () => {
      raf = 0
      if (restoring.current) return
      const els = [...(col.current?.querySelectorAll<HTMLElement>('[data-chapter]') ?? [])]
      if (!els.length) return
      const line = window.innerHeight * 0.4
      let cur = els[0]
      // a chapter brought to its resting place (below the sticky map on phones) counts as reached, even under the line
      const px = (v: string) => Number.parseFloat(v) || 0
      const rest = px(getComputedStyle(document.documentElement).scrollPaddingTop) + px(getComputedStyle(els[0]).scrollMarginTop) + 2
      for (const el of els) if (el.getBoundingClientRect().top <= Math.max(line, rest)) cur = el
      // at the very bottom of the page the last chapter wins even if it is short
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1]
      cb.current(cur.dataset.chapter!)
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(pick) }
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); cancelAnimationFrame(raf) }
  }, [ids])

  // Open on the chapter named in the address: on first display, and when a link or Back/Forward changes it in place.
  // Chapters above it grow as their data arrives, so its position is held until the layout settles or the reader moves.
  const loc = useLocation()
  const navType = useNavigationType()
  const first = useRef(true)
  const target = useRef(active)
  useEffect(() => { target.current = active })
  useEffect(() => {
    const opening = first.current
    first.current = false
    const id = target.current
    const isFirst = id === ids.split('|')[0]
    if (opening ? isFirst : isOwnWrite(loc.state) && navType !== 'POP') return
    if (isFirst) { window.scrollTo(0, 0); return }
    const root = col.current
    if (!root) return
    restoring.current = true
    let settle = 0
    const place = () => {
      const el = root.querySelector<HTMLElement>(`[data-chapter="${CSS.escape(id)}"]`)
      if (!el) return
      el.scrollIntoView({ behavior: 'instant', block: 'start' })
      clearTimeout(settle)
      settle = window.setTimeout(stop, 1500)
    }
    const ro = new ResizeObserver(place)
    const moves = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    const cap = window.setTimeout(() => stop(), 15_000)
    function stop() {
      restoring.current = false
      ro.disconnect(); clearTimeout(settle); clearTimeout(cap)
      moves.forEach((m) => window.removeEventListener(m, stop))
    }
    moves.forEach((m) => window.addEventListener(m, stop, { passive: true }))
    ro.observe(root)
    return stop
    // loc.key: one run per navigation; the page's own writes are filtered above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.key])

  const jump = (id: string) => {
    const el = col.current?.querySelector<HTMLElement>(`[data-chapter="${id}"]`)
    el?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
    onActive(id)
  }

  return (
    <div className={clsx('stage', hazard && `hz-${hazard}`)}>
      <div className="stage-map">
        {map}
        {mapCaption && <MapCaption>{mapCaption}</MapCaption>}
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

/** Page header used at the top of a Stage column and of dossier pages. With `photo`, the title lies over the hazard's
 *  real satellite photos. */
export function PageHead({ kicker, title, lede, question, aside, photo }: { kicker: ReactNode; title: ReactNode; lede?: ReactNode; question?: ReactNode; aside?: ReactNode; photo?: Hazard }) {
  const top = (
    <>
      <div className="ph-kicker">{kicker}</div>
      {/* names of places (a study area, a region) can be long: they step down a size rather than wrap to 3 lines */}
      <h1 className={clsx('ph-title', typeof title === 'string' && title.length > 26 && 'long')}>{title}</h1>
    </>
  )
  return (
    <div className="page-head">
      {photo ? <HazardPhoto hz={photo}>{top}</HazardPhoto> : top}
      {lede && <p className="ph-lede">{lede}</p>}
      {question && <p className="ph-question"><span>?</span>{question}</p>}
      {aside && <div className="ph-aside">{aside}</div>}
    </div>
  )
}

/** The map's legend and controls. Desktop: always open in the map's corner. Phone (≤720 px, where the map is a short
 *  band above the text): folded into a "Legend" button so the map stays visible, opening over it on tap. Same content
 *  either way, so the controls in it (indicator switch, 3D columns…) exist on every screen. */
function MapCaption({ children }: { children: ReactNode }) {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const [open, setOpen] = useState(false)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <>
      <button type="button" className="sc-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {open ? <X size={14} aria-hidden /> : <Layers size={14} aria-hidden />}{open ? (fr ? 'Fermer' : 'Close') : (fr ? 'Légende' : 'Legend')}
      </button>
      <div className={clsx('stage-caption', open && 'open')} id={id}>{children}</div>
    </>
  )
}
