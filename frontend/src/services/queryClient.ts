import { QueryClient } from '@tanstack/react-query'
import type { Region } from '../types/api'

export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 } } })

/** Official region name from the loaded /regions list; slug-derived title case until it has loaded. */
export function regionName(id: string): string {
  const r = queryClient.getQueryData<Region[]>(['regions'])?.find((x) => x.id === id)
  return r?.name ?? id.split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ')
}
