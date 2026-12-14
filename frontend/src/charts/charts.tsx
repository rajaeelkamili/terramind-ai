// Hand-built SVG charts following the dataviz method: thin 2px lines, recessive grid, one y-axis,
// crosshair + tooltip on hover, legend for >= 2 series, text in text tokens (never series colour).
import { useMemo, useRef, useState, type ReactNode } from 'react'

export interface Series { key: string; label: string; color: string; values: (number | null)[]; dashed?: boolean }

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const obs = useRef<ResizeObserver | null>(null)
  const setRef = (el: HTMLDivElement | null) => {
    ;(ref as React.MutableRefObject<HTMLDivElement | null>).current = el
    obs.current?.disconnect()
    if (el && typeof ResizeObserver !== 'undefined') {
      obs.current = new ResizeObserver((e) => setW(Math.max(240, e[0].contentRect.width)))
      obs.current.observe(el)
    }
  }
  return { setRef, w }
}

function niceTicks(min: number, max: number, n = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min || 0]
  const step0 = (max - min) / n
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10))
  return out
}

/** ISO dates on an axis read as « janv. 2012 » / « Jan 2012 » (or just the year on 1 January); other labels pass through. */
function dateTick(s: string) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s)
  if (!m) return s
  if (m[2] === '01' && (!m[3] || m[3] === '01')) return m[1]
  const lang = typeof document !== 'undefined' ? document.documentElement.lang || 'en' : 'en'
  return new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(+m[1], +m[2] - 1, 1)))
}

export function LineChart({
  x, series, height = 240, yLabel, zeroLine, bands, formatX = dateTick, formatY = (v) => v.toFixed(2), area, annotations,
}: {
  /** editorial call-outs pinned to a data point of series 0 (index into x) */
  annotations?: { i: number; label: string; align?: 'left' | 'right'; row?: number }[]
  x: string[]; series: Series[]; height?: number; yLabel?: string; zeroLine?: boolean
  bands?: { from: number; to: number; color: string; label?: string }[]; formatX?: (s: string) => string; formatY?: (v: number) => string; area?: boolean
}) {
  const { setRef, w } = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const rows = annotations?.length ? Math.max(...annotations.map((a) => a.row ?? 0)) + 1 : 0
  const m = { l: 44, r: 14, t: rows ? 18 + rows * 14 : 10, b: 26 }
  const iw = w - m.l - m.r
  const ih = height - m.t - m.b
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null && Number.isFinite(v))
  let lo = Math.min(...all, zeroLine ? 0 : Infinity)
  let hi = Math.max(...all, zeroLine ? 0 : -Infinity)
  if (bands) for (const b of bands) { lo = Math.min(lo, Math.max(b.from, -3)); hi = Math.max(hi, Math.min(b.to, 3)) }
  if (!all.length) { lo = 0; hi = 1 }
  const pad = (hi - lo) * 0.06 || 1
  lo -= area ? 0 : pad
  hi += pad
  const sx = (i: number) => m.l + (x.length <= 1 ? iw / 2 : (i / (x.length - 1)) * iw)
  const sy = (v: number) => m.t + ih - ((v - lo) / (hi - lo)) * ih
  const ticks = niceTicks(lo, hi, 4)
  const xTickEvery = Math.max(1, Math.ceil(x.length / Math.max(2, Math.floor(iw / 90))))
  const paths = useMemo(
    () => series.map((s) => {
      let d = ''
      let pen = false
      s.values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) { pen = false; return }
        d += `${pen ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`
        pen = true
      })
      return d
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, w, lo, hi, x.length],
  )
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.target as SVGRectElement).getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left) / r.width) * (x.length - 1))
    setHover(Math.min(x.length - 1, Math.max(0, i)))
  }
  return (
    <div className="chart" ref={setRef}>
      {series.length > 1 && (
        <div className="legend" style={{ marginBottom: 8 }}>
          {series.map((s) => (
            <span key={s.key}><i className="swatch" style={{ background: s.color, height: 3, width: 14, borderRadius: 2 }} />{s.label}</span>
          ))}
        </div>
      )}
      <svg width={w} height={height} role="img" aria-label={`${series.map((s) => s.label).join(', ')} over time`}>
        {bands?.map((b, i) => (
          <rect key={i} x={m.l} width={iw} y={sy(Math.min(b.to, hi))} height={Math.max(0, sy(Math.max(b.from, lo)) - sy(Math.min(b.to, hi)))} fill={b.color} />
        ))}
        <g className="axis">
          {ticks.map((t) => (
            <g key={t}>
              <line className="gridline" x1={m.l} x2={w - m.r} y1={sy(t)} y2={sy(t)} />
              <text x={m.l - 8} y={sy(t) + 3.5} textAnchor="end">{formatY(t)}</text>
            </g>
          ))}
          {x.map((lbl, i) => i % xTickEvery === 0 && (
            <text key={lbl + i} x={sx(i)} y={height - 6} textAnchor="middle">{formatX(lbl)}</text>
          ))}
          {yLabel && <text x={4} y={m.t + 2} textAnchor="start" style={{ fontSize: 10 }} transform={`rotate(-90 ${10} ${m.t + ih / 2})`} dx={-ih / 2}>{yLabel}</text>}
        </g>
        {zeroLine && lo < 0 && hi > 0 && <line x1={m.l} x2={w - m.r} y1={sy(0)} y2={sy(0)} stroke="var(--text-3)" strokeWidth={1} />}
        {area && series[0] && (
          <path d={`${paths[0]}L${sx(x.length - 1)},${sy(Math.max(lo, 0))}L${sx(0)},${sy(Math.max(lo, 0))}Z`} fill={series[0].color} opacity={0.12} />
        )}
        {series.map((s, k) => (
          <path key={s.key + w} d={paths[k]} fill="none" stroke={s.color} strokeWidth={k === 0 ? 1.8 : 1.5} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round"
            className={s.dashed ? undefined : 'series-line'} pathLength={s.dashed ? undefined : 1} />
        ))}
        {annotations?.map((a) => {
          const v = series[0]?.values[a.i]
          if (v === null || v === undefined || !Number.isFinite(v)) return null
          const cx = sx(a.i), cy = sy(v), right = a.align === 'right' || (a.align !== 'left' && cx > w * 0.6)
          return (
            <g key={a.i + a.label} className="annot">
              <line x1={cx} x2={cx} y1={cy - 6} y2={12 + (a.row ?? 0) * 14 - 2} />
              <circle cx={cx} cy={cy} r={3.5} fill="var(--surface-1)" stroke="var(--text-1)" strokeWidth={1.2} />
              <text x={right ? cx - 6 : cx + 6} y={12 + (a.row ?? 0) * 14} textAnchor={right ? 'end' : 'start'}>{a.label}</text>
            </g>
          )
        })}
        {hover !== null && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={m.t} y2={m.t + ih} stroke="var(--text-3)" strokeDasharray="2 3" />
            {series.map((s) => s.values[hover] !== null && Number.isFinite(s.values[hover] as number) && (
              <circle key={s.key} cx={sx(hover)} cy={sy(s.values[hover] as number)} r={4.5} fill={s.color} stroke="var(--surface-1)" strokeWidth={2} />
            ))}
          </g>
        )}
        <rect x={m.l} y={m.t} width={iw} height={ih} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: Math.min(Math.max(sx(hover), 90), w - 90), top: m.t + 6 }}>
          <div className="t-title">{x[hover]}</div>
          {series.map((s) => (
            <div className="t-row" key={s.key}>
              <i className="swatch" style={{ background: s.color }} />
              {s.label}
              <b>{s.values[hover] === null || s.values[hover] === undefined ? '—' : formatY(s.values[hover] as number)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function Bars({ items, max, format = (v) => v.toFixed(3), err }: {
  items: { label: ReactNode; value: number | null; color: string; sub?: ReactNode; std?: number }[]; max?: number; format?: (v: number) => string; err?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const mx = max ?? Math.max(...items.map((i) => i.value ?? 0), 1e-9)
  return (
    <div role="list">
      {items.map((it, i) => (
        <div key={i} className="mbar-row" role="listitem" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ opacity: hover !== null && hover !== i ? 0.6 : 1 }}>
          <div className="name">{it.label}{it.sub && <div className="faint" style={{ fontSize: 11 }}>{it.sub}</div>}</div>
          <div className="mbar-track">
            <div className="mbar-fill" style={{ width: `${((it.value ?? 0) / mx) * 100}%`, background: it.color }} />
            {err && it.std !== undefined && it.value !== null && (
              <div className="mbar-err" style={{ left: `${(Math.max(0, it.value - it.std) / mx) * 100}%`, width: `${((2 * it.std) / mx) * 100}%` }} title={`± ${it.std.toFixed(3)} across folds`} />
            )}
          </div>
          <div className="mono" style={{ textAlign: 'right', fontSize: 12.5 }}>{it.value === null ? '—' : format(it.value)}</div>
        </div>
      ))}
    </div>
  )
}

export function Calibration({ bins, size = 220 }: { bins: { mean_predicted: number; observed_frequency: number; count: number }[]; size?: number }) {
  const m = 30
  const s = (v: number) => m + v * (size - m - 8)
  const yy = (v: number) => size - m - v * (size - m - 8)
  const [hover, setHover] = useState<number | null>(null)
  const maxN = Math.max(...bins.map((b) => b.count), 1)
  return (
    <div className="chart" style={{ width: size }}>
      <svg width={size} height={size} role="img" aria-label="Reliability diagram">
        <g className="axis">
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line className="gridline" x1={s(0)} x2={s(1)} y1={yy(t)} y2={yy(t)} />
              <text x={m - 6} y={yy(t) + 3} textAnchor="end">{t}</text>
              <text x={s(t)} y={size - m + 14} textAnchor="middle">{t}</text>
            </g>
          ))}
        </g>
        <line x1={s(0)} y1={yy(0)} x2={s(1)} y2={yy(1)} stroke="var(--text-3)" strokeDasharray="4 4" />
        <path d={bins.map((b, i) => `${i ? 'L' : 'M'}${s(b.mean_predicted)},${yy(b.observed_frequency)}`).join('')} fill="none" stroke="var(--series-1)" strokeWidth={2} />
        {bins.map((b, i) => (
          <circle key={i} cx={s(b.mean_predicted)} cy={yy(b.observed_frequency)} r={4 + 4 * Math.sqrt(b.count / maxN)} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
        <text x={s(0.5)} y={size - 2} textAnchor="middle" style={{ fill: 'var(--text-3)', fontSize: 10 }}>mean predicted probability</text>
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: s(bins[hover].mean_predicted), top: yy(bins[hover].observed_frequency) }}>
          <div className="t-row">predicted <b>{bins[hover].mean_predicted.toFixed(3)}</b></div>
          <div className="t-row">observed <b>{bins[hover].observed_frequency.toFixed(3)}</b></div>
          <div className="t-row">pixels <b>{bins[hover].count.toLocaleString()}</b></div>
        </div>
      )}
    </div>
  )
}

export function Sparkline({ values, color = 'var(--accent)', w = 120, h = 30 }: { values: (number | null)[]; color?: string; w?: number; h?: number }) {
  const v = values.filter((x): x is number => x !== null)
  if (v.length < 2) return null
  const lo = Math.min(...v), hi = Math.max(...v)
  const d = values.map((x, i) => (x === null ? '' : `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - lo) / (hi - lo || 1)) * (h - 4)).toFixed(1)}`)).join('')
  return <svg width={w} height={h} aria-hidden><path d={d} fill="none" stroke={color} strokeWidth={1.6} /></svg>
}

export function ColumnBars({ data, color = 'var(--series-1)', height = 140, format = (v: number) => String(v) }: { data: { label: string; value: number }[]; color?: string; height?: number; format?: (v: number) => string }) {
  const { setRef, w } = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const m = { l: 30, b: 22, t: 8 }
  const mx = Math.max(...data.map((d) => d.value), 1)
  const bw = (w - m.l) / Math.max(data.length, 1)
  const ih = height - m.b - m.t
  return (
    <div className="chart" ref={setRef}>
      <svg width={w} height={height} role="img" aria-label="Bar chart">
        <g className="axis">
          {niceTicks(0, mx, 3).map((t) => (
            <g key={t}><line className="gridline" x1={m.l} x2={w} y1={m.t + ih - (t / mx) * ih} y2={m.t + ih - (t / mx) * ih} /><text x={m.l - 6} y={m.t + ih - (t / mx) * ih + 3} textAnchor="end">{t}</text></g>
          ))}
          {data.map((d, i) => (i % Math.ceil(data.length / 8) === 0 ? <text key={d.label} x={m.l + i * bw + bw / 2} y={height - 6} textAnchor="middle">{d.label}</text> : null))}
        </g>
        {data.map((d, i) => {
          const bh = (d.value / mx) * ih
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={m.l + i * bw} y={m.t} width={bw} height={ih} fill="transparent" />
              <path d={`M${m.l + i * bw + 1},${m.t + ih} v${-Math.max(0, bh - 4)} q0,-4 4,-4 h${Math.max(0, bw - 10)} q4,0 4,4 v${Math.max(0, bh - 4)} z`} fill={color} opacity={hover === null || hover === i ? 1 : 0.55} />
            </g>
          )
        })}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: m.l + hover * bw + bw / 2, top: m.t + ih - (data[hover].value / mx) * ih }}>
          <div className="t-title">{data[hover].label}</div><div className="t-row">value <b>{format(data[hover].value)}</b></div>
        </div>
      )}
    </div>
  )
}
