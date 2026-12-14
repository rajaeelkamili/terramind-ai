// Data sources — the catalogue as a register: every dataset (filterable), its full record beside it, its provenance
// chain, then the connectors the platform can ingest from. Records are written by the pipelines at download time.
import clsx from 'clsx'
import { ExternalLink, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Dossier, PageHead, ProvenanceTag, Sec, Seg } from '../../components/kit'
import { Async, useMission } from '../../components/ui'
import { useDatasets, useProvenance, useSources } from '../../hooks/useApi'
import type { Dataset, ProvenanceGraph } from '../../types/api'
import { useI18n } from '../../app/i18n'

type OriginFilter = 'all' | 'observed' | 'derived' | 'model' | 'synthetic'

export default function DataSources() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('data')
  const datasets = useDatasets()
  const sources = useSources()
  const [params, setParams] = useSearchParams()
  const selId = params.get('dataset')
  const [qtext, setQ] = useState('')
  const [origin, setOrigin] = useState<OriginFilter>('all')
  const list = useMemo(() => (datasets.data ?? []).filter((d) => (origin === 'all' || d.origin === origin) && `${d.id} ${d.name} ${d.source} ${d.domain}`.toLowerCase().includes(qtext.toLowerCase())), [datasets.data, qtext, origin])
  const sel = datasets.data?.find((d) => d.id === selId) ?? null
  const sections = [{ id: 'catalogue', label: fr ? 'Catalogue' : 'Catalogue' }, { id: 'connectors', label: fr ? 'Connecteurs' : 'Connectors' }]

  return (
    <Dossier sections={sections} head={<PageHead kicker={fr ? 'Catalogue · provenance' : 'Data catalogue · provenance'}
      title={fr ? <>D’où vient <em>chaque chiffre</em></> : <>Where <em>every number</em> comes from</>}
      lede={fr ? 'Les pipelines écrivent chaque fiche au moment du téléchargement : URL source, licence, dates d’acquisition et d’observation, résolution, SCR, contrôles qualité, étapes de traitement et jeux parents. Les données synthétiques sont marquées et jamais mélangées au réel.' : 'Pipelines write each record at download time: source URL, licence, acquisition and observation dates, resolution, CRS, quality checks, processing steps and parent datasets. Synthetic data is marked and never mixed with real data.'}
      question={mission.question} />}>
      <Sec id="catalogue" title={fr ? `${list.length} jeux de données` : `${list.length} datasets`}>
        <div className="row wrap">
          <label className="filter"><Search aria-hidden /><input type="search" placeholder={fr ? 'Filtrer…' : 'Filter…'} value={qtext} onChange={(e) => setQ(e.target.value)} aria-label={fr ? 'Filtrer les jeux de données' : 'Filter datasets'} /></label>
          <Seg size="sm" label={fr ? 'Origine' : 'Origin'} value={origin} onChange={setOrigin} options={(['all', 'observed', 'derived', 'model', 'synthetic'] as const).map((o) => [o, o === 'all' ? (fr ? 'toutes' : 'all') : o] as const)} />
        </div>
        <Async q={datasets} what={fr ? 'les jeux de données' : 'datasets'} h={300} empty={(d) => d.length === 0}>{() => (
          <div className="register">
            <div className="register-list" role="listbox" aria-label={fr ? 'Jeux de données' : 'Datasets'}>
              {list.map((d) => (
                <button key={d.id} role="option" aria-selected={d.id === selId} className={clsx(d.id === selId && 'on')} onClick={() => setParams({ dataset: d.id })}>
                  <span className="rl-name">{d.name}<small className="mono">{d.id}</small></span>
                  <ProvenanceTag type={d.origin} compact />
                </button>
              ))}
              {list.length === 0 && <p className="faint" style={{ padding: '12px 0' }}>{fr ? 'Aucun jeu ne correspond.' : 'No dataset matches.'}</p>}
            </div>
            <div className="register-detail">
              {sel ? <DatasetDetail d={sel} fr={fr} /> : <div className="state"><h4>{fr ? 'Choisissez un jeu de données' : 'Choose a dataset'}</h4><p>{fr ? 'Sa fiche complète et sa chaîne de provenance s’afficheront ici.' : 'Its full record and provenance chain appear here.'}</p></div>}
            </div>
          </div>
        )}</Async>
      </Sec>
      <Sec id="connectors" title={fr ? 'Connecteurs' : 'Connectors'} note={fr ? 'Services de données ouvertes que la plateforme sait ingérer' : 'Open-data services the platform can ingest from'}>
        <Async q={sources} what={fr ? 'les connecteurs' : 'connectors'} h={160}>{(ss) => (
          <div className="ledger">
            {ss.map((s) => (
              <div key={s.key} className="ledger-row">
                <div>
                  <h4>{s.name}</h4>
                  <p>{s.meta.description}</p>
                  {s.meta.notes && <p className="faint" style={{ marginTop: 4 }}>{s.meta.notes}</p>}
                </div>
                <div className="faint" style={{ fontSize: 12.5 }}>{s.provider} · {s.license}<br />{s.meta.spatial_resolution} · {s.meta.temporal_coverage}</div>
                <div className="stack" style={{ gap: 6, justifyItems: 'end', textAlign: 'right' }}>
                  {s.credentials_configured ? <span className="badge good">{fr ? 'prêt' : 'ready'}</span> : <span className="badge warning" title={`${s.auth}`}>{fr ? 'clé requise' : 'needs key'} · <span className="mono">{s.auth}</span></span>}
                  <a href={s.homepage} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>{fr ? 'site' : 'homepage'} <ExternalLink style={{ width: 11, height: 11, display: 'inline' }} /></a>
                </div>
              </div>
            ))}
          </div>
        )}</Async>
      </Sec>
    </Dossier>
  )
}

function DatasetDetail({ d, fr }: { d: Dataset; fr: boolean }) {
  const prov = useProvenance(d.id)
  return (
    <article className="ds-card">
      <header><h3>{d.name}</h3><ProvenanceTag type={d.origin} source={d.domain} date={d.acquired_at} /></header>
      <dl className="kv">
        <dt>Source</dt><dd>{d.source_url ? <a href={d.source_url} target="_blank" rel="noreferrer">{d.source}</a> : d.source}</dd>
        <dt>{fr ? 'Licence' : 'Licence'}</dt><dd>{d.license}</dd>
        <dt>{fr ? 'Acquis' : 'Acquired'}</dt><dd className="mono">{d.acquired_at.slice(0, 19).replace('T', ' ')}</dd>
        <dt>{fr ? 'Fenêtre observée' : 'Observation window'}</dt><dd className="mono">{d.observation_start?.slice(0, 10) ?? '—'} → {d.observation_end?.slice(0, 10) ?? '—'}</dd>
        <dt>{fr ? 'Résolution' : 'Resolution'}</dt><dd>{d.spatial_resolution}</dd>
        <dt>CRS</dt><dd>{d.crs}</dd>
        <dt>Format</dt><dd>{d.format}</dd>
        <dt>BBox</dt><dd className="mono">{d.bbox?.map((v) => v.toFixed(3)).join(', ') ?? '—'}</dd>
        <dt>{fr ? 'Fichiers' : 'Files'}</dt><dd className="mono">{d.files.slice(0, 6).join(', ')}{d.files.length > 6 ? ` +${d.files.length - 6}` : ''}</dd>
      </dl>
      {d.notes && <p className="faint">{d.notes}</p>}
      <h4>{fr ? 'Traitements' : 'Processing steps'}</h4>
      {d.processing.length ? <ol className="proc">{d.processing.map((p, i) => <li key={i}><b>{p.name}</b> <span className="mono faint">{JSON.stringify(p.params).slice(0, 140)}</span></li>)}</ol> : <p className="faint">{fr ? 'Téléchargement brut, sans traitement.' : 'Raw download, no processing.'}</p>}
      {Object.keys(d.quality).length > 0 && <><h4>{fr ? 'Qualité' : 'Quality'}</h4><pre className="mono qual">{JSON.stringify(d.quality, null, 1).slice(0, 900)}</pre></>}
      <h4>{fr ? 'Chaîne de provenance' : 'Provenance chain'}</h4>
      <Async q={prov} what="provenance" h={120}>{(g) => <ProvenanceView g={g} focus={d.id} />}</Async>
    </article>
  )
}

function ProvenanceView({ g, focus }: { g: ProvenanceGraph; focus: string }) {
  // Layered layout: depth = longest path from a source.
  const depth: Record<string, number> = {}
  const parents: Record<string, string[]> = {}
  g.edges.forEach(([a, b]) => (parents[b] = [...(parents[b] ?? []), a]))
  const dfs = (id: string, seen = new Set<string>()): number => {
    if (depth[id] !== undefined) return depth[id]
    if (seen.has(id)) return 0
    seen.add(id)
    return (depth[id] = Math.max(0, ...(parents[id] ?? []).map((p) => dfs(p, seen) + 1)))
  }
  g.nodes.forEach((n) => dfs(n.id))
  const cols: Record<number, typeof g.nodes> = {}
  g.nodes.forEach((n) => (cols[depth[n.id]] = [...(cols[depth[n.id]] ?? []), n]))
  return (
    <div className="pchain">
      {Object.keys(cols).sort((a, b) => +a - +b).map((c, i, arr) => (
        <div key={c} className="pchain-col">
          <div className="stack" style={{ gap: 6 }}>
            {cols[+c].map((n) => (
              <div key={n.id} title={n.id} className={clsx('pnode', `k-${n.kind}`, n.id === focus && 'focus')}>
                <small>{n.kind}{n.origin ? ` · ${n.origin}` : ''}</small>{n.name}
              </div>
            ))}
          </div>
          {i < arr.length - 1 && <span className="faint" aria-hidden>→</span>}
        </div>
      ))}
    </div>
  )
}
