// Findings — statements produced by deterministic rules over computed evidence, laid out like the findings section
// of a field report: numbered, each with its type, its evidence (expandable) and its sources. No language model
// writes numbers here; what cannot be stated is listed as unavailable.
import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Dossier, PageHead, ProvenanceTag, Sec, Seg } from '../../components/kit'
import { Async, Callout, prettyRegion, useMission } from '../../components/ui'
import { useInsights } from '../../hooks/useApi'
import type { Insight } from '../../types/api'
import { useI18n } from '../../app/i18n'

const TYPE: Record<Insight['type'], { en: string; fr: string; origin: string }> = {
  observation: { en: 'Observation', fr: 'Observation', origin: 'observed' },
  indicator: { en: 'Indicator', fr: 'Indicateur', origin: 'derived' },
  model_estimate: { en: 'Model estimate', fr: 'Estimation de modèle', origin: 'model' },
  experiment: { en: 'Experiment result', fr: 'Résultat d’expérience', origin: 'model' },
}
const HZ: Record<string, string> = { flood: 'hz-flood', fire: 'hz-fire', drought: 'hz-drought', land: 'hz-land' }

const DOMAINS: Record<string, [string, string]> = { drought: ['Drought', 'Sécheresse'], fire: ['Fire', 'Feu'], flood: ['Flood', 'Inondation'], land_degradation: ['Land', 'Sols'], shared: ['Reference', 'Référence'] }
const domainLabel = (k: string, fr: boolean) => (DOMAINS[k] ? DOMAINS[k][fr ? 1 : 0] : k.replace(/_/g, ' '))

export default function Insights() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('insights')
  const q = useInsights()
  const [filter, setFilter] = useState<string>('all')
  const sections = [{ id: 'findings', label: fr ? 'Constats' : 'Findings' }, { id: 'missing', label: fr ? 'Non disponible' : 'Unavailable' }]
  return (
    <Dossier sections={sections} head={<PageHead kicker={fr ? 'Constats · liés aux preuves' : 'Findings · evidence-bound'}
      title={fr ? <>Ce qu’on peut <em>vraiment</em> dire</> : <>What we can <em>really</em> say</>}
      lede={fr ? 'Chaque constat est produit par des règles déterministes sur les données ingérées et les expériences enregistrées. Il montre ses preuves et ses sources ; ce qui ne peut être établi est listé comme indisponible plutôt que deviné.' : 'Each finding is produced by deterministic rules over ingested data and recorded experiments. It shows its evidence and sources; what cannot be established is listed as unavailable rather than guessed.'}
      question={mission.question} />}>
      <Async q={q} what={fr ? 'les constats' : 'insights'} h={300}>{(d) => {
        const domains = ['all', ...Array.from(new Set(d.insights.map((i) => i.domain)))]
        const list = d.insights.filter((i) => filter === 'all' || i.domain === filter)
        return (
          <>
            <Sec id="findings" title={fr ? `${list.length} constats` : `${list.length} findings`} note={`${fr ? 'générés le' : 'generated'} ${d.generated_at.slice(0, 16).replace('T', ' ')} UTC`}>
              <Seg label={fr ? 'Domaine' : 'Domain'} value={filter} onChange={setFilter} options={domains.map((k) => [k, k === 'all' ? (fr ? 'Tous' : 'All') : domainLabel(k, fr)] as const)} />
              <ol className="findings">
                {list.map((i, n) => (
                  <li key={n} className={HZ[i.domain]}>
                    <span className="f-n mono">{String(n + 1).padStart(2, '0')}</span>
                    <div className="f-body">
                      <div className="f-meta">
                        <span className="hz-tag">{domainLabel(i.domain, fr)}</span>
                        <span className="tag">{fr ? TYPE[i.type].fr : TYPE[i.type].en}</span>
                        <ProvenanceTag type={TYPE[i.type].origin} compact />
                        {i.severity !== 'info' && <span className="badge warning"><AlertTriangle />{fr ? 'au-delà du seuil' : 'beyond threshold'}</span>}
                      </div>
                      <h3>{i.title}</h3>
                      <p>{i.statement}</p>
                      {i.caveat && <p className="f-caveat"><b>{fr ? 'Réserve' : 'Caveat'} :</b> {i.caveat}</p>}
                      <details className="f-evidence"><summary>{fr ? 'Preuves' : 'Evidence'}</summary><pre className="mono">{JSON.stringify(i.evidence, null, 2)}</pre></details>
                      <div className="f-links">
                        {i.source_datasets.map((s) => <Link key={s} className="tag" to={`/data?dataset=${encodeURIComponent(s)}`}>{s}</Link>)}
                        {i.region_id && <Link to={`/temporal?region=${i.region_id}`}>{prettyRegion(i.region_id)} — {fr ? 'séries' : 'time series'} →</Link>}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
              {list.length === 0 && <div className="state"><h4>{fr ? 'Aucun constat pour ce domaine' : 'No finding for this domain'}</h4></div>}
            </Sec>
            <Sec id="missing" title={fr ? 'Ce qui ne peut pas être affirmé' : 'What cannot be stated'} note={d.method}>
              {d.unavailable.length > 0
                ? <Callout kind="warning"><ul style={{ margin: 0, paddingLeft: 18 }}>{d.unavailable.map((u) => <li key={u}>{u}</li>)}</ul></Callout>
                : <p className="faint">{fr ? 'Rien à signaler.' : 'Nothing to report.'}</p>}
            </Sec>
          </>
        )
      }}</Async>
    </Dossier>
  )
}
