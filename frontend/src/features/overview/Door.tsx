// A home card: a real Sentinel-2 photo of one place at two dates (built by scripts/home_imagery.py). When it comes
// into view a curtain uncovers the later date; a mouse then moves the curtain to compare. The position is one CSS
// variable (--cut), so following the pointer never re-renders React. Reduced motion: the later photo, still.
import clsx from 'clsx'
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../app/i18n'
import type { Hazard } from '../../theme/tokens'

const PLACES: Record<Hazard, { place: { fr: string; en: string }; before: string; after: string; focus: string }> = {
  drought: { place: { fr: 'Barrage Al Massira', en: 'Al Massira reservoir' }, before: '2017-09-04', after: '2024-09-12', focus: '42% 30%' },
  fire: { place: { fr: 'Incendies du Rif', en: 'Rif wildfires' }, before: '2022-07-10', after: '2022-07-15', focus: '45% 25%' },
  flood: { place: { fr: 'Lac Iriqui', en: 'Lake Iriqui' }, before: '2024-08-30', after: '2024-10-29', focus: '34% 30%' },
  land: { place: { fr: 'Palmeraie du Drâa, Zagora', en: 'Draa palm groves, Zagora' }, before: '2018-05-04', after: '2025-05-02', focus: '62% 40%' },
}

export interface DoorData { hz: Hazard; to: string; name: string; q: string; v: string; unit: string; note: string }

export function Door({ hz, to, name, q, v, unit, note, index }: DoorData & { index: number }) {
  const { lang } = useI18n()
  const card = useRef<HTMLAnchorElement>(null)
  const [loaded, setLoaded] = useState(0)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  const p = PLACES[hz]
  const date = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

  // uncover once, when both photos are there and most of the card is in view
  useEffect(() => {
    if (seen || loaded < 2 || !card.current) return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setSeen(true) }, { threshold: 0.6 })
    io.observe(card.current)
    return () => io.disconnect()
  }, [loaded, seen])

  const follow = (e: PointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--cut', `${Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))}%`)
    e.currentTarget.classList.add('held')
  }
  const release = (e: PointerEvent<HTMLAnchorElement>) => { e.currentTarget.style.removeProperty('--cut'); e.currentTarget.classList.remove('held') }
  const photo = (when: 'before' | 'after', alt: string) =>
    <img src={`/home/${hz}-${when}.webp`} alt={alt} width={1000} height={1000} loading="lazy" fetchPriority="low" decoding="async" draggable={false} style={{ objectPosition: p.focus }} onLoad={() => setLoaded((n) => n + 1)} />

  return (
    <Link ref={card} to={to} className={clsx('door', `hz-${hz}`, seen && 'seen')} style={{ ['--i' as any]: index }} onPointerMove={follow} onPointerLeave={release}>
      <span className="door-photo">
        {photo('after', lang === 'fr' ? `${p.place.fr}, photo satellite du ${date(p.after)}` : `${p.place.en}, satellite photo of ${date(p.after)}`)}
        <span className="door-date after">{date(p.after)}</span>
      </span>
      <span className="door-photo door-before" aria-hidden>
        {photo('before', '')}
        <span className="door-date">{date(p.before)}</span>
      </span>
      <span className="door-line" aria-hidden />
      <span className="door-body">
        <span className="door-name">{name}</span>
        <h2>{q}</h2>
        <span className="door-v"><b>{v}</b> {unit}</span>
        <span className="door-note mono">{note}</span>
        <span className="door-place">Photo{lang === 'fr' ? ' : ' : ': '}{p.place[lang === 'fr' ? 'fr' : 'en']}</span>
        <span className="door-go" aria-hidden><ArrowRight /></span>
      </span>
    </Link>
  )
}
