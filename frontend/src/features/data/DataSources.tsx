import { CheckCircle2, ExternalLink, KeyRound, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Async, EmptyState, OriginBadge, Panel, Mission } from '../../components/ui'
import { useDatasets, useProvenance, useSources } from '../../hooks/useApi'
import type { Dataset, ProvenanceGraph } from '../../types/api'

export default function DataSources() {
  const datasets = useDatasets()
  const sources = useSources()
  const [params, setParams] = useSearchParams()
  const selId = params.get('dataset')
  const [qtext, setQ] = useState('')
  const [origin, setOrigin] = useState('all')
  const list = useMemo(() => (datasets.data ?? []).filter((d) => (origin === 'all' || d.origin === origin) && `${d.id} ${d.name} ${d.source} ${d.domain}`.toLowerCase().includes(qtext.toLowerCase())), [datasets.data, qtext, origin])
  const sel = datasets.data?.find((d) => d.id === selId) ?? null

  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Data catalog · provenance</div>
          <h2>Every dataset, where it came from and what was done to it</h2>
          <p>Records are written by the ingestion pipelines at download time: source URL, licence, acquisition and observation time, spatial resolution, CRS, quality checks, processing steps and parent datasets. Synthetic data is labelled as such and never mixed into real analyses.</p>
        </div>
      </div>
      <Mission k="data" />
      <Panel title="Connectors" subtitle="Open-data services the platform can ingest from" style={{ marginBottom: 16 }}>
        <Async q={sources} what="connectors" h={160}>{(ss) => (
          <div className="grid cols-12">
            {ss.map((s) => (
              <div key={s.key} className="span-3 card-lite" style={{ padding: 12, border: '1px solid var(--line)', borderRadius: 10 }}>
                <div className="row between"><strong style={{ fontSize: 13 }}>{s.name}</strong>
                  {s.credentials_configured ? <span className="badge good"><CheckCircle2 />ready</span> : <span className="badge warning" title={`Set ${s.auth} in .env`}><KeyRound />needs key</span>}</div>
                <div className="faint" style={{ fontSize: 11.5, margin: '4px 0' }}>{s.provider} · {s.license}</div>
                <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{s.meta.description}</div>
                <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>{s.meta.spatial_resolution} · {s.meta.temporal_coverage}</div>
                {s.meta.notes && <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>{s.meta.notes}</div>}
                {!s.credentials_configured && <div className="mono" style={{ fontSize: 10.5, marginTop: 6, color: 'var(--warning)' }}>env: {s.auth}</div>}
                <a href={s.homepage} target="_blank" rel="noreferrer" style={{ fontSize: 11.5 }}>homepage <ExternalLink style={{ width: 11 }} /></a>
              </div>
            ))}
          </div>
        )}</Async>
      </Panel>
      <div className="grid cols-12">
        <Panel className="span-7" title={`Datasets (${list.length})`}
          tools={<div className="row" style={{ gap: 8 }}>
            <label className="search-inline"><Search style={{ width: 14 }} /><input placeholder="Filter…" value={qtext} onChange={(e) => setQ(e.target.value)} aria-label="Filter datasets" /></label>
            <select value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label="Origin">{['all', 'observed', 'derived', 'model', 'synthetic'].map((o) => <option key={o}>{o}</option>)}</select>
          </div>}>
          <Async q={datasets} what="datasets" h={300} empty={(d) => d.length === 0}>{() => (
            <div className="table-wrap" style={{ maxHeight: 620 }}>
              <table className="data">
                <thead><tr><th>Dataset</th><th>Domain</th><th>Origin</th><th>Acquired</th><th>Status</th></tr></thead>
                <tbody>{list.map((d) => (
                  <tr key={d.id} className={d.id === selId ? 'selected' : ''} style={{ cursor: 'pointer' }} onClick={() => setParams({ dataset: d.id })}>
                    <td><div>{d.name}</div><div className="faint mono" style={{ fontSize: 10.5 }}>{d.id}</div></td><td>{d.domain}</td><td><OriginBadge origin={d.origin} /></td>
                    <td className="mono" style={{ fontSize: 11 }}>{d.acquired_at.slice(0, 16).replace('T', ' ')}</td><td>{d.status}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          )}</Async>
        </Panel>
        <div className="span-5">{sel ? <DatasetDetail d={sel} /> : <Panel><EmptyState title="Select a dataset">Its full metadata and provenance chain appear here.</EmptyState></Panel>}</div>
      </div>
    </div>
  )
}

function DatasetDetail({ d }: { d: Dataset }) {
  const prov = useProvenance(d.id)
  return (
    <Panel title={d.name} subtitle={d.id} tools={<OriginBadge origin={d.origin} />}>
      <dl className="kv">
        <dt>Source</dt><dd>{d.source_url ? <a href={d.source_url} target="_blank" rel="noreferrer">{d.source}</a> : d.source}</dd>
        <dt>Licence</dt><dd>{d.license}</dd>
        <dt>Acquired</dt><dd>{d.acquired_at}</dd>
        <dt>Observation window</dt><dd>{d.observation_start ?? '—'} → {d.observation_end ?? '—'}</dd>
        <dt>Spatial resolution</dt><dd>{d.spatial_resolution}</dd>
        <dt>CRS</dt><dd>{d.crs}</dd>
        <dt>Format</dt><dd>{d.format}</dd>
        <dt>BBox</dt><dd className="mono" style={{ fontSize: 11 }}>{d.bbox?.map((v) => v.toFixed(3)).join(', ') ?? '—'}</dd>
        <dt>Files</dt><dd className="mono" style={{ fontSize: 11 }}>{d.files.slice(0, 6).join(', ')}{d.files.length > 6 ? ` +${d.files.length - 6}` : ''}</dd>
      </dl>
      {d.notes && <p className="faint" style={{ fontSize: 12 }}>{d.notes}</p>}
      <div className="divider" />
      <h4 style={{ margin: '0 0 6px', fontSize: 12.5 }}>Processing steps</h4>
      {d.processing.length ? <ol style={{ paddingLeft: 18, margin: 0, fontSize: 12 }}>{d.processing.map((p, i) => <li key={i}><strong>{p.name}</strong> <span className="faint mono" style={{ fontSize: 10.5 }}>{JSON.stringify(p.params).slice(0, 140)}</span></li>)}</ol> : <div className="faint">Raw download, no processing.</div>}
      {Object.keys(d.quality).length > 0 && <><div className="divider" /><h4 style={{ margin: '0 0 6px', fontSize: 12.5 }}>Quality</h4><pre className="mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap', color: 'var(--text-2)', margin: 0 }}>{JSON.stringify(d.quality, null, 1).slice(0, 900)}</pre></>}
      <div className="divider" />
      <h4 style={{ margin: '0 0 6px', fontSize: 12.5 }}>Provenance chain</h4>
      <Async q={prov} what="provenance" h={120}>{(g) => <ProvenanceView g={g} focus={d.id} />}</Async>
    </Panel>
  )
}

const KIND_COLOR: Record<string, string> = { source: 'var(--text-3)', dataset: 'var(--series-1)', model: 'var(--origin-model)', output: 'var(--accent)' }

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
    <div className="row" style={{ alignItems: 'stretch', gap: 10, overflowX: 'auto' }}>
      {Object.keys(cols).sort((a, b) => +a - +b).map((c, i, arr) => (
        <div key={c} className="row" style={{ gap: 10, alignItems: 'center' }}>
          <div className="stack" style={{ gap: 6 }}>
            {cols[+c].map((n) => (
              <div key={n.id} title={n.id} style={{ fontSize: 11, padding: '6px 8px', borderRadius: 6, border: `1px solid ${n.id === focus ? 'var(--accent)' : 'var(--line-2)'}`, borderLeft: `3px solid ${KIND_COLOR[n.kind]}`, maxWidth: 170, background: 'var(--bg-2)' }}>
                <div className="faint" style={{ fontSize: 9.5, textTransform: 'uppercase', letterSpacing: '.05em' }}>{n.kind}{n.origin ? ` · ${n.origin}` : ''}</div>
                {n.name}
              </div>
            ))}
          </div>
          {i < arr.length - 1 && <span className="faint">→</span>}
        </div>
      ))}
    </div>
  )
}
