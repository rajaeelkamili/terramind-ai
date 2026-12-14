import clsx from 'clsx'
import {
  Activity, BarChart3, Bell, BookOpenText, ChevronsLeft, Clock3, Database, FlaskConical, Lightbulb, MapPin, Menu,
  Satellite, Search, Settings, X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, useDatasets, useHealth, useInsights, useLayers, useRegions } from '../hooks/useApi'
import { IcoAtlas, IcoBriefing, IcoDrought, IcoFire, IcoFlood, IcoLand, TerraMark } from '../components/icons'
import { useI18n } from './i18n'
import { MISSIONS, type MissionKey } from './missions'

export const NAV: { group: string; items: { to: string; key: string; icon: ReactNode; tag?: string }[] }[] = [
  { group: 'g_intel', items: [
    { to: '/', key: 'overview', icon: <IcoBriefing /> },
    { to: '/map', key: 'riskmap', icon: <IcoAtlas /> },
    { to: '/flood', key: 'flood', icon: <IcoFlood />, tag: 'P1' },
    { to: '/fire', key: 'fire', icon: <IcoFire /> },
    { to: '/drought', key: 'drought', icon: <IcoDrought /> },
    { to: '/land', key: 'land', icon: <IcoLand /> },
  ] },
  { group: 'g_explore', items: [
    { to: '/satellite', key: 'satellite', icon: <Satellite /> },
    { to: '/temporal', key: 'temporal', icon: <Clock3 /> },
    { to: '/insights', key: 'insights', icon: <Lightbulb /> },
  ] },
  { group: 'g_science', items: [
    { to: '/data', key: 'data', icon: <Database /> },
    { to: '/models', key: 'models', icon: <FlaskConical /> },
    { to: '/reports', key: 'reports', icon: <BookOpenText /> },
  ] },
  { group: 'g_platform', items: [
    { to: '/monitoring', key: 'monitoring', icon: <Activity /> },
    { to: '/settings', key: 'settings', icon: <Settings /> },
  ] },
]

function GlobalSearch() {
  const { t } = useI18n()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [sel, setSel] = useState(0)
  const regions = useRegions()
  const layers = useLayers()
  const datasets = useDatasets()
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); inputRef.current?.focus() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 2) return []
    const out: { label: string; kind: string; to: string }[] = []
    regions.data?.forEach((r) => r.name.toLowerCase().includes(s) && out.push({ label: r.name, kind: 'region', to: `/temporal?region=${r.id}` }))
    layers.data?.forEach((l) => l.title.toLowerCase().includes(s) && out.push({ label: l.title, kind: 'layer', to: `/map?layer=${encodeURIComponent(l.id)}` }))
    datasets.data?.forEach((d) => d.name.toLowerCase().includes(s) && out.push({ label: d.name, kind: 'dataset', to: `/data?dataset=${encodeURIComponent(d.id)}` }))
    NAV.flatMap((g) => g.items).forEach((i) => t(i.key).toLowerCase().includes(s) && out.push({ label: t(i.key), kind: 'page', to: i.to }))
    return out.slice(0, 12)
  }, [q, regions.data, layers.data, datasets.data, t])
  const go = (to: string) => { nav(to); setQ(''); setOpen(false) }
  return (
    <div className="search" onBlur={() => setTimeout(() => setOpen(false), 150)}>
      <Search />
      <input ref={inputRef} value={q} placeholder={t('search')} aria-label="Global search" onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setSel((v) => Math.min(v + 1, results.length - 1))
          if (e.key === 'ArrowUp') setSel((v) => Math.max(v - 1, 0))
          if (e.key === 'Enter' && results[sel]) go(results[sel].to)
          if (e.key === 'Escape') setOpen(false)
        }} />
      {!q && <kbd>Ctrl K</kbd>}
      {open && q.length >= 2 && (
        <div className="search-results" role="listbox">
          {results.length === 0 && <div className="faint" style={{ padding: 10, fontSize: 12.5 }}>No match for “{q}”.</div>}
          {results.map((r, i) => (
            <button key={r.kind + r.label} role="option" aria-selected={i === sel} onMouseDown={() => go(r.to)}>
              {r.label}<span className="kind">{r.kind}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Notifications() {
  const [open, setOpen] = useState(false)
  const ins = useInsights()
  const items = (ins.data?.insights ?? []).filter((i) => i.severity !== 'info').slice(0, 6)
  return (
    <div style={{ position: 'relative' }}>
      <button className="icon-btn" aria-label="Notifications" onClick={() => setOpen((o) => !o)}>
        <Bell />{items.length > 0 && <span className="dot" />}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Notifications">
          <header>Notable indicators <span className="faint mono" style={{ fontSize: 11 }}>evidence-bound</span></header>
          {items.length === 0 && <div className="state"><p>No warning-level indicators in the current results.</p></div>}
          {items.map((i, k) => (
            <div key={k} className="item">
              <BarChart3 style={{ color: i.severity === 'critical' ? 'var(--critical)' : 'var(--warning)' }} />
              <div>
                <div style={{ fontWeight: 500 }}>{i.title}</div>
                <div className="muted" style={{ fontSize: 12 }}>{i.statement}</div>
                <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>{i.type} · {i.caveat}</div>
              </div>
            </div>
          ))}
          <div className="item" style={{ display: 'block', fontSize: 11.5 }} >
            <span className="faint">These are indicator thresholds on computed results, not official alerts or warnings.</span>
          </div>
        </div>
      )}
    </div>
  )
}

const TITLES: Record<string, [string, string]> = {
  '/': ['overview', '01 · Intelligence'], '/map': ['riskmap', '01 · Atlas workspace'], '/flood': ['flood', '01 · Priority module'], '/fire': ['fire', '01 · Risk domain'],
  '/drought': ['drought', '01 · Risk domain'], '/land': ['land', '01 · Risk domain'], '/satellite': ['satellite', '02 · Exploration'], '/temporal': ['temporal', '02 · Exploration'],
  '/insights': ['insights', '02 · Evidence-bound'], '/data': ['data', '03 · Catalog & provenance'], '/models': ['models', '03 · Experiments & registry'],
  '/reports': ['reports', '03 · Structured outputs'], '/monitoring': ['monitoring', '04 · Technical health'], '/settings': ['settings', '04 · Platform'],
}

/** Extent of the 12 ADM1 regions, computed from data/regions/morocco_adm1.geojson (geoBoundaries). */
const EXTENT = ['20°46′N – 35°55′N', '17°06′W – 1°00′W']

export function Shell() {
  const { t } = useI18n()
  const [collapsed, setCollapsed] = useState(localStorage.getItem('tm.nav') === 'c')
  const [navOpen, setNavOpen] = useState(false)
  const loc = useLocation()
  const health = useHealth()
  const { user } = useAuth()
  const nav = useNavigate()
  const [title, eyebrow] = TITLES[loc.pathname] ?? ['notfound', '']
  const domain = MISSIONS[title as MissionKey]?.domain ?? 'platform'
  const demo = health.data?.data_mode === 'demo'
  const apiOk = health.data?.status === 'ok'
  useEffect(() => { document.title = `${t(title)} · TerraMind` }, [title, t])
  return (
    <div className={clsx('shell', collapsed && 'collapsed', navOpen && 'nav-open')} onClick={(e) => { if (navOpen && e.target === e.currentTarget) setNavOpen(false) }}>
      <aside className="sidebar on-dark" aria-label="Main navigation">
        <NavLink to="/" className="brand" aria-label="TerraMind — briefing">
          <TerraMark className="brand-mark" />
          <div className="brand-text">
            <div className="brand-name">Terra<em>mind</em></div>
            <div className="brand-sub">Living Earth Atlas · MA</div>
          </div>
        </NavLink>
        <nav className="nav" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setNavOpen(false) }}>
          {NAV.map((g, gi) => (
            <div key={g.group}>
              <div className="nav-group"><span className="num">{String(gi + 1).padStart(2, '0')}</span>{t(g.group)}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} title={t(i.key)} className={({ isActive }) => clsx(isActive && 'active')}>
                  {i.icon}<span>{t(i.key)}</span>{i.tag && <em className="nav-tag">{i.tag}</em>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="sidebar-coords" title="Extent of the 12 regional boundaries (geoBoundaries ADM1)">MAR · ADM1 · EPSG:4326<br />{EXTENT[0]}<br />{EXTENT[1]}</div>
          <button className="collapse-btn" onClick={() => { setCollapsed((c) => !c); localStorage.setItem('tm.nav', collapsed ? 'o' : 'c') }} aria-label="Toggle navigation">
            <ChevronsLeft style={{ transform: collapsed ? 'rotate(180deg)' : undefined, transition: 'transform .25s' }} />
            {!collapsed && <span>{t('collapse')}</span>}
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setNavOpen((o) => !o)} aria-label="Open navigation" aria-expanded={navOpen}>
            {navOpen ? <X /> : <Menu />}
          </button>
          <div className="crumbs">
            <span className="eyebrow">{eyebrow}</span>
            <h1>{t(title)}</h1>
          </div>
          <span className="geo-context" title="Geographic scope of every analysis in this workspace"><MapPin />Morocco · 12 regions</span>
          <div className="spacer" />
          <GlobalSearch />
          <span className={clsx('mode-pill', demo && 'demo')} title={demo ? 'Synthetic demonstration datasets only' : 'Results come from real ingested datasets; each result shows its origin'}>
            <i />{demo ? t('demo') : t('real')}
          </span>
          <span className={clsx('mode-pill api', !health.isLoading && !apiOk && 'bad')} title="API status, from /health">
            <i />{health.isLoading ? 'API…' : apiOk ? `API ${health.data!.version}` : 'API offline'}
          </span>
          <Notifications />
          <button className="avatar" onClick={() => nav('/settings')} aria-label="Profile and settings" title={user ? `${user.email} (${user.role})` : 'Sign in'}>
            {user ? user.email.slice(0, 2).toUpperCase() : 'IN'}
          </button>
        </header>
        <main className="content" id="content" data-domain={domain}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
