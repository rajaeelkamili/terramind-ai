// Page transitions with the browser's View Transitions API (no dependency). Internal link clicks are taken over:
// the target page is preloaded (capped wait), then the route changes inside document.startViewTransition so the
// browser cross-fades the old and new pages. Skipped when unsupported, under prefers-reduced-motion, for modified
// clicks, new tabs, downloads, external links and same-page anchors: those keep the default behaviour.
import { useEffect, useLayoutEffect } from 'react'
import { useLocation, type NavigateFunction } from 'react-router-dom'
import { preloadPage } from './routes'

const PRELOAD_CAP_MS = 400
// the browser freezes the screen while the update runs: never hold it longer than this
const COMMIT_CAP_MS = 800

// React Router renders navigations as deferred (startTransition) updates, so flushSync cannot force them; the
// transition instead waits until the new location has been committed to the DOM (layout effect below).
let onCommit: ((path: string) => void) | null = null

export function usePageTransitions(navigate: NavigateFunction) {
  const { pathname } = useLocation()
  useLayoutEffect(() => { onCommit?.(pathname) }, [pathname])
  useEffect(() => {
    const doc = document as Document & { startViewTransition?: (cb: () => Promise<void>) => unknown }
    if (!doc.startViewTransition) return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, location.href)
      if (url.origin !== location.origin) return
      if (url.pathname === location.pathname) return // same page (anchors, search changes): no page transition
      e.preventDefault()
      // a link built on a hazard photo (home cards) hands it over: it grows into the photo that opens the page
      const photo = a.querySelector<HTMLElement>('[data-vt-photo]')
      if (photo) photo.style.setProperty('view-transition-name', 'hazard-photo')
      const to = url.pathname + url.search + url.hash
      const ready = Promise.race([preloadPage(url.pathname), new Promise((r) => setTimeout(r, PRELOAD_CAP_MS))])
      const committed = () => new Promise<void>((resolve) => {
        const done = () => { onCommit = null; clearTimeout(timer); resolve() }
        const timer = setTimeout(done, COMMIT_CAP_MS)
        onCommit = (p) => { if (p === url.pathname) done() }
        void navigate(to)
      })
      const swap = () => { doc.startViewTransition!(committed) }
      void ready.then(swap, swap) // a failed preload must not block the navigation
    }
    // capture phase: runs before React Router's own link handler, which then sees defaultPrevented and stands aside
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [navigate])
}
