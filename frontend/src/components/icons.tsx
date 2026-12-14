// TerraMind's own cartographic iconography: 24-px grid, 1.5 stroke, round caps — drawn to sit beside lucide
// icons without looking borrowed. Used for the domains and the primary workspaces.
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement>
const base = (p: P) => ({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...p })

/** Briefing: a contour summit with a survey mark. */
export const IcoBriefing = (p: P) => (
  <svg {...base(p)}><path d="M3.5 17.5c2-5 5-8.5 8.5-8.5s6.5 3.5 8.5 8.5" /><path d="M7 17.5c1.3-3 3-5 5-5s3.7 2 5 5" /><path d="M3 20.5h18" /><path d="M12 3v3M10.5 4.5h3" /></svg>
)
/** Atlas / map workspace: a graticule with a meridian bend. */
export const IcoAtlas = (p: P) => (
  <svg {...base(p)}><rect x="3.5" y="4.5" width="17" height="15" rx="1" /><path d="M3.5 12h17M9 4.5c-1.5 5-1.5 10 0 15M15 4.5c1.5 5 1.5 10 0 15" /></svg>
)
/** Flood: a river meander crossing inundation contours. */
export const IcoFlood = (p: P) => (
  <svg {...base(p)}><path d="M3 15c2.5 0 3-2 5.5-2S12 15 14.5 15 18 13 21 13" /><path d="M3 19c2.5 0 3-2 5.5-2S12 19 14.5 19 18 17 21 17" /><path d="M12 3c-1.5 2.5-3 4.3-3 6a3 3 0 0 0 6 0c0-1.7-1.5-3.5-3-6Z" /></svg>
)
/** Fire: a thermal detection — flame in a sensor reticle. */
export const IcoFire = (p: P) => (
  <svg {...base(p)}><path d="M12 7.5c2 2 3.5 3.6 3.5 5.7a3.5 3.5 0 0 1-7 0c0-1.3.6-2.3 1.5-3.2.2 1 .8 1.6 1.4 1.8-.4-1.6 0-3 .6-4.3Z" /><path d="M3.5 7V3.5H7M17 3.5h3.5V7M20.5 17v3.5H17M7 20.5H3.5V17" /></svg>
)
/** Drought: sun over cracked, dry ground. */
export const IcoDrought = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="8.5" r="3" /><path d="M12 2.5v1.2M6 8.5H4.8M19.2 8.5H18M7.8 4.3l.8.8M16.2 4.3l-.8.8" /><path d="M3 15.5h18M6 15.5l1.5 2.5-1 2.5M13 15.5l-1.2 2 1.7 1.5-.5 1.5M18 15.5l1 2.2" /></svg>
)
/** Land degradation: soil strata with a sprout. */
export const IcoLand = (p: P) => (
  <svg {...base(p)}><path d="M3 13.5c3-1 6 1 9 0s6-1 9 0" /><path d="M3 17c3-1 6 1 9 0s6-1 9 0" strokeDasharray="1.5 2.5" /><path d="M3 20.5c3-1 6 1 9 0s6-1 9 0" /><path d="M12 12.5V7M12 9c0-2 1.6-3.5 4-3.5 0 2.1-1.8 3.5-4 3.5ZM12 10.5c0-1.6-1.3-2.8-3.2-2.8 0 1.7 1.4 2.8 3.2 2.8Z" /></svg>
)

/** The TerraMind mark: an observation aperture. The Earth's limb inside a reticle frame, three swath lines of a
 *  sensor pass across it, and the one observed pixel in signal chartreuse. Works in one colour. */
export function TerraMark({ className, mono = false }: { className?: string; mono?: boolean }) {
  const ink = mono ? 'currentColor' : '#ECE8DF'
  return (
    <svg className={className} viewBox="0 0 40 40" fill="none" aria-hidden>
      <path d="M2 7V2h5M33 2h5v5M38 33v5h-5M7 38H2v-5" stroke={ink} strokeOpacity=".5" strokeWidth="1" />
      <circle cx="20" cy="20" r="12.5" stroke={ink} strokeWidth="1.4" />
      <clipPath id="tm-limb"><circle cx="20" cy="20" r="12.5" /></clipPath>
      <g clipPath="url(#tm-limb)" stroke={ink} strokeWidth="1.1">
        <path d="M4 21.5h32" strokeOpacity=".85" />
        <path d="M4 25.5h32" strokeOpacity=".55" />
        <path d="M4 29.5h32" strokeOpacity=".3" />
      </g>
      <rect x="22.5" y="13.5" width="4" height="4" fill={mono ? 'currentColor' : '#C9F24A'} />
    </svg>
  )
}
