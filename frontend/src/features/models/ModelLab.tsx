// Model lab — the registry as a set of model cards (each states its maturity in words), the flood fusion study
// against its random baseline, the job launcher and the tracked runs. Metrics come from recorded runs only.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Play } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars } from '../../charts/charts'
import { Dossier, PageHead, ProvenanceTag, Sec } from '../../components/kit'
import { Async, Callout, MaturityBadge, ModalityTag, fmt, useMission } from '../../components/ui'
import { useAuth, useExperiments, useFloodAreas, useFloodReport, useJobKinds, useModels } from '../../hooks/useApi'
import { ApiError, post } from '../../services/api'
import type { ModelVersion } from '../../types/api'
import { useI18n } from '../../app/i18n'

const MATURITY_TEXT: Record<string, { en: string; fr: string }> = {
  baseline: { en: 'Transparent reference method', fr: 'Méthode de référence transparente' },
  experimental: { en: 'Validated on a single case study; not for operational use', fr: 'Validé sur une seule étude de cas ; pas pour un usage opérationnel' },
  validated: { en: 'Validated across independent events/regions', fr: 'Validé sur des événements/régions indépendants' },
  unavailable: { en: 'Not trained — insufficient labelled data', fr: 'Non entraîné — données étiquetées insuffisantes' },
}

export default function ModelLab() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('models')
  const models = useModels()
  const exps = useExperiments()
  const areas = useFloodAreas()
  const rep = useFloodReport(areas.data?.find((a) => a.has_model)?.key ?? null)
  const [selId, setSelId] = useState<string | null>(null)
  const cur = models.data?.find((m) => m.id === selId) ?? models.data?.find((m) => m.maturity === 'experimental') ?? models.data?.find((m) => m.maturity !== 'unavailable') ?? null
  const sections = [
    { id: 'registry', label: fr ? 'Registre' : 'Registry' },
    { id: 'fusion', label: fr ? 'Étude de fusion' : 'Fusion study' },
    { id: 'jobs', label: fr ? 'Lancer' : 'Run' },
    { id: 'runs', label: fr ? 'Exécutions' : 'Runs' },
  ]

  return (
    <Dossier sections={sections} head={<PageHead kicker={fr ? 'Laboratoire de modèles' : 'Model lab'}
      title={fr ? <>Nos modèles, <em>sans bluff</em></> : <>Our models, <em>no bluffing</em></>}
      lede={fr ? 'Chaque modèle indique sa maturité, ses modalités, ses données d’entraînement, son schéma de validation et ses limites. Les métriques sont copiées des exécutions enregistrées — rien n’est saisi à la main.' : 'Each model states its maturity, modalities, training data, validation scheme and limitations. Metrics are copied from recorded runs — nothing is typed in by hand.'}
      question={mission.question} />}>
      <Sec id="registry" title={fr ? 'Registre des modèles' : 'Model registry'}>
        <Async q={models} what={fr ? 'les modèles' : 'models'} h={240} empty={(d) => d.length === 0}>{(ms) => (
          <div className="register">
            <div className="register-list" role="listbox" aria-label={fr ? 'Modèles' : 'Models'}>
              {ms.map((m) => (
                <button key={m.id} role="option" aria-selected={cur?.id === m.id} className={clsx(cur?.id === m.id && 'on')} onClick={() => setSelId(m.id)}>
                  <span className="rl-name">{m.name}<small className="mono">{m.algorithm} · v{m.version} · {m.domain}</small></span>
                  <MaturityBadge maturity={m.maturity} />
                </button>
              ))}
            </div>
            <div className="register-detail">
              {cur ? (
                <article className="ds-card">
                  <header><h3>{cur.name}</h3><span className="faint">{(MATURITY_TEXT[cur.maturity] ?? { en: cur.maturity, fr: cur.maturity })[lang]}</span>
                    <span className="mono" style={{ fontSize: 13 }}>{keyMetric(cur)}</span></header>
                  <dl className="kv">
                    <dt>{fr ? 'Tâche' : 'Task'}</dt><dd>{cur.task}</dd><dt>{fr ? 'Algorithme' : 'Algorithm'}</dt><dd>{cur.algorithm}</dd>
                    <dt>Run</dt><dd className="mono">{cur.run_id ?? '—'}</dd>
                    <dt>{fr ? 'Modalités' : 'Modalities'}</dt><dd><span className="row wrap" style={{ justifyContent: 'flex-end' }}>{cur.modalities.map((x) => <ModalityTag key={x} m={x} />)}</span></dd>
                    <dt>{fr ? 'Variables' : 'Features'}</dt><dd style={{ fontSize: 12 }}>{cur.features.join(', ') || '—'}</dd>
                    <dt>{fr ? 'Données d’entraînement' : 'Training data'}</dt><dd>{cur.training_datasets.map((t) => <Link key={t} to={`/data?dataset=${encodeURIComponent(t)}`} className="tag" style={{ margin: '0 0 4px 4px' }}>{t}</Link>)}</dd>
                  </dl>
                  <h4>{fr ? 'Métriques enregistrées' : 'Recorded metrics'}</h4>
                  <pre className="mono qual">{JSON.stringify(cur.metrics, null, 1).slice(0, 1200)}</pre>
                  {cur.limitations.length > 0 && <><h4>{fr ? 'Limites' : 'Limitations'}</h4><ul className="proc">{cur.limitations.map((l) => <li key={l}>{l}</li>)}</ul></>}
                </article>
              ) : <div className="state"><h4>{fr ? 'Aucun modèle sélectionné' : 'No model selected'}</h4></div>}
            </div>
          </div>
        )}</Async>
      </Sec>

      <Sec id="fusion" title={fr ? 'Étude de fusion multimodale — inondation' : 'Multimodal fusion study — flood'} note={<Link to="/flood">{fr ? 'Résultats complets' : 'Full results'} →</Link>}>
        {rep.data ? (
          <>
            <Callout>{fr ? 'Le PR-AUC d’un modèle aléatoire égale le taux positif' : 'A random model’s PR-AUC equals the positive rate'} : <b className="mono">{fmt(rep.data.data.prevalence, 4)}</b>. {fr ? 'Comparez les barres à cette valeur, pas à 1.' : 'Compare the bars to that, not to 1.'}</Callout>
            <Bars max={1} err items={[
              ...Object.entries(rep.data.ablation).map(([k, v]) => ({ label: `XGB · ${k}`, value: v.xgboost.pooled_oof.pr_auc, std: v.xgboost.fold_mean_std.pr_auc?.std, color: 'var(--rule-2)' })),
              ...Object.entries(rep.data.fusion).map(([k, v]) => ({ label: `fusion · ${k}`, value: v.pooled_oof.pr_auc, std: v.fold_mean_std.pr_auc?.std, color: 'var(--flood)' })),
            ]} />
            <ProvenanceTag type="model" source={fr ? 'validation croisée spatiale' : 'spatial cross-validation'} />
          </>
        ) : rep.isLoading ? <div className="skeleton" style={{ height: 200 }} /> : <div className="state"><h4>{fr ? 'Expérience inondation pas encore lancée' : 'Flood experiment not run yet'}</h4><p>{fr ? 'Lancez la tâche « flood_experiment » ci-dessous.' : 'Start the “flood_experiment” job below.'}</p></div>}
      </Sec>

      <Sec id="jobs" title={fr ? 'Lancer une tâche' : 'Run a job'} note={fr ? 'Ingestion et expériences tournent dans le worker' : 'Ingestion and experiments run in the background worker'}>
        <JobLauncher fr={fr} />
      </Sec>

      <Sec id="runs" title={fr ? 'Exécutions suivies' : 'Tracked runs'} note={fr ? 'artifacts/experiments, répliqué vers MLflow si configuré' : 'artifacts/experiments, mirrored to MLflow when configured'}>
        <Async q={exps} what={fr ? 'les exécutions' : 'experiments'} h={160} empty={(d) => d.length === 0}>{(es) => (
          <div className="table-wrap"><table>
            <thead><tr><th>Run</th><th>{fr ? 'Expérience' : 'Experiment'}</th><th>{fr ? 'État' : 'Status'}</th><th>{fr ? 'Fin' : 'Finished'}</th><th>{fr ? 'Métriques' : 'Headline metrics'}</th></tr></thead>
            <tbody>{es.map((e) => (
              <tr key={e.run_id}><td className="mono" style={{ fontSize: 11 }}>{e.run_id}</td><td>{e.experiment} · {e.name}</td><td>{e.status}</td>
                <td className="mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{e.finished_at?.slice(0, 16).replace('T', ' ')}</td>
                <td className="mono" style={{ fontSize: 11 }}>{Object.entries(e.metrics).filter(([, v]) => typeof v === 'number').slice(0, 4).map(([k, v]) => `${k}=${(v as number).toFixed(3)}`).join('  ')}</td></tr>))}
            </tbody></table></div>
        )}</Async>
      </Sec>
    </Dossier>
  )
}

function keyMetric(m: ModelVersion) {
  const x = m.metrics ?? {}
  if (x.pr_auc !== undefined) return `PR-AUC ${fmt(x.pr_auc, 3)}`
  if (x.spatial_cv_pooled?.pr_auc !== undefined) return `PR-AUC ${fmt(x.spatial_cv_pooled.pr_auc, 3)} (spatial CV)`
  if (x.xgboost_lags?.mae !== undefined) return `MAE ${fmt(x.xgboost_lags.mae, 1)} mm (clim. ${fmt(x.climatology?.mae, 1)})`
  const agr = Object.values(x).find((v: any) => v && typeof v === 'object' && 'iou_vs_optical' in v) as any
  if (agr) return `IoU vs optical ${fmt(agr.iou_vs_optical, 2)}`
  return ''
}

export function JobLauncher({ fr }: { fr: boolean }) {
  const { user } = useAuth()
  const kinds = useJobKinds()
  const areas = useFloodAreas()
  const qc = useQueryClient()
  const [kind, setKind] = useState('')
  const m = useMutation({
    mutationFn: (k: string) => post('/jobs', { kind: k, params: k.startsWith('flood') ? { area: areas.data?.[0]?.key ?? 'iriqui_2024' } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }),
  })
  if (!user) return <div className="state"><h4>{fr ? 'Connexion requise' : 'Sign in required'}</h4><p>{fr ? 'Les tâches demandent le rôle analyste.' : 'Jobs need the analyst role.'} <Link to="/settings">{fr ? 'Se connecter' : 'Sign in'} →</Link></p></div>
  if (user.role === 'viewer') return <div className="state"><h4>{fr ? 'Rôle analyste requis' : 'Analyst role required'}</h4></div>
  const k = kind || kinds.data?.[0]?.kind || ''
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <label className="field">{fr ? 'Type de tâche' : 'Job kind'}<select value={k} onChange={(e) => setKind(e.target.value)}>{kinds.data?.map((j) => <option key={j.kind} value={j.kind}>{j.kind}</option>)}</select></label>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>{kinds.data?.find((j) => j.kind === k)?.description}</p>
      <button className="btn" style={{ width: 'max-content' }} disabled={!k || m.isPending} onClick={() => m.mutate(k)}><Play />{fr ? 'Lancer la tâche' : 'Submit job'}</button>
      {m.isSuccess && <p className="faint" style={{ margin: 0 }}>{fr ? 'En file. Suivez-la dans' : 'Queued. Follow it in'} <Link to="/reports">{fr ? 'Rapports' : 'Reports'}</Link>.</p>}
      {m.error && <p role="alert" className="form-err">{m.error instanceof ApiError ? m.error.message : (fr ? 'Échec' : 'Failed')}</p>}
    </div>
  )
}
