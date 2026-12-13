import { CheckCircle2, CircleAlert } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Async, Callout, Panel, Stat, fmt, Mission } from '../../components/ui'
import { useAuth, useHealth, useSystem } from '../../hooks/useApi'
import { api } from '../../services/api'

export default function Monitoring() {
  const sys = useSystem()
  const health = useHealth()
  const { user } = useAuth()
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => api<any[]>('/monitoring/audit'), enabled: user?.role === 'admin' })
  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">System monitoring</div>
          <h2>Platform health</h2>
          <p>Technical status of the API, database, worker and data freshness. Prometheus metrics are exposed at <span className="mono">/metrics</span>; Grafana dashboards are provisioned in the Docker stack. This page monitors the software, not the environment.</p>
        </div>
      </div>
      <Mission k="monitoring" />
      <Async q={sys} what="system status" h={300}>{(s) => (
        <div className="grid cols-12">
          <div className="span-3"><Stat label="API status" value={health.data?.status ?? '—'} accent={health.data?.status === 'ok' ? 'var(--good)' : 'var(--warning)'} meta={<span className="faint">v{health.data?.version} · {health.data?.env} · mode {health.data?.data_mode}</span>} /></div>
          <div className="span-3"><Stat label="Uptime" value={fmt(s.uptime_s / 3600, 1)} unit="h" accent="var(--accent)" meta={<span className="faint">{s.database}</span>} /></div>
          <div className="span-3"><Stat label="Requests served" value={s.requests_total.toLocaleString()} accent="var(--series-1)" meta={<span className="faint">{s.server_errors_total} server errors (5xx)</span>} /></div>
          <div className="span-3"><Stat label="Mean latency" value={fmt(s.mean_latency_ms, 1)} unit="ms" accent="var(--series-4)" meta={<span className="faint">since process start</span>} /></div>
          <Panel className="span-6" title="Health checks">
            <table className="data"><tbody>{Object.entries(health.data?.checks ?? {}).map(([k, v]) => (
              <tr key={k}><td style={{ width: 24 }}>{(v as any)?.ok ?? v === 'ok' ? <CheckCircle2 style={{ width: 15, color: 'var(--good)' }} /> : <CircleAlert style={{ width: 15, color: 'var(--warning)' }} />}</td><td>{k}</td><td className="mono" style={{ fontSize: 11 }}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</td></tr>))}
            </tbody></table>
          </Panel>
          <Panel className="span-6" title="Jobs" subtitle={s.jobs_mode}>
            <dl className="kv">{Object.entries(s.jobs).map(([k, v]) => [<dt key={k + 'k'}>{k}</dt>, <dd key={k}>{v}</dd>])}</dl>
            {s.recent_failed_jobs.length > 0 && <><div className="divider" /><div className="faint" style={{ fontSize: 12 }}>Recent failures</div>
              {s.recent_failed_jobs.map((j) => <div key={j.id} style={{ fontSize: 12 }}>#{j.id} {j.kind}: <span style={{ color: 'var(--critical)' }}>{j.error}</span></div>)}</>}
          </Panel>
          <Panel className="span-12" title="Data freshness" subtitle="Age of each catalogued dataset since acquisition">
            <div className="table-wrap" style={{ maxHeight: 320 }}><table className="data">
              <thead><tr><th>Dataset</th><th>Acquired</th><th className="num">Age (h)</th><th>Status</th></tr></thead>
              <tbody>{s.data_freshness.map((f) => (
                <tr key={f.id}><td>{f.name}</td><td className="mono" style={{ fontSize: 11 }}>{f.acquired_at.slice(0, 16)}</td><td className="num">{f.age_hours}</td>
                  <td>{f.stale ? <span className="badge warning">stale — refresh</span> : <span className="badge neutral">ok</span>}</td></tr>))}
              </tbody></table></div>
          </Panel>
          {user?.role === 'admin' && (
            <Panel className="span-12" title="Audit log" subtitle="Last 200 security-relevant actions">
              <Async q={audit} what="audit log" h={120}>{(rows) => (
                <div className="table-wrap" style={{ maxHeight: 300 }}><table className="data">
                  <thead><tr><th>At</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
                  <tbody>{rows.map((a, i) => <tr key={i}><td className="mono" style={{ fontSize: 11 }}>{String(a.at).slice(0, 19)}</td><td>{a.actor}</td><td>{a.action}</td><td>{a.target}</td></tr>)}</tbody>
                </table></div>
              )}</Async>
            </Panel>
          )}
          <div className="span-12"><Callout>{s.note}</Callout></div>
        </div>
      )}</Async>
    </div>
  )
}
