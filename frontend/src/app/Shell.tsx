import clsx from 'clsx'
import {
  Activity, BarChart3, Bell, BookOpenText, BrainCircuit, ChevronsLeft, Clock3, CloudRain, Database, Flame, FlaskConical, Globe2,
  LayoutDashboard, Mountain, Satellite, Search, Settings, Sprout, Waves,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, useDatasets, useHealth, useInsights, useLayers, useRegions } from '../hooks/useApi'
import { useI18n } from './i18n'

export const NAV: { group: string; items: { to: string; key: string; icon: ReactNode; tag?: string }[] }[] = [
  { group: 'g_intel', items: [
    { to: '/', key: 'overview', icon: <LayoutDashboard /> },
    { to: '/map', key: 'riskmap', icon: <Globe2 /> },
    { to: '/flood', key: 'flood', icon: <Waves />, tag: 'P1' },
    { to: '/fire', key: 'fire', icon: <Flame /> },
    { to: '/drought', key: 'drought', icon: <CloudRain /> },
    { to: '/land', key: 'land', icon: <Sprout /> },
  ] },
  { group: 'g_explore', items: [
    { to: '/satellite', key: 'satellite', icon: <Satellite /> },
    { to: '/temporal', key: 'temporal', icon: <Clock3 /> },
    { to: '/insights', key: 'insights', icon: <BrainCircuit /> },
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

function Logo() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="22" fill="none" stroke="#18C6B0" strokeWidth="3" />
      <path d="M10 32h44M32 10c-8 8-8 36 0 44M32 10c8 8 8 36 0 44" fill="none" stroke="#38BDF8" strokeWidth="2" opacity=".7" />
      <circle cx="43" cy="22" r="4.5" fill="#F5B942" />
    </svg>
  )
}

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
  '/': ['overview', 'Intelligence'], '/map': ['riskmap', 'Geospatial workspace'], '/flood': ['flood', 'Priority module'], '/fire': ['fire', 'Risk domain'],
  '/drought': ['drought', 'Risk domain'], '/land': ['land', 'Risk domain'], '/satellite': ['satellite', 'Exploration'], '/temporal': ['temporal', 'Exploration'],
  '/insights': ['insights', 'Evidence-bound'], '/data': ['data', 'Catalog & provenance'], '/models': ['models', 'Experiments & registry'],
  '/reports': ['reports', 'Structured outputs'], '/monitoring': ['monitoring', 'Technical health'], '/settings': ['settings', 'Platform'],
}

export function Shell() {
  const { t } = useI18n()
  const [collapsed, setCollapsed] = useState(localStorage.getItem('tm.nav') === 'c')
  const loc = useLocation()
  const health = useHealth()
  const { user } = useAuth()
  const nav = useNavigate()
  const [title, eyebrow] = TITLES[loc.pathname] ?? ['notfound', '']
  const demo = health.data?.data_mode === 'demo'
  useEffect(() => { document.title = `${t(title)} · TerraMind AI` }, [title, t])
  return (
    <div className={clsx('shell', collapsed && 'collapsed')}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <Logo />
          <div className="brand-text">
            <div className="brand-name">Terra<em>Mind</em> AI</div>
            <div className="brand-sub">Earth Observation Intelligence</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="nav-group">{t(g.group)}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} title={t(i.key)} className={({ isActive }) => clsx(isActive && 'active')}>
                  {i.icon}<span>{t(i.key)}</span>{i.tag && <em className="nav-tag">{i.tag}</em>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="collapse-btn" onClick={() => { setCollapsed((c) => !c); localStorage.setItem('tm.nav', collapsed ? 'o' : 'c') }} aria-label="Toggle navigation">
            <ChevronsLeft style={{ transform: collapsed ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />
            {!collapsed && <span>{t('collapse')}</span>}
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span className="eyebrow">{eyebrow}</span>
            <h1>{t(title)}</h1>
          </div>
          <div className="spacer" />
          <GlobalSearch />
          <span className={clsx('mode-pill', demo && 'demo')} title={demo ? 'Synthetic demonstration datasets only' : 'Results come from real ingested datasets; each result shows its origin'}>
            <i />{demo ? t('demo') : t('real')}
          </span>
          <span className="mode-pill" title="API status">
            <Mountain style={{ width: 13, height: 13 }} />
            {health.isLoading ? 'API…' : health.data?.status === 'ok' ? `API ${health.data.version}` : 'API offline'}
          </span>
          <Notifications />
          <button className="avatar" onClick={() => nav('/settings')} aria-label="Profile and settings" title={user ? `${user.email} (${user.role})` : 'Sign in'}>
            {user ? user.email.slice(0, 2).toUpperCase() : 'IN'}
          </button>
        </header>
        <main className="content" id="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
