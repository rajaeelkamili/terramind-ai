import { AlertTriangle, Eye, FlaskConical, Gauge, Info } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Async, Callout, OriginBadge, Panel, Mission } from '../../components/ui'
import { useInsights } from '../../hooks/useApi'
import type { Insight } from '../../types/api'

const TYPE: Record<Insight['type'], { label: string; origin: string; icon: React.ReactNode }> = {
  observation: { label: 'Observation', origin: 'observed', icon: <Eye /> },
  indicator: { label: 'Indicator', origin: 'derived', icon: <Gauge /> },
  model_estimate: { label: 'Model estimate', origin: 'model', icon: <FlaskConical /> },
  experiment: { label: 'Experiment result', origin: 'model', icon: <FlaskConical /> },
}

export default function Insights() {
  const q = useInsights()
  const [filter, setFilter] = useState<string>('all')
  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">AI insights · evidence-bound</div>
          <h2>Statements generated only from computed evidence</h2>
          <p>Each insight is produced by deterministic rules over ingested data and recorded experiments, and shows the exact evidence and source datasets it rests on. No language model writes numbers here; if evidence is missing, the insight is listed as unavailable instead of being guessed.</p>
        </div>
      </div>
      <Mission k="insights" />
      <Async q={q} what="insights" h={300}>{(d) => {
        const domains = ['all', ...Array.from(new Set(d.insights.map((i) => i.domain)))]
        const list = d.insights.filter((i) => filter === 'all' || i.domain === filter)
        return (
          <>
            <div className="row wrap" style={{ marginBottom: 12 }}>
              {domains.map((k) => <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{k}</button>)}
              <span className="faint" style={{ marginLeft: 'auto', fontSize: 12 }}>generated {d.generated_at.slice(0, 16).replace('T', ' ')} UTC · {d.method}</span>
            </div>
            <div className="grid cols-12">
              {list.map((i, n) => (
                <Panel key={n} className="span-6" title={<span className="row" style={{ gap: 8 }}>{i.severity !== 'info' ? <AlertTriangle style={{ width: 15, color: i.severity === 'critical' ? 'var(--critical)' : 'var(--warning)' }} /> : <Info style={{ width: 15, color: 'var(--text-3)' }} />}{i.title}</span>}
                  tools={<span className="row" style={{ gap: 6 }}><span className="badge neutral">{TYPE[i.type].label}</span><OriginBadge origin={TYPE[i.type].origin} /></span>}
                  foot={<span className="row wrap" style={{ gap: 6 }}>{i.source_datasets.map((s) => <Link key={s} className="badge neutral" to={`/data?dataset=${encodeURIComponent(s)}`}>{s}</Link>)}</span>}>
                  <p style={{ marginTop: 0 }}>{i.statement}</p>
                  {i.caveat && <p className="faint" style={{ fontSize: 12 }}><strong>Caveat:</strong> {i.caveat}</p>}
                  <details><summary className="faint" style={{ fontSize: 12, cursor: 'pointer' }}>Evidence</summary><pre className="mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap', color: 'var(--text-2)' }}>{JSON.stringify(i.evidence, null, 2)}</pre></details>
                  {i.region_id && <Link to={`/temporal?region=${i.region_id}`} style={{ fontSize: 12 }}>Open region time series →</Link>}
                </Panel>
              ))}
            </div>
            {d.unavailable.length > 0 && <div style={{ marginTop: 16 }}><Callout kind="warning"><strong>Not available:</strong><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{d.unavailable.map((u) => <li key={u}>{u}</li>)}</ul></Callout></div>}
          </>
        )
      }}</Async>
    </div>
  )
}
