// A home card: a real Sentinel-2 photo of one place at two dates (see kit/HazardPhoto.tsx). When it comes
// into view a curtain uncovers the later date; a mouse then moves the curtain to compare. The position is one CSS
// variable (--cut), so following the pointer never re-renders React. Reduced motion: the later photo, still.
import clsx from 'clsx'
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { PhotoPair, PhotoPlace } from '../../components/kit'
import type { Hazard } from '../../theme/tokens'

export interface DoorData { hz: Hazard; to: string; name: string; q: string; v: string; unit: string; note: string }

export function Door({ hz, to, name, q, v, unit, note, index }: DoorData & { index: number }) {
  const card = useRef<HTMLAnchorElement>(null)
  const [loaded, setLoaded] = useState(0)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')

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

  return (
    <Link ref={card} to={to} className={clsx('door', `hz-${hz}`, seen && 'seen')} style={{ ['--i' as any]: index }} onPointerMove={follow} onPointerLeave={release}>
      <PhotoPair hz={hz} lazy onLoad={() => setLoaded((n) => n + 1)} />
      <span className="door-body">
        <span className="door-name">{name}</span>
        <h2>{q}</h2>
        <span className="door-v"><b>{v}</b> {unit}</span>
        <span className="door-note mono">{note}</span>
        <PhotoPlace hz={hz} className="door-place" />
        <span className="door-go" aria-hidden><ArrowRight /></span>
      </span>
    </Link>
  )
}
