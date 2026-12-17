// View state kept in the address, so a copied link, a reload or the Back button opens the same view. Defaults are left
// out (a plain /fire stays /fire) and anything unknown in a hand-edited or outdated link falls back to the default.
// Writes replace the current history entry: scrolling through chapters must not bury the previous page under Back.
import { useCallback, useReducer } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** marks navigations made by the page itself, as opposed to a link or Back/Forward (see Stage) */
export const OWN_WRITE = { viewState: true }
export const isOwnWrite = (state: unknown) => !!(state as { viewState?: boolean } | null)?.viewState

export type UrlPatch = Record<string, string | null>

/** The query string now, and a setter that changes several keys in one write (null removes a key). */
export function useUrlQuery(): [URLSearchParams, (patch: UrlPatch) => void] {
  const loc = useLocation()
  const navigate = useNavigate()
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  // The router publishes navigations as deferred updates; the address itself changes at once. Reading it directly
  // keeps controls immediate, and two writes in a row never overwrite each other. A page being left keeps its own query.
  const search = window.location.pathname === loc.pathname ? window.location.search : loc.search
  const set = useCallback((patch: UrlPatch) => {
    if (window.location.pathname !== loc.pathname) return // late event from a page that is being left
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) if (v === null) next.delete(k); else next.set(k, v)
    const q = next.toString()
    if (q === new URLSearchParams(window.location.search).toString()) return
    void navigate({ pathname: loc.pathname, search: q ? `?${q}` : '', hash: window.location.hash }, { replace: true, state: OWN_WRITE })
    refresh()
  }, [navigate, loc.pathname])
  return [new URLSearchParams(search), set]
}

/** One value among a fixed list, stored under `key`; the first option is the default. */
export function useUrlChoice<T extends string>(key: string, options: readonly T[]): [T, (v: T) => void] {
  const [query, set] = useUrlQuery()
  const raw = query.get(key) as T | null
  const value = raw !== null && options.includes(raw) ? raw : options[0]
  const first = options[0]
  return [value, useCallback((v: T) => set({ [key]: v === first ? null : v }), [set, key, first])]
}

/** A free value (region id, layer id, month). The caller checks it against the data once loaded. */
export function useUrlValue(key: string): [string | null, (v: string | null) => void] {
  const [query, set] = useUrlQuery()
  return [query.get(key) || null, useCallback((v: string | null) => set({ [key]: v }), [set, key])]
}
