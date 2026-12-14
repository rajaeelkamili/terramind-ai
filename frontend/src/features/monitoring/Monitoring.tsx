// System health — the software, not the environment. Status is written in words with an icon (never a green/red
// light alone); system metrics carry no provenance mark because they are not environmental data.
import { useQuery } from '@tanstack/react-query'
import { Check, CircleAlert } from 'lucide-react'
import { Dossier, Fact, Facts, PageHead, Sec } from '../../components/kit'
import { Async, Callout, fmt, useMission } from '../../components/ui'
import { useAuth, useHealth, useSystem } from '../../hooks/useApi'
import { api } from '../../services/api'
import { useI18n } from '../../app/i18n'

export default function Monitoring() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('monitoring')
  const sys = useSystem()
  const health = useHealth()
  const { user } = useAuth()
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => api<any[]>('/monitoring/audit'), enabled: user?.role === 'admin' })
  const sections = [
    { id: 'now', label: fr ? 'État' : 'Status' },
    { id: 'checks', label: fr ? 'Vérifications' : 'Checks' },
    { id: 'fresh', label: fr ? 'Fraîcheur' : 'Freshness' },
    ...(user?.role === 'admin' ? [{ id: 'audit', label: fr ? 'Journal d’audit' : 'Audit log' }] : []),
  ]
  const ok = health.data?.status === 'ok'
  return (
    <Dossier sections={sections} head={<PageHead kicker={fr ? 'Supervision système' : 'System health'}
      title={health.isLoading ? '…' : ok ? (fr ? <>Tout <em>répond</em>.</> : <>Everything <em>responds</em>.</>) : (fr ? <>Service <em>dégradé</em>.</> : <>Service <em>degraded</em>.</>)}
      lede={fr ? 'État technique de l’API, de la base, des tâches et de la fraîcheur des données. Métriques Prometheus sur /metrics ; tableaux Grafana dans la pile Docker. Cette page surveille le logiciel, pas l’environnement.' : 'Technical status of the API, database, jobs and data freshness. Prometheus metrics at /metrics; Grafana dashboards in the Docker stack. This page monitors the software, not the environment.'}
      question={mission.question} />}>
      <Async q={sys} what={fr ? 'l’état système' : 'system status'} h={300}>{(s) => (
        <>
          <Sec id="now" title={fr ? 'État du service' : 'Service status'} note={`v${health.data?.version ?? '—'} · ${health.data?.env ?? '—'} · ${fr ? 'mode' : 'mode'} ${health.data?.data_mode ?? '—'}`}>
            <Facts cols={4}>
              <Fact label="API" value={health.data?.status ?? '—'} note={ok ? (fr ? 'toutes vérifications passées' : 'all checks passed') : (fr ? 'voir les vérifications' : 'see checks')} />
              <Fact label={fr ? 'Disponibilité' : 'Uptime'} value={fmt(s.uptime_s / 3600, 1)} unit="h" note={s.database} />
              <Fact label={fr ? 'Requêtes servies' : 'Requests served'} value={s.requests_total.toLocaleString('en-US')} note={`${s.server_errors_total} ${fr ? 'erreurs 5xx' : '5xx errors'}`} />
              <Fact label={fr ? 'Latence moyenne' : 'Mean latency'} value={fmt(s.mean_latency_ms, 1)} unit="ms" note={fr ? 'depuis le démarrage' : 'since process start'} />
            </Facts>
          </Sec>
          <Sec id="checks" title={fr ? 'Vérifications et tâches' : 'Checks and jobs'}>
            <div className="two">
              <ul className="steps">
                {Object.entries(health.data?.checks ?? {}).map(([k, v]) => {
                  const good = (v as any)?.ok ?? v === 'ok'
                  return (
                    <li key={k} className={good ? 'ok' : 'ko'}>
                      {good ? <Check aria-hidden /> : <CircleAlert aria-hidden />}
                      <span><b>{k}</b> <span className="faint">{good ? 'ok' : (fr ? 'en défaut' : 'failing')}</span><small className="mono">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</small></span>
                      <span />
                    </li>
                  )
                })}
              </ul>
              <div>
                <dl className="kv">{Object.entries(s.jobs).map(([k, v]) => [<dt key={k + 'k'}>{k}</dt>, <dd key={k}>{v}</dd>])}</dl>
                <p className="faint" style={{ fontSize: 12.5 }}>{s.jobs_mode}</p>
                {s.recent_failed_jobs.length > 0 && <Callout kind="warning"><b>{fr ? 'Échecs récents' : 'Recent failures'}</b>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{s.recent_failed_jobs.map((j) => <li key={j.id}>#{j.id} {j.kind} : {j.error}</li>)}</ul></Callout>}
              </div>
            </div>
          </Sec>
          <Sec id="fresh" title={fr ? 'Fraîcheur des données' : 'Data freshness'} note={fr ? 'Âge de chaque jeu catalogué depuis son acquisition' : 'Age of each catalogued dataset since acquisition'}>
            <div className="table-wrap"><table>
              <thead><tr><th>{fr ? 'Jeu de données' : 'Dataset'}</th><th>{fr ? 'Acquis' : 'Acquired'}</th><th className="num">{fr ? 'Âge (h)' : 'Age (h)'}</th><th>{fr ? 'État' : 'State'}</th></tr></thead>
              <tbody>{s.data_freshness.map((f) => (
                <tr key={f.id}><td>{f.name}</td><td className="mono" style={{ fontSize: 12 }}>{f.acquired_at.slice(0, 16).replace('T', ' ')}</td><td className="num">{f.age_hours}</td>
                  <td>{f.stale ? <span className="badge warning">{fr ? 'à rafraîchir' : 'stale — refresh'}</span> : <span className="faint">{fr ? 'à jour' : 'current'}</span>}</td></tr>))}
              </tbody></table></div>
            <Callout>{s.note}</Callout>
          </Sec>
          {user?.role === 'admin' && (
            <Sec id="audit" title={fr ? 'Journal d’audit' : 'Audit log'} note={fr ? '200 dernières actions sensibles' : 'Last 200 security-relevant actions'}>
              <Async q={audit} what={fr ? 'le journal' : 'audit log'} h={120}>{(rows) => (
                <div className="table-wrap"><table>
                  <thead><tr><th>{fr ? 'Quand' : 'At'}</th><th>{fr ? 'Acteur' : 'Actor'}</th><th>Action</th><th>{fr ? 'Cible' : 'Target'}</th></tr></thead>
                  <tbody>{rows.map((a, i) => <tr key={i}><td className="mono" style={{ fontSize: 12 }}>{String(a.at).slice(0, 19)}</td><td>{a.actor}</td><td>{a.action}</td><td>{a.target}</td></tr>)}</tbody>
                </table></div>
              )}</Async>
            </Sec>
          )}
        </>
      )}</Async>
    </Dossier>
  )
}
