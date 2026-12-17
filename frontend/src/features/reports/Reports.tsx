// Reports — compose a report from stored analyses, read it as a printed document, follow background jobs.
// The open report is set like paper (serif headings, one column) and prints cleanly from the browser.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { FileText, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Dossier, PageHead, ProvenanceTag, Sec, Seg } from '../../components/kit'
import { Async, Spinner, prettyRegion, useMission } from '../../components/ui'
import { useAuth, useFloodAreas, useJobs, useRegions, useReports } from '../../hooks/useApi'
import { ApiError, api, post } from '../../services/api'
import type { Report } from '../../types/api'
import { useI18n } from '../../app/i18n'

const STATUS: Record<string, string> = { succeeded: 'good', failed: 'bad', running: 'warning', queued: '' }

export default function Reports() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('reports')
  const reports = useReports()
  const jobs = useJobs(true)
  const [openId, setOpenId] = useState<number | null>(null)
  const open = useQuery({ queryKey: ['report', openId], queryFn: () => api<Report>(`/reports/${openId}`), enabled: openId !== null })
  const sections = [
    { id: 'new', label: fr ? 'Composer' : 'Compose' },
    { id: 'saved', label: fr ? 'Rapports' : 'Reports' },
    { id: 'jobs', label: fr ? 'Tâches' : 'Jobs' },
  ]
  return (
    <Dossier sections={sections} head={<PageHead kicker={fr ? 'Rapports et tâches' : 'Reports and jobs'}
      title={fr ? <>Des rapports <em>prêts à imprimer</em></> : <>Reports, <em>ready to print</em></>}
      lede={fr ? 'Assemblés section par section à partir des analyses et expériences stockées, chaque section marquée de son type de preuve. Impression ou PDF depuis le navigateur.' : 'Assembled section by section from stored analyses and experiment results, each section marked with its evidence type. Print or save as PDF from the browser.'}
      question={mission.question} />}>
      <Sec id="new" title={fr ? 'Composer un rapport' : 'Compose a report'}><ReportForm onCreated={setOpenId} fr={fr} /></Sec>
      <Sec id="saved" title={fr ? 'Rapports enregistrés' : 'Saved reports'}>
        <Async q={reports} what={fr ? 'les rapports' : 'reports'} h={160} empty={(d) => d.length === 0}>{(rs) => (
          <div className="ledger">
            {rs.map((r) => (
              <button key={r.id} className={clsx('ledger-row ledger-btn', r.id === openId && 'on')} onClick={() => setOpenId(r.id === openId ? null : r.id)} aria-expanded={r.id === openId}>
                <div><h4>{r.title}</h4><p>{r.scope} · {r.scope_id.includes('-') ? prettyRegion(r.scope_id) : r.scope_id}</p></div>
                <span className="mono faint" style={{ fontSize: 12 }}>{r.created_at.slice(0, 16).replace('T', ' ')}</span>
                <span className="mono faint">#{r.id}</span>
              </button>
            ))}
          </div>
        )}</Async>
        {openId !== null && <Async q={open} what={fr ? 'le rapport' : 'report'} h={300}>{(r) => <ReportView r={r} fr={fr} />}</Async>}
      </Sec>
      <Sec id="jobs" title={fr ? 'Tâches de fond' : 'Background jobs'} note={fr ? 'Actualisé toutes les 3 s' : 'Refreshes every 3 s'}>
        <Async q={jobs} what={fr ? 'les tâches' : 'jobs'} h={120} empty={(d) => d.length === 0}>{(js) => (
          <div className="table-wrap"><table>
            <thead><tr><th>#</th><th>{fr ? 'Type' : 'Kind'}</th><th>{fr ? 'État' : 'Status'}</th><th>{fr ? 'Progression' : 'Progress'}</th><th>{fr ? 'Créée' : 'Created'}</th><th>{fr ? 'Erreur' : 'Error'}</th></tr></thead>
            <tbody>{js.map((j) => (
              <tr key={j.id}><td>{j.id}</td><td>{j.kind}</td><td><span className={`badge ${STATUS[j.status] ?? ''}`}>{j.status === 'running' && <Spinner />}{j.status}</span></td>
                <td style={{ fontSize: 12.5 }}>{j.progress}</td><td className="mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{j.created_at.slice(0, 19).replace('T', ' ')}</td>
                <td style={{ fontSize: 12, color: 'var(--fire)' }}>{j.error ?? ''}</td></tr>))}
            </tbody></table></div>
        )}</Async>
      </Sec>
    </Dossier>
  )
}

function ReportForm({ onCreated, fr }: { onCreated: (id: number) => void; fr: boolean }) {
  const { user } = useAuth()
  const regions = useRegions()
  const areas = useFloodAreas()
  const qc = useQueryClient()
  const [scope, setScope] = useState<'region' | 'flood_area'>('region')
  const [id, setId] = useState('')
  const m = useMutation({
    mutationFn: (b: { scope: string; scope_id: string }) => post<Report>('/reports', b),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['reports'] }); onCreated(r.id) },
  })
  if (!user || user.role === 'viewer') return <div className="state"><h4>{fr ? 'Rôle analyste requis' : 'Analyst role required'}</h4><p>{fr ? 'Lire les rapports est public ; les créer demande un compte analyste.' : 'Reading reports is public; creating them needs an analyst account.'} <Link to="/settings">{fr ? 'Se connecter' : 'Sign in'} →</Link></p></div>
  const options = scope === 'region' ? (regions.data ?? []).map((r) => [r.id, r.name]) : (areas.data ?? []).map((a) => [a.key, a.name])
  const sid = id || options[0]?.[0] || ''
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <Seg label={fr ? 'Portée' : 'Scope'} value={scope} onChange={(v) => { setScope(v); setId('') }} options={[['region', fr ? 'Région' : 'Region'], ['flood_area', fr ? 'Zone d’étude inondation' : 'Flood study area']]} />
      <label className="field">{scope === 'region' ? (fr ? 'Région' : 'Region') : (fr ? 'Zone' : 'Area')}<select value={sid} onChange={(e) => setId(e.target.value)}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <button className="btn" style={{ width: 'max-content' }} disabled={!sid || m.isPending} onClick={() => m.mutate({ scope, scope_id: sid })}><FileText />{m.isPending ? (fr ? 'Génération…' : 'Generating…') : (fr ? 'Générer le rapport' : 'Generate report')}</button>
      {m.error && <p role="alert" className="form-err">{m.error instanceof ApiError ? m.error.message : (fr ? 'Échec' : 'Failed')}</p>}
    </div>
  )
}

function Value({ v, fr }: { v: any; fr: boolean }) {
  if (v === null || v === undefined) return <span className="faint">{fr ? 'non disponible' : 'not available'}</span>
  if (typeof v === 'number') return <span className="mono">{Number.isInteger(v) ? v : v.toFixed(4)}</span>
  if (typeof v === 'string') return <span>{v}</span>
  if (Array.isArray(v)) return <span>{v.map((x, i) => <span key={i}>{i > 0 && ', '}<Value v={x} fr={fr} /></span>)}</span>
  return <dl className="kv">{Object.entries(v).map(([k, x]) => [<dt key={k + 'k'}>{k}</dt>, <dd key={k}><Value v={x} fr={fr} /></dd>])}</dl>
}

function ReportView({ r, fr }: { r: Report; fr: boolean }) {
  const c = r.content
  return (
    <article className="paper">
      <header>
        <div className="row between wrap"><ProvenanceTag type={c.origin === 'real' ? 'derived' : c.origin} date={c.generated_at} /><button className="btn sm ghost" onClick={() => window.print()}><Printer />{fr ? 'Imprimer / PDF' : 'Print / PDF'}</button></div>
        <h3>{c.title}</h3>
        <p className="faint">{c.scope} · {c.scope_id.includes('-') ? prettyRegion(c.scope_id) : c.scope_id}</p>
      </header>
      {c.sections.map((s: any, i: number) => (
        <section key={s.heading}>
          <h4><span className="mono">{String(i + 1).padStart(2, '0')}</span>{s.heading}<span className="tag">{s.type}</span></h4>
          {s.body && <p>{s.body}</p>}
          {s.type === 'limitations' ? <ul>{s.items.map((l: string) => <li key={l}>{l}</li>)}</ul> : s.items && <Value v={s.items} fr={fr} />}
        </section>
      ))}
      {c.run_id && <footer className="mono faint">model {c.model_version} · run {c.run_id}</footer>}
    </article>
  )
}
