// The drought time cursor shared by the main map and the Drought page: holds the displayed month, fetches the
// regional indicator map for it, and plays the stored months year after year (12-month steps) at 0.5×, 1× or 2×.
// Playback waits for each month's values before moving on and prefetches the next steps. Data only — no styling.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import type { Speed } from '../components/kit/StripesTimeline'
import { api } from '../services/api'

export type Indicator = 'spi3' | 'spi12' | 't_anom'
type IndMap = { month: string; values: Record<string, number>; available_months: string[] }
const BASE_MS = 700

export function useSpiTimeline(indicator: Indicator, enabled = true) {
  const [month, setMonth] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>(1)
  const qc = useQueryClient()
  const url = (m: string | null) => `/drought/indicator-map?indicator=${indicator}${m ? `&month=${m}` : ''}`
  const q = useQuery({ queryKey: ['ind-map', indicator, month], queryFn: () => api<IndMap>(url(month)), enabled, placeholderData: (p) => p })
  const months = useMemo(() => q.data?.available_months ?? [], [q.data?.available_months])
  const idx = months.indexOf(q.data?.month ?? '')
  const atEnd = idx >= months.length - 1
  const isPlaying = playing && enabled && !atEnd
  useEffect(() => {
    if (!isPlaying || q.isFetching || idx < 0) return
    ;[1, 2, 3].forEach((k) => { const m = months[idx + 12 * k]; if (m) qc.prefetchQuery({ queryKey: ['ind-map', indicator, m], queryFn: () => api(url(m)) }) })
    const id = window.setTimeout(() => setMonth(months[Math.min(months.length - 1, idx + 12)]), BASE_MS / speed)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, q.isFetching, idx, months, indicator, speed])
  const toggle = () => {
    if (isPlaying) { setPlaying(false); return }
    if (atEnd || idx < 0) setMonth(months[0])
    setPlaying(true)
  }
  const pick = (m: string) => { setPlaying(false); setMonth(m) }
  return { query: q, data: q.data, month: q.data?.month ?? null, months, idx, isPlaying, toggle, pick, speed, setSpeed, stop: () => setPlaying(false) }
}
