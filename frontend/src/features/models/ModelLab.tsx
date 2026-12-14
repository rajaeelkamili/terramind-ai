import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars } from '../../charts/charts'
import { Async, Callout, EmptyState, MaturityBadge, ModalityTag, Panel, fmt, Mission } from '../../components/ui'
import { useAuth, useExperiments, useFloodAreas, useFloodReport, useJobKinds, useModels } from '../../hooks/useApi'
import { ApiError, post } from '../../services/api'
import type { ModelVersion } from '../../types/api'

const MATURITY_TEXT: Record<string, string> = {
  baseline: 'Transparent reference method',
  experimental: 'Validated on a single case study; not for operational use',
  validated: 'Validated across independent events/regions',
  unavailable: 'Not trained — insufficient labelled data',
}

export default function ModelLab() {
  const models = useModels()
  const exps = useExperiments()
  const areas = useFloodAreas()
  const rep = useFloodReport(areas.data?.find((a) => a.has_model)?.key ?? null)
  const [sel, setSel] = useState<ModelVersion | null>(null)
  const cur = sel ?? models.data?.find((m) => m.maturity === "experimental") ?? models.data?.find((m) => m.maturity !== "unavailable") ?? null

  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Model laboratory</div>
          <h2>Registry, experiments and the multimodal fusion study</h2>
          <p>Each model lists its maturity, modalities, training datasets, validation scheme and limitations. Metrics are copied from recorded experiment runs — nothing is typed in by hand.</p>
        </div>
      </div>
      <Mission k="models" />
      <div className="grid cols-12">
        <Panel className="span-7" title="Model registry">
          <Async q={models} what="models" h={240} empty={(d) => d.length === 0}>{(ms) => (
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Model</th><th>Domain</th><th>Maturity</th><th>Modalities</th><th className="num wrap">Key metric</th></tr></thead>
              <tbody>{ms.map((m) => (
                <tr key={m.id} className={cur?.id === m.id ? 'selected' : ''} style={{ cursor: 'pointer' }} onClick={() => setSel(m)}>
                  <td><div>{m.name}</div><div className="faint mono" style={{ fontSize: 10.5 }}>{m.algorithm} · v{m.version}</div></td><td>{m.domain}</td>
                  <td><MaturityBadge maturity={m.maturity} /></td>
                  <td><div className="row wrap" style={{ gap: 4 }}>{m.modalities.map((x) => <ModalityTag key={x} m={x} />)}</div></td>
                  <td className="num wrap">{keyMetric(m)}</td>
                </tr>))}
              </tbody></table></div>
          )}</Async>
        </Panel>
        <Panel className="span-5" title={cur ? cur.name : 'Model card'} subtitle={cur ? MATURITY_TEXT[cur.maturity] : 'Select a model'}>
          {cur ? (
            <>
              <dl className="kv">
                <dt>Task</dt><dd>{cur.task}</dd><dt>Algorithm</dt><dd>{cur.algorithm}</dd><dt>Run</dt><dd className="mono" style={{ fontSize: 11 }}>{cur.run_id ?? '—'}</dd>
                <dt>Features</dt><dd style={{ fontSize: 11.5 }}>{cur.features.join(', ') || '—'}</dd>
                <dt>Training data</dt><dd>{cur.training_datasets.map((t) => <Link key={t} to={`/data?dataset=${encodeURIComponent(t)}`} className="badge neutral" style={{ marginRight: 4 }}>{t}</Link>)}</dd>
              </dl>
              <div className="divider" />
              <pre className="mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap', color: 'var(--text-2)', margin: 0 }}>{JSON.stringify(cur.metrics, null, 1).slice(0, 1200)}</pre>
              {cur.limitations.length > 0 && <><div className="divider" /><ul style={{ paddingLeft: 18, margin: 0, fontSize: 12, color: 'var(--text-2)' }}>{cur.limitations.map((l) => <li key={l}>{l}</li>)}</ul></>}
            </>
          ) : <EmptyState title="No model selected" />}
        </Panel>

        <Panel className="span-7" title="Multimodal fusion study — flood" subtitle="PR-AUC on spatially held-out blocks (pooled out-of-fold)"
          tools={<Link className="btn sm ghost" to="/flood">Full results →</Link>}>
          {rep.data ? (
            <>
              <Callout>Random-model PR-AUC equals the positive rate: <strong>{fmt(rep.data.data.prevalence, 4)}</strong>. Compare bars to that, not to 1.</Callout>
              <div style={{ height: 10 }} />
              <Bars max={1} err items={[
                ...Object.entries(rep.data.ablation).map(([k, v]) => ({ label: `XGB · ${k}`, value: v.xgboost.pooled_oof.pr_auc, std: v.xgboost.fold_mean_std.pr_auc?.std, color: 'var(--series-1)' })),
                ...Object.entries(rep.data.fusion).map(([k, v]) => ({ label: `fusion · ${k}`, value: v.pooled_oof.pr_auc, std: v.fold_mean_std.pr_auc?.std, color: 'var(--accent)' })),
              ]} />
            </>
          ) : <EmptyState title="Flood experiment not run yet">Start it below (job “flood_experiment”).</EmptyState>}
        </Panel>
        <Panel className="span-5" title="Run a job" subtitle="Ingestion and experiments run in the background worker"><JobLauncher /></Panel>

        <Panel className="span-12" title="Experiment runs" subtitle="Tracked locally (artifacts/experiments) and mirrored to MLflow when configured">
          <Async q={exps} what="experiments" h={160} empty={(d) => d.length === 0}>{(es) => (
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Run</th><th>Experiment</th><th>Status</th><th>Started</th><th>Finished</th><th>Headline metrics</th></tr></thead>
              <tbody>{es.map((e) => (
                <tr key={e.run_id}><td className="mono" style={{ fontSize: 11 }}>{e.run_id}</td><td>{e.experiment} · {e.name}</td><td>{e.status}</td>
                  <td className="mono" style={{ fontSize: 11 }}>{e.started_at?.slice(0, 16)}</td><td className="mono" style={{ fontSize: 11 }}>{e.finished_at?.slice(0, 16)}</td>
                  <td className="mono" style={{ fontSize: 11 }}>{Object.entries(e.metrics).filter(([, v]) => typeof v === 'number').slice(0, 4).map(([k, v]) => `${k}=${(v as number).toFixed(3)}`).join('  ')}</td></tr>))}
              </tbody></table></div>
          )}</Async>
        </Panel>
      </div>
    </div>
  )
}

function keyMetric(m: ModelVersion) {
  const x = m.metrics ?? {}
  if (x.pr_auc !== undefined) return `PR-AUC ${fmt(x.pr_auc, 3)}`
  if (x.spatial_cv_pooled?.pr_auc !== undefined) return `PR-AUC ${fmt(x.spatial_cv_pooled.pr_auc, 3)} (spatial CV)`
  if (x.xgboost_lags?.mae !== undefined) return `MAE ${fmt(x.xgboost_lags.mae, 1)} mm (clim. ${fmt(x.climatology?.mae, 1)})`
  const agr = Object.values(x).find((v: any) => v && typeof v === 'object' && 'iou_vs_optical' in v) as any
  if (agr) return `IoU vs optical ${fmt(agr.iou_vs_optical, 2)}`
  return '—'
}

export function JobLauncher() {
  const { user } = useAuth()
  const kinds = useJobKinds()
  const areas = useFloodAreas()
  const qc = useQueryClient()
  const [kind, setKind] = useState('')
  const m = useMutation({
    mutationFn: (k: string) => post('/jobs', { kind: k, params: k.startsWith('flood') ? { area: areas.data?.[0]?.key ?? 'iriqui_2024' } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }),
  })
  if (!user) return <EmptyState title="Sign in required">Jobs need the analyst role. <Link to="/settings">Sign in →</Link></EmptyState>
  if (user.role === 'viewer') return <EmptyState title="Analyst role required" />
  const k = kind || kinds.data?.[0]?.kind || ''
  return (
    <div className="stack" style={{ gap: 10 }}>
      <select value={k} onChange={(e) => setKind(e.target.value)} aria-label="Job kind">{kinds.data?.map((j) => <option key={j.kind} value={j.kind}>{j.kind}</option>)}</select>
      <div className="faint" style={{ fontSize: 12 }}>{kinds.data?.find((j) => j.kind === k)?.description}</div>
      <button className="btn primary" disabled={!k || m.isPending} onClick={() => m.mutate(k)}><Play />Submit job</button>
      {m.isSuccess && <div className="faint" style={{ fontSize: 12 }}>Queued. Follow it in <Link to="/reports">Reports → Jobs</Link>.</div>}
      {m.error && <div style={{ color: 'var(--critical)', fontSize: 12 }}>{m.error instanceof ApiError ? m.error.message : 'Failed'}</div>}
    </div>
  )
}
