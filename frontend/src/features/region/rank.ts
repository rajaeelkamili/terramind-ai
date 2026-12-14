// Ranking of the 12 regions on one indicator (region page, "compared" chapter). Pure, unit-tested.
/** 1-based rank of `id` when regions are sorted by `value` (`desc`: largest first); null when it has no value */
export function rankOf(values: Record<string, number | null | undefined>, id: string, desc: boolean): { rank: number; of: number } | null {
  const rows = Object.entries(values).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]))
  rows.sort((a, b) => (desc ? b[1] - a[1] : a[1] - b[1]))
  const i = rows.findIndex(([k]) => k === id)
  return i < 0 ? null : { rank: i + 1, of: rows.length }
}
