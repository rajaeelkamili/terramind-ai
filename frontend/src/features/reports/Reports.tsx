import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Async, EmptyState, OriginBadge, Panel, Spinner, prettyRegion, Mission } from '../../components/ui'
import { useAuth, useFloodAreas, useJobs, useRegions, useReports } from '../../hooks/useApi'
import { ApiError, api, post } from '../../services/api'
import type { Report } from '../../types/api'

const STATUS_CLASS: Record<string, string> = { succeeded: 'good', failed: 'critical', running: 'warning', queued: 'neutral' }

export default function Reports() {
  const reports = useReports()
  const jobs = useJobs(true)
  const [openId, setOpenId] = useState<number | null>(null)
  const open = useQuery({ queryKey: ['report', openId], queryFn: () => api<Report>(`/reports/${openId}`), enabled: openId !== null })
  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Reports & jobs</div>
          <h2>Structured, evidence-bound reports</h2>
          <p>Reports are assembled from stored analyses and experiment results, section by section, each tagged with its evidence type. They can be printed or saved as PDF from the browser.</p>
        </div>
      </div>
      <Mission k="reports" />
      <div className="grid cols-12">
        <Panel className="span-4" title="New report"><ReportForm onCreated={setOpenId} /></Panel>
        <Panel className="span-8" title="Saved reports">
          <Async q={reports} what="reports" h={160} empty={(d) => d.length === 0}>{(rs) => (
            <div className="table-wrap" style={{ maxHeight: 260 }}><table className="data">
              <thead><tr><th>#</th><th>Title</th><th>Scope</th><th>Created</th></tr></thead>
              <tbody>{rs.map((r) => (
                <tr key={r.id} className={r.id === openId ? 'selected' : ''} style={{ cursor: 'pointer' }} onClick={() => setOpenId(r.id)}>
                  <td>{r.id}</td><td>{r.title}</td><td>{r.scope}: {r.scope_id}</td><td className="mono" style={{ fontSize: 11 }}>{r.created_at.slice(0, 16).replace('T', ' ')}</td></tr>))}
              </tbody></table></div>
          )}</Async>
        </Panel>
        {openId !== null && <div className="span-12"><Async q={open} what="report" h={300}>{(r) => <ReportView r={r} />}</Async></div>}
        <Panel className="span-12" title="Background jobs" subtitle="Refreshes every 3 s">
          <Async q={jobs} what="jobs" h={120} empty={(d) => d.length === 0}>{(js) => (
            <div className="table-wrap" style={{ maxHeight: 360 }}><table className="data">
              <thead><tr><th>#</th><th>Kind</th><th>Status</th><th>Progress</th><th>Created</th><th>Finished</th><th>Error</th></tr></thead>
              <tbody>{js.map((j) => (
                <tr key={j.id}><td>{j.id}</td><td>{j.kind}</td><td><span className={`badge ${STATUS_CLASS[j.status] ?? 'neutral'}`}>{j.status === 'running' && <Spinner />}{j.status}</span></td>
                  <td style={{ fontSize: 12 }}>{j.progress}</td><td className="mono" style={{ fontSize: 11 }}>{j.created_at.slice(0, 19).replace('T', ' ')}</td>
                  <td className="mono" style={{ fontSize: 11 }}>{j.finished_at?.slice(0, 19).replace('T', ' ') ?? '—'}</td><td style={{ fontSize: 11.5, color: 'var(--critical)' }}>{j.error ?? ''}</td></tr>))}
              </tbody></table></div>
          )}</Async>
        </Panel>
      </div>
    </div>
  )
}

function ReportForm({ onCreated }: { onCreated: (id: number) => void }) {
  const { user } = useAuth()
  const regions = useRegions()
  const areas = useFloodAreas()
  const qc = useQueryClient()
  const [scope, setScope] = useState<'region' | 'flood_area'>('region')
  const [id, setId] = useState('')
  const m = useMutation({
    mutationFn: (b: { scope: string; scope_id: string }) => post<Report>('/reports', b),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['reports'] }); onCreated(r.id) },
  })
  if (!user || user.role === 'viewer') return <EmptyState title="Analyst role required">Reading reports is public; creating them needs an analyst account. <Link to="/settings">Sign in →</Link></EmptyState>
  const options = scope === 'region' ? (regions.data ?? []).map((r) => [r.id, r.name]) : (areas.data ?? []).map((a) => [a.key, a.name])
  const sid = id || options[0]?.[0] || ''
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="seg">{([['region', 'Region'], ['flood_area', 'Flood study area']] as const).map(([k, l]) => <button key={k} aria-pressed={scope === k} onClick={() => { setScope(k); setId('') }}>{l}</button>)}</div>
      <select value={sid} onChange={(e) => setId(e.target.value)} aria-label="Scope">{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <button className="btn primary" disabled={!sid || m.isPending} onClick={() => m.mutate({ scope, scope_id: sid })}><FileText />Generate report</button>
      {m.error && <div style={{ color: 'var(--critical)', fontSize: 12 }}>{m.error instanceof ApiError ? m.error.message : 'Failed'}</div>}
    </div>
  )
}

function Value({ v }: { v: any }) {
  if (v === null || v === undefined) return <span className="faint">not available</span>
  if (typeof v === 'number') return <span className="mono">{Number.isInteger(v) ? v : v.toFixed(4)}</span>
  if (typeof v === 'string') return <span>{v}</span>
  if (Array.isArray(v)) return <span>{v.map((x, i) => <span key={i}>{i > 0 && ', '}<Value v={x} /></span>)}</span>
  return <dl className="kv" style={{ margin: '2px 0' }}>{Object.entries(v).map(([k, x]) => [<dt key={k + 'k'}>{k}</dt>, <dd key={k}><Value v={x} /></dd>])}</dl>
}

function ReportView({ r }: { r: Report }) {
  const c = r.content
  return (
    <Panel className="report" title={c.title} subtitle={`Generated ${c.generated_at} · ${c.scope}: ${c.scope_id.includes('-') ? prettyRegion(c.scope_id) : c.scope_id}`}
      tools={<><OriginBadge origin={c.origin === 'real' ? 'derived' : c.origin} /><button className="btn sm ghost" onClick={() => window.print()}><Printer />Print / PDF</button></>}>
      {c.sections.map((s: any) => (
        <section key={s.heading} style={{ marginBottom: 14 }}>
          <h4 style={{ margin: '0 0 6px' }}>{s.heading} <span className="badge neutral" style={{ marginLeft: 6 }}>{s.type}</span></h4>
          {s.body && <p style={{ margin: 0 }}>{s.body}</p>}
          {s.type === 'limitations' ? <ul style={{ paddingLeft: 18, margin: 0 }}>{s.items.map((l: string) => <li key={l}>{l}</li>)}</ul> : s.items && <Value v={s.items} />}
        </section>
      ))}
      {c.run_id && <div className="faint mono" style={{ fontSize: 11 }}>model {c.model_version} · run {c.run_id}</div>}
    </Panel>
  )
}
