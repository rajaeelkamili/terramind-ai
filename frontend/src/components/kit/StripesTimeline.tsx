// PISÉ kit — StripesTimeline: 26 years of national SPI-12 as climate stripes (one stripe per month),
// which is also the time cursor of the drought map. Click or arrow keys pick a month; Play steps the map
// year after year at 0.5×, 1× or 2×. With prefers-reduced-motion there is no playback: the cursor advances
// one year per click ("pas à pas"). The stripes are DERIVED values (SPI from NASA POWER precipitation).
import clsx from 'clsx'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useState } from 'react'
import { reducedMotion } from '../../app/motion'
import { spiColor } from '../../charts/scales'
import { useI18n } from '../../app/i18n'
import { ProvenanceTag } from './ProvenanceTag'

export type Speed = 0.5 | 1 | 2
export interface StripePoint { month: string; value: number | null; n?: number }

const sign = (v: number) => (v < 0 ? '−' : v > 0 ? '+' : '') + Math.abs(v).toFixed(2)

export function StripesTimeline({ series, current, onPick, playing, onToggle, speed, onSpeed, source = 'NASA POWER' }: {
  series: StripePoint[]; current: string | null; onPick: (month: string) => void
  playing: boolean; onToggle: () => void; speed: Speed; onSpeed: (s: Speed) => void; source?: string
}) {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const [hover, setHover] = useState<number | null>(null)
  if (!series.length) return null
  const still = reducedMotion()
  const idx = Math.max(0, series.findIndex((p) => p.month.slice(0, 7) === current))
  const go = (k: number) => onPick(series[Math.max(0, Math.min(series.length - 1, idx + k))].month.slice(0, 7))
  const h = hover === null ? null : series[hover]
  const at = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(series.length - 1, Math.floor(((e.clientX - r.left) / r.width) * series.length)))
  }
  return (
    <figure className="stripes" onPointerLeave={() => setHover(null)}>
      <div className="stripes-strip" role="slider" tabIndex={0} aria-valuemin={0} aria-valuemax={series.length - 1} aria-valuenow={idx} aria-valuetext={current ?? ''}
        aria-label={fr ? 'Frise SPI-12 nationale — choisir le mois affiché sur la carte' : 'National SPI-12 stripes — choose the month shown on the map'}
        onPointerMove={(e) => setHover(at(e))} onClick={(e) => onPick(series[at(e)].month.slice(0, 7))}
        onKeyDown={(e) => {
          const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'PageUp' ? 12 : e.key === 'PageDown' ? -12 : 0
          if (k) { e.preventDefault(); go(k) }
        }}>
        {series.map((p, i) => (
          <i key={p.month} style={{ background: p.value === null ? undefined : spiColor(p.value) }}
            className={clsx(p.value === null && 'nil', hover === i && 'on', current === p.month.slice(0, 7) && 'cur')} />
        ))}
      </div>
      <figcaption>
        <span className="stripes-ctrl">
          {still ? (
            <>
              <button className="play" onClick={() => go(-12)} aria-label={fr ? 'Année précédente' : 'Previous year'}><ChevronLeft /></button>
              <button className="play" onClick={() => go(12)} aria-label={fr ? 'Année suivante' : 'Next year'}><ChevronRight />{fr ? 'Année suivante' : 'Next year'}</button>
            </>
          ) : (
            <>
              <button className={clsx('play', playing && 'on')} onClick={onToggle} aria-pressed={playing} disabled={series.length < 2}>
                {playing ? <Pause /> : <Play />}{playing ? 'Pause' : fr ? 'Lecture' : 'Play'}
              </button>
              <span className="speed" role="group" aria-label={fr ? 'Vitesse' : 'Speed'}>
                {([0.5, 1, 2] as const).map((s) => <button key={s} aria-pressed={speed === s} onClick={() => onSpeed(s)}>{String(s).replace('.', fr ? ',' : '.')}×</button>)}
              </span>
            </>
          )}
        </span>
        <span>{fr ? 'SPI-12 national · un trait par mois' : 'National SPI-12 · one stripe per month'} · <span className="dry">{fr ? 'sec' : 'dry'}</span> / <span className="wet">{fr ? 'humide' : 'wet'}</span></span>
        <span className="stripes-read" aria-live="polite">
          {h ? <>{h.month.slice(0, 7)} · <b>{h.value === null ? (fr ? 'pas de donnée' : 'no data') : sign(h.value)}</b>{h.n != null && <> · {h.n} {fr ? 'régions' : 'regions'}</>}</>
            : `${series[0].month.slice(0, 4)} → ${series.at(-1)!.month.slice(0, 7)}`}
        </span>
        <ProvenanceTag type="derived" source={source} />
      </figcaption>
    </figure>
  )
}
