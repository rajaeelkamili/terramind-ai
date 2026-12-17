// Count-up display for numbers already formatted by the page (see motion.ts for the rules).
import { useEffect, useRef, useState } from 'react'
import { NUM, isCountable, reducedMotion } from '../../app/motion'

/**
 * Counts up to an already-formatted number (e.g. "210", "−1.83", "0.70", "1,204") once it is on screen.
 * The final frame is exactly the given string; intermediate frames keep its sign, decimals and grouping.
 */
export function CountUp({ text, ms = 1100 }: { text: string; ms?: number }) {
  const m = NUM.exec(text.trim())
  const ref = useRef<HTMLSpanElement>(null)
  const still = !m || reducedMotion()
  const [shown, setShown] = useState(() => (still ? text : zero(m!)))
  useEffect(() => {
    if (!m || still) return
    const node = ref.current
    let raf = 0
    let start = 0
    const target = Number(m[2].replace(/[,  ]/g, '') + (m[3] ? '.' + m[3] : ''))
    const dec = m[3]?.length ?? 0
    const grouped = /[,  ]/.test(m[2])
    const sep = m[2].match(/[,  ]/)?.[0] ?? ','
    const frame = (t: number) => {
      if (!start) start = t
      const p = Math.min(1, (t - start) / ms)
      const e = 1 - Math.pow(1 - p, 4)
      if (p >= 1) { setShown(text); return }
      let s = (target * e).toFixed(dec)
      if (grouped) {
        const [int, frac] = s.split('.')
        s = Number(int).toLocaleString('en-US').replaceAll(',', sep) + (frac ? `.${frac}` : '')
      }
      setShown(m[1] + s)
      raf = requestAnimationFrame(frame)
    }
    const go = () => { raf = requestAnimationFrame(frame) }
    if (!node || !('IntersectionObserver' in window)) { go(); return () => cancelAnimationFrame(raf) }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); go() } })
    io.observe(node)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])
  // screen readers get the real value at all times
  return <span ref={ref} className="countup" aria-label={text}><span aria-hidden>{still ? text : shown}</span></span>
}

function zero(m: RegExpExecArray) {
  return m[1] + '0' + (m[3] ? '.' + '0'.repeat(m[3].length) : '')
}

/** Wraps a value for display: numbers count up, anything else is returned as is. */
export function Live({ v }: { v: React.ReactNode }) {
  if (typeof v === 'number') return <CountUp text={String(v)} />
  if (typeof v === 'string' && isCountable(v)) return <CountUp text={v} />
  return <>{v}</>
}
