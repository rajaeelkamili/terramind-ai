// The PISÉ shell. No sidebar: a thin bar with the hazard switch (the product's five main views), a search dialog
// (Ctrl K) and an index sheet listing every page with the question it answers. Pages own the rest of the screen.
import clsx from 'clsx'
import { Bell, CornerDownLeft, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { usePageTransitions } from './viewTransition'
import { regionName } from '../services/queryClient'
import { ProvenanceKey } from '../components/kit'
import { TerraMark } from '../components/icons'
import { useAuth, useDatasets, useHealth, useInsights, useLayers, useRegions } from '../hooks/useApi'
import { useI18n } from './i18n'
import { MISSIONS, type MissionKey } from './missions'

type Item = { to: string; key: MissionKey; short?: string; hazard?: 'flood' | 'fire' | 'drought' | 'land' }
const NAV: { group: string; items: Item[] }[] = [
  { group: 'g_intel', items: [
    { to: '/', key: 'overview', short: 'n_overview' },
    { to: '/flood', key: 'flood', short: 'n_flood', hazard: 'flood' },
    { to: '/fire', key: 'fire', short: 'n_fire', hazard: 'fire' },
    { to: '/drought', key: 'drought', short: 'n_drought', hazard: 'drought' },
    { to: '/land', key: 'land', short: 'n_land', hazard: 'land' },
    { to: '/map', key: 'riskmap' },
  ] },
  { group: 'g_explore', items: [{ to: '/satellite', key: 'satellite' }, { to: '/temporal', key: 'temporal' }, { to: '/insights', key: 'insights' }] },
  { group: 'g_science', items: [{ to: '/data', key: 'data' }, { to: '/models', key: 'models' }, { to: '/reports', key: 'reports' }] },
  { group: 'g_platform', items: [{ to: '/monitoring', key: 'monitoring' }, { to: '/settings', key: 'settings' }] },
]
const ALL = NAV.flatMap((g) => g.items)
const SWITCH = ALL.filter((i) => i.short)

/** Closes on Escape and returns focus to the opener; focus starts inside the sheet. */
function useSheet(open: boolean, close: () => void, first: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    first.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k)
    document.body.classList.add('sheet-open')
    return () => { window.removeEventListener('keydown', k); document.body.classList.remove('sheet-open'); opener?.focus?.() }
  }, [open, close, first])
}

function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const regions = useRegions()
  const layers = useLayers()
  const datasets = useDatasets()
  const input = useRef<HTMLInputElement>(null)
  useSheet(open, onClose, input)
  const results = useMemo(() => {
    // accents ignored on both sides: "draa" finds Drâa-Tafilalet, "sale" finds Rabat-Salé-Kenitra
    const fold = (x: string) => x.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    const s = fold(q.trim())
    const out: { label: string; kind: string; to: string }[] = []
    if (s.length < 2) return out
    ALL.forEach((i) => fold(t(i.key)).includes(s) && out.push({ label: t(i.key), kind: 'page', to: i.to }))
    regions.data?.forEach((r) => fold(r.name).includes(s) && out.push({ label: r.name, kind: 'region', to: `/region/${r.id}` }))
    layers.data?.forEach((l) => fold(l.title).includes(s) && out.push({ label: l.title, kind: 'layer', to: `/map?layer=${encodeURIComponent(l.id)}` }))
    datasets.data?.forEach((d) => fold(d.name).includes(s) && out.push({ label: d.name, kind: 'dataset', to: `/data?dataset=${encodeURIComponent(d.id)}` }))
    return out.slice(0, 14)
  }, [q, regions.data, layers.data, datasets.data, t])
  if (!open) return null
  const go = (to: string) => { void nav(to); setQ(''); onClose() }
  return (
    <div className="sheet-veil" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="search-sheet" role="dialog" aria-modal="true" aria-label={t('searchBtn')}>
        <label className="ss-field">
          <Search aria-hidden />
          <input ref={input} value={q} placeholder={t('search')} aria-label={t('search')} role="combobox" aria-expanded={results.length > 0} aria-controls="ss-results"
            onChange={(e) => { setQ(e.target.value); setSel(0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((v) => Math.min(v + 1, results.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((v) => Math.max(v - 1, 0)) }
              if (e.key === 'Enter' && results[sel]) go(results[sel].to)
            }} />
          <kbd>Esc</kbd>
        </label>
        <div className="ss-results" id="ss-results" role="listbox">
          {q.trim().length < 2 && <p className="ss-hint">{t('ss_hint')}</p>}
          {q.trim().length >= 2 && results.length === 0 && <p className="ss-hint">{t('ss_none')} « {q} ».</p>}
          {results.map((r, i) => (
            <button key={r.kind + r.to} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => go(r.to)}>
              <span className="ss-kind">{r.kind}</span><span className="ss-label">{r.label}</span>{i === sel && <CornerDownLeft aria-hidden />}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function IndexSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useI18n()
  const btn = useRef<HTMLButtonElement>(null)
  useSheet(open, onClose, btn)
  if (!open) return null
  return (
    <div className="sheet-veil" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <nav className="index-sheet" aria-label={t('index')}>
        <div className="is-head"><span>{t('index')}</span><button ref={btn} className="icon-btn" onClick={onClose} aria-label={t('close')}><X /></button></div>
        <div className="is-groups">
          {NAV.map((g) => (
            <div key={g.group} className="is-group">
              <h2>{t(g.group)}</h2>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={onClose} className={clsx(i.hazard && `hz-${i.hazard}`)}>
                  <span className="is-title">{t(i.key)}</span>
                  <span className="is-q">{(MISSIONS[i.key][lang] ?? MISSIONS[i.key].en).question}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </div>
      </nav>
    </div>
  )
}

function Notifications() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const [open, setOpen] = useState(false)
  const ins = useInsights()
  const items = (ins.data?.insights ?? []).filter((i) => i.severity !== 'info').slice(0, 6)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off); window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="notif" ref={ref}>
      <button className="icon-btn" aria-label={fr ? 'Indicateurs notables' : 'Notable indicators'} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Bell />{items.length > 0 && <span className="dot" aria-hidden />}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={fr ? 'Indicateurs notables' : 'Notable indicators'}>
          <header>{fr ? 'Indicateurs notables' : 'Notable indicators'}</header>
          {items.length === 0 && <p className="pop-empty">{fr ? 'Aucun indicateur au-delà des seuils dans les résultats actuels.' : 'No indicator beyond its threshold in the current results.'}</p>}
          {items.map((i, k) => (
            <div key={k} className="pop-item">
              <b>{i.title}</b>
              <span>{i.statement}</span>
              <small>{i.type} · {i.caveat}</small>
            </div>
          ))}
          <footer>{fr ? 'Seuils appliqués à des résultats calculés — pas des alertes officielles.' : 'Thresholds on computed results — not official alerts.'}</footer>
        </div>
      )}
    </div>
  )
}

export function Shell() {
  const { t } = useI18n()
  const loc = useLocation()
  const nav = useNavigate()
  usePageTransitions(nav)
  const health = useHealth()
  const { user } = useAuth()
  const [sheet, setSheet] = useState<'search' | 'index' | null>(null)
  const close = useMemo(() => () => setSheet(null), [])
  const page = ALL.find((i) => (i.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.to)))
  const demo = health.data?.data_mode === 'demo'
  const apiOk = health.data?.status === 'ok'
  const regionId = /^\/region\/([^/]+)/.exec(loc.pathname)?.[1]
  const regionList = useRegions().data // region names come from the API: retitle once they are in
  const knownRegion = !!regionId && !!regionList?.some((r) => r.id === regionId)
  useEffect(() => { document.title = knownRegion ? `${regionName(regionId!)} · TerraMind` : page ? `${t(page.key)} · TerraMind` : 'TerraMind' }, [page, t, regionId, knownRegion])
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSheet('search') } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const secondary = page && !page.short ? page : null
  return (
    <div className={clsx('app', page?.hazard && `hz-${page.hazard}`)}>
      <a className="skip" href="#main">{t('skip')}</a>
      <header className="bar">
        <NavLink to="/" className="brand" aria-label="TerraMind">
          <TerraMark className="brand-mark" />
          <span className="brand-name">TerraMind</span>
          <span className="brand-sub">{t('brand_sub')}</span>
        </NavLink>
        <nav className="switch" aria-label={t('g_hazards')}>
          {SWITCH.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => clsx(i.hazard && `hz-${i.hazard}`, isActive && 'on')}>
              {i.hazard && <i className="sw-chip" aria-hidden />}{t(i.short!)}
            </NavLink>
          ))}
        </nav>
        <div className="bar-right">
          {secondary && <span className="bar-page">{t(secondary.key)}</span>}
          <NavLink to="/map" className={({ isActive }) => clsx('bar-link', isActive && 'on')}>{t('map')}</NavLink>
          <button className="bar-search" onClick={() => setSheet('search')} aria-label={t('searchBtn')}><Search aria-hidden /><span>{t('searchBtn')}</span><kbd>Ctrl K</kbd></button>
          <span className={clsx('status', demo && 'demo', !health.isLoading && !apiOk && 'down')} title="/health">
            <i aria-hidden />{health.isLoading ? 'API…' : !apiOk ? t('api_down') : demo ? t('demo') : t('real')}
          </span>
          <Notifications />
          <button className="avatar" onClick={() => nav('/settings')} aria-label={t('account')} title={user ? `${user.email} (${user.role})` : t('signin')}>
            {user ? user.email.slice(0, 2).toUpperCase() : '—'}
          </button>
          <button className="index-btn" onClick={() => setSheet('index')} aria-label={t('menu')} aria-haspopup="dialog"><span className="ib-lines" aria-hidden><i /><i /><i /></span><span className="ib-t">{t('index')}</span></button>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <div className="route" key={loc.pathname}><Outlet /></div>
      </main>
      <footer className="foot">
        <ProvenanceKey />
        <span>{t('foot_note')}</span>
      </footer>
      <SearchSheet open={sheet === 'search'} onClose={close} />
      <IndexSheet open={sheet === 'index'} onClose={close} />
    </div>
  )
}

