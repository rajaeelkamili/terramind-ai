// The real Sentinel-2 photos of the four hazards: one place at two dates each (built by scripts/home_imagery.py).
// PhotoPair stacks them: the earlier date lies over the later one and is clipped at --cut, a CSS variable set by the
// element around it. HazardPhoto is the opening of a hazard page: the pair with a curtain to drag (mouse, touch or
// arrow keys: it is a range input) and the page's title over it. The photos illustrate; figures never come from them.
import clsx from 'clsx'
import { MoveHorizontal } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useI18n } from '../../app/i18n'
import type { Hazard } from '../../theme/tokens'

const PLACES: Record<Hazard, { place: { fr: string; en: string }; before: string; after: string; focus: string }> = {
  drought: { place: { fr: 'Barrage Al Massira', en: 'Al Massira reservoir' }, before: '2017-09-04', after: '2024-09-12', focus: '42% 30%' },
  fire: { place: { fr: 'Incendies du Rif', en: 'Rif wildfires' }, before: '2022-07-10', after: '2022-07-15', focus: '45% 25%' },
  flood: { place: { fr: 'Lac Iriqui', en: 'Lake Iriqui' }, before: '2024-08-30', after: '2024-10-29', focus: '34% 30%' },
  land: { place: { fr: 'Palmeraie du Drâa, Zagora', en: 'Draa palm groves, Zagora' }, before: '2018-05-04', after: '2025-05-02', focus: '62% 40%' },
}

function useCaption(hz: Hazard) {
  const { lang } = useI18n()
  const p = PLACES[hz]
  const date = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return { fr: lang === 'fr', place: p.place[lang === 'fr' ? 'fr' : 'en'], before: date(p.before), after: date(p.after), focus: p.focus }
}

export function PhotoPlace({ hz, className }: { hz: Hazard; className?: string }) {
  const c = useCaption(hz)
  return <span className={className}>Photo{c.fr ? ' : ' : ': '}{c.place}</span>
}

export function PhotoPair({ hz, lazy, onLoad }: { hz: Hazard; lazy?: boolean; onLoad?: () => void }) {
  const c = useCaption(hz)
  const photo = (when: 'before' | 'after', alt: string) =>
    <img src={`/home/${hz}-${when}.webp`} alt={alt} width={1000} height={1000} loading={lazy ? 'lazy' : 'eager'} fetchPriority={lazy ? 'low' : 'auto'} decoding="async" draggable={false} style={{ objectPosition: c.focus }} onLoad={onLoad} />
  return (
    <span className="pair" data-vt-photo>
      <span className="pair-layer">
        {photo('after', c.fr ? `${c.place}, photo satellite du ${c.after}` : `${c.place}, satellite photo of ${c.after}`)}
        <span className="pair-date after">{c.after}</span>
      </span>
      <span className="pair-layer pair-before" aria-hidden>
        {photo('before', '')}
        <span className="pair-date">{c.before}</span>
      </span>
      <span className="pair-line" aria-hidden />
    </span>
  )
}

export function HazardPhoto({ hz, children }: { hz: Hazard; children: ReactNode }) {
  const c = useCaption(hz)
  const [loaded, setLoaded] = useState(0)
  const [cut, setCut] = useState(0)
  const [held, setHeld] = useState(false)
  // opens on the later date (what the home card shows), then draws the curtain part of the way once both photos are there
  useEffect(() => {
    if (loaded < 2) return
    const t = window.setTimeout(() => setCut((v) => v || (hz === 'flood' ? 34 : 50)), 450)
    return () => clearTimeout(t)
  }, [loaded, hz])
  return (
    <div className={clsx('ph-photo', held && 'held')} style={{ '--cut': `${cut}%` } as CSSProperties}>
      <PhotoPair hz={hz} onLoad={() => setLoaded((n) => n + 1)} />
      <div className="ph-over">
        {children}
        <p className="ph-credit">{c.fr ? `Photo : ${c.place}. Couleurs rehaussées. Contient des données Copernicus Sentinel-2 modifiées.` : `Photo: ${c.place}. Colours enhanced. Contains modified Copernicus Sentinel-2 data.`}</p>
      </div>
      <input type="range" min={0} max={100} value={cut} aria-label={c.fr ? 'Comparer les deux photos' : 'Compare the two photos'}
        aria-valuetext={c.fr ? `${cut} % du ${c.before}, le reste du ${c.after}` : `${cut}% from ${c.before}, the rest from ${c.after}`}
        onChange={(e) => { setHeld(true); setCut(+e.target.value) }} />
      <span className="ph-grip" aria-hidden><MoveHorizontal /></span>
    </div>
  )
}
