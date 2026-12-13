import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, Play, Satellite, Waves } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bars, Calibration } from '../../charts/charts'
import { Async, Callout, EmptyState, ErrorState, MODALITY_COLOR, ModalityTag, OriginBadge, Panel, Stat, fmt, Mission } from '../../components/ui'
import { useAuth, useFloodAreas, useFloodManifest, useFloodReport, useLayers } from '../../hooks/useApi'
import { GeoMap, LegendScale, type Basemap } from '../../maps/GeoMap'
import { ApiError, api, post } from '../../services/api'
import type { FloodInspect, FloodReport, MapLayer } from '../../types/api'

type Tab = 'observation' | 'susceptibility' | 'experiments' | 'explain' | 'data'
const TABS: [Tab, string][] = [['observation', 'Observed inundation'], ['susceptibility', 'Susceptibility & inspection'], ['experiments', 'Multimodal experiments'], ['explain', 'Explainability'], ['data', 'Data, pipeline & limitations']]

export default function Flood() {
  const areas = useFloodAreas()
  const [areaKey, setAreaKey] = useState<string | null>(null)
  const area = areas.data?.find((a) => a.key === (areaKey ?? areas.data?.[0]?.key))
  const report = useFloodReport(area?.key ?? null)
  const manifest = useFloodManifest(area?.key ?? null)
  const [tab, setTab] = useState<Tab>('observation')

  if (areas.isLoading) return <div className="page"><Async q={areas} h={400}>{() => null}</Async></div>
  if (areas.error) return <div className="page"><ErrorState error={areas.error} what="flood study areas" /></div>
  if (!area) return (
    <div className="page"><EmptyState title="No flood study area ingested" icon={<Waves />}>Run the flood ingestion job (Reports → Jobs, or <span className="mono">python -m data_engineering.pipelines.flood_event</span>).</EmptyState></div>
  )
  const steps = manifest.data?.steps ?? {}
  const agr = steps.cross_sensor_agreement
  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="eyebrow">Flood intelligence · case study</div>
          <h2>{area.name}</h2>
          <p>{area.event}. Satellite observations of water are shown separately from the model's susceptibility estimate. <strong>Neither is a flood forecast.</strong></p>
        </div>
        <div className="row">
          {areas.data!.length > 1 && <select value={area.key} onChange={(e) => setAreaKey(e.target.value)} aria-label="Study area">{areas.data!.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</select>}
          <OriginBadge origin={area.origin === 'real' ? 'observed' : 'synthetic'} />
        </div>
      </div>
      <Mission k="flood" />

      <div className="grid cols-12" style={{ marginBottom: 16 }}>
        <div className="span-3"><Stat label="Observed water after event" value={fmt(steps.post_event_water?.water_area_km2, 1)} unit="km²" accent="var(--series-1)" meta={<><OriginBadge origin="derived" /><span className="faint">Sentinel-2 MNDWI</span></>} /></div>
        <div className="span-3"><Stat label="SAR water after event" value={fmt(agr?.s1_water_km2, 1)} unit="km²" accent="var(--cyan)" meta={<><OriginBadge origin="derived" /><span className="faint">Sentinel-1 VV · Otsu</span></>} /></div>
        <div className="span-3"><Stat label="Optical ↔ radar agreement" value={fmt(agr?.iou_s2_vs_s1, 2)} unit="IoU" accent="var(--accent)" meta={<span className="faint">independent sensors; neither is ground truth</span>} /></div>
        <div className="span-3"><Stat label="Best spatial-CV PR-AUC" value={report.data ? fmt(Math.max(...Object.values(report.data.fusion).map((f) => f.pooled_oof.pr_auc ?? 0)), 3) : '—'} accent="var(--origin-model)"
          meta={report.data ? <span className="faint">prevalence {fmt(report.data.data.prevalence * 100, 2)}% (random = {fmt(report.data.data.prevalence, 3)})</span> : <span className="faint">model not trained yet</span>} /></div>
      </div>

      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'observation' && <ObservationTab areaKey={area.key} manifest={manifest.data} />}
      {tab === 'susceptibility' && <SusceptibilityTab areaKey={area.key} hasModel={area.has_model} />}
      {tab === 'experiments' && (report.data ? <ExperimentsTab r={report.data} /> : <Panel><TrainPrompt areaKey={area.key} err={report.error} /></Panel>)}
      {tab === 'explain' && (report.data ? <ExplainTab r={report.data} /> : <Panel><TrainPrompt areaKey={area.key} err={report.error} /></Panel>)}
      {tab === 'data' && <DataTab manifest={manifest.data} report={report.data} />}
    </div>
  )
}

function useAreaLayers(areaKey: string) {
  const layers = useLayers()
  return useMemo(() => (layers.data ?? []).filter((l) => l.id.startsWith(`flood.${areaKey}.`)), [layers.data, areaKey])
}

function ObservationTab({ areaKey, manifest }: { areaKey: string; manifest: any }) {
  const ls = useAreaLayers(areaKey)
  const obs = ls.filter((l) => ['observation', 'input', 'reference'].includes(l.category))
  const [on, setOn] = useState<string>(`flood.${areaKey}.flood_label`)
  const [basemap, setBasemap] = useState<Basemap>('satellite')
  const layer = obs.find((l) => l.id === on) ?? obs[0]
  const b = manifest?.bounds_wgs84
  return (
    <div className="grid cols-12">
      <Panel className="span-8" flush title={layer?.title ?? 'Layer'} subtitle={layer?.caveat || layer?.description}
        tools={<div className="seg">{(['satellite', 'dark'] as Basemap[]).map((x) => <button key={x} aria-pressed={basemap === x} onClick={() => setBasemap(x)}>{x}</button>)}</div>}>
        <div className="map-wrap" style={{ height: 520, border: 0, borderRadius: 0 }}>
          {b && <GeoMap basemap={basemap} bounds={[[b[0], b[1]], [b[2], b[3]]]} rasters={layer ? [{ id: layer.id, url: layer.image_url!, bounds: layer.bounds!, opacity: 0.9 }] : []} labels={false} />}
        </div>
      </Panel>
      <div className="span-4 stack" style={{ gap: 16 }}>
        <Panel title="Observation layers" subtitle="Derived from satellite observations — not model output">
          <div className="stack" style={{ gap: 6 }}>
            {obs.map((l) => (
              <button key={l.id} className="chip" aria-pressed={on === l.id} onClick={() => setOn(l.id)} style={{ justifyContent: 'space-between', borderRadius: 8, width: '100%' }}>
                <span>{l.title}</span><span className="faint mono" style={{ fontSize: 10 }}>{l.category}</span>
              </button>
            ))}
          </div>
        </Panel>
        {layer && <Panel title="Legend"><LegendScale palette={layer.legend.palette} vmin={layer.legend.vmin} vmax={layer.legend.vmax} units={layer.units} discrete={layer.legend.discrete} />
          <div className="divider" /><div className="row wrap"><OriginBadge origin={layer.origin} />{layer.source_datasets.map((s) => <span key={s} className="badge neutral">{s}</span>)}</div></Panel>}
        <Panel title="Acquisitions used">
          <dl className="kv">
            <dt>Post-event S2 dates</dt><dd>{manifest?.steps?.post_event_water?.dates?.join(', ') ?? '—'}</dd>
            <dt>Post-event coverage</dt><dd>{fmt((manifest?.steps?.post_event_water?.coverage ?? NaN) * 100, 1)} %</dd>
            <dt>Pre-event S2 scenes</dt><dd>{manifest?.steps?.pre_event_satellite?.scenes_read ?? '—'}</dd>
            <dt>S1 post dates</dt><dd>{manifest?.steps?.sentinel1?.post?.dates?.join(', ') ?? '—'}</dd>
            <dt>SAR threshold</dt><dd>{fmt(manifest?.steps?.sentinel1?.post?.otsu_threshold_db, 1)} dB</dd>
          </dl>
        </Panel>
      </div>
    </div>
  )
}

function SusceptibilityTab({ areaKey, hasModel }: { areaKey: string; hasModel: boolean }) {
  const ls = useAreaLayers(areaKey)
  const sus = ls.find((l) => l.category === 'susceptibility')
  const obsL = ls.find((l) => l.id.endsWith('.flood_label'))
  const [showObs, setShowObs] = useState(false)
  const [pt, setPt] = useState<FloodInspect | null>(null)
  const [loading, setLoading] = useState(false)
  if (!hasModel || !sus) return <Panel><TrainPrompt areaKey={areaKey} /></Panel>
  const inspect = async (lon: number, lat: number) => {
    setLoading(true)
    try { setPt(await api<FloodInspect>(`/flood/${areaKey}/inspect?lon=${lon}&lat=${lat}`)) } finally { setLoading(false) }
  }
  const rasters = [{ id: sus.id, url: sus.image_url!, bounds: sus.bounds!, opacity: showObs ? 0.55 : 0.88 }, ...(showObs && obsL ? [{ id: obsL.id, url: obsL.image_url!, bounds: obsL.bounds!, opacity: 0.9 }] : [])]
  return (
    <div className="grid cols-12">
      <Panel className="span-7" flush title="Out-of-fold flood susceptibility" subtitle="Each pixel is predicted by a model that never saw its 5 km block. Click a pixel to inspect."
        tools={<button className="chip" aria-pressed={showObs} onClick={() => setShowObs((s) => !s)}>Overlay observed inundation</button>}
        foot={<><OriginBadge origin="model" /><span>{sus.caveat}</span></>}>
        <div className="map-wrap" style={{ height: 520, border: 0, borderRadius: 0 }}>
          <GeoMap basemap="dark" labels={false} bounds={[[sus.bounds![0], sus.bounds![1]], [sus.bounds![2], sus.bounds![3]]]} rasters={rasters} onClick={inspect} />
          <div className="map-overlay" style={{ right: 50, bottom: 14, padding: 10, width: 220 }}><LegendScale palette={sus.legend.palette} vmin={0} vmax={1} units="probability" /></div>
        </div>
      </Panel>
      <Panel className="span-5" title="Pixel inspection" subtitle="Observed evidence vs model interpretation, kept separate">
        {loading && <div className="faint">Reading pixel…</div>}
        {!pt && !loading && <EmptyState title="Click the map">You will see observations at the pixel, every model input by modality, missing-input warnings, and SHAP contributions.</EmptyState>}
        {pt && !pt.inside && <EmptyState title="Outside the study area" />}
        {pt?.inside && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="row between"><span className="mono" style={{ fontSize: 12 }}>{pt.lat!.toFixed(4)}°N {Math.abs(pt.lon!).toFixed(4)}°W · {pt.pixel!.size_m} m pixel</span></div>
            <div>
              <div className="row" style={{ marginBottom: 6 }}><Satellite style={{ width: 14 }} /><strong style={{ fontSize: 12.5 }}>Observed evidence</strong><OriginBadge origin="derived" /></div>
              <dl className="kv">
                <dt>Water after event (S2)</dt><dd>{yesNo(pt.observations!.post_event_water)}</dd>
                <dt>Water before event (S2)</dt><dd>{yesNo(pt.observations!.pre_event_water)}</dd>
                <dt>Newly inundated (label)</dt><dd>{yesNo(pt.observations!.newly_inundated)}</dd>
                <dt>Water after event (S1 SAR)</dt><dd>{yesNo(pt.observations!.post_event_sar_water)}</dd>
              </dl>
            </div>
            {pt.model && (
              <div>
                <div className="row" style={{ marginBottom: 6 }}><strong style={{ fontSize: 12.5 }}>Model interpretation</strong><OriginBadge origin="model" /></div>
                <dl className="kv">
                  <dt>Out-of-fold probability (validated)</dt><dd>{fmt(pt.model.out_of_fold_probability, 3)}</dd>
                  <dt>Final-model probability (in-sample)</dt><dd>{fmt(pt.model.in_sample_probability, 3)}</dd>
                  <dt>Model version</dt><dd style={{ fontSize: 11 }}>{pt.model.model_version}</dd>
                </dl>
                <div className="faint" style={{ fontSize: 11.5, margin: '8px 0 6px' }}>Top SHAP contributions (log-odds; + raises, − lowers susceptibility)</div>
                <ShapBars items={pt.model.top_contributions} />
                <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>{pt.model.note}</div>
              </div>
            )}
            {pt.missing_inputs && pt.missing_inputs.length > 0 && (
              <Callout kind="warning"><strong>Missing inputs at this pixel:</strong> {pt.missing_inputs.join(', ')}. XGBoost routes missing values through learned default branches; treat this estimate with extra caution.</Callout>
            )}
          </div>
        )}
      </Panel>
    </div>
  )
}

const yesNo = (v: number | null | undefined) => (v === null || v === undefined ? 'no data (cloud / gap)' : v >= 0.5 ? 'yes' : 'no')

function ShapBars({ items }: { items: { feature: string; modality: string; value: number | null; shap_logit: number }[] }) {
  const mx = Math.max(...items.map((i) => Math.abs(i.shap_logit)), 1e-6)
  return (
    <div className="stack" style={{ gap: 4 }}>
      {items.map((i) => (
        <div key={i.feature} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 54px', gap: 8, alignItems: 'center', fontSize: 11.5 }}>
          <span title={`${i.modality} · value ${i.value ?? 'missing'}`} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <i className="swatch" style={{ background: MODALITY_COLOR[i.modality], marginRight: 6 }} />{i.feature}
          </span>
          <div style={{ position: 'relative', height: 10 }}>
            <div style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, borderLeft: '1px solid var(--line-2)' }} />
            <div style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 3, background: MODALITY_COLOR[i.modality],
              left: i.shap_logit >= 0 ? '50%' : `${50 - (Math.abs(i.shap_logit) / mx) * 50}%`, width: `${(Math.abs(i.shap_logit) / mx) * 50}%` }} />
          </div>
          <span className="mono" style={{ textAlign: 'right' }}>{i.shap_logit >= 0 ? '+' : ''}{i.shap_logit.toFixed(2)}</span>
        </div>
      ))}
    </div>
  )
}

const ABL_ORDER = ['satellite', 'satellite+meteorological', 'satellite+meteorological+geospatial', 'full (+historical)', 'geospatial only', 'meteorological only']

function ExperimentsTab({ r }: { r: FloodReport }) {
  const [metric, setMetric] = useState<'pr_auc' | 'roc_auc' | 'f1' | 'brier' | 'iou'>('pr_auc')
  const abl = ABL_ORDER.filter((k) => r.ablation[k])
  const mx = metric === 'brier' ? undefined : 1
  const fusionBest = Object.entries(r.fusion).sort((a, b) => (b[1].pooled_oof.pr_auc ?? 0) - (a[1].pooled_oof.pr_auc ?? 0))[0]
  return (
    <div className="grid cols-12">
      <div className="span-12">
        <Callout>
          <strong>Research question.</strong> Does combining modalities improve where-did-it-flood estimation on <em>spatially held-out</em> land? Validation: {r.validation.scheme},
          {` ${r.validation.block_km} km blocks, ${r.validation.n_folds} folds`}. Positive rate {fmt(r.data.prevalence * 100, 2)}% of {r.data.valid_pixels.toLocaleString()} pixels — PR-AUC of a random model equals the prevalence.
          Thresholds: {r.validation.threshold}.
        </Callout>
      </div>
      <Panel className="span-7" title="Modality ablation" subtitle="Pooled out-of-fold score; whisker = ± 1 SD across folds"
        tools={<div className="seg">{(['pr_auc', 'roc_auc', 'f1', 'iou', 'brier'] as const).map((m) => <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>{m.replace('_', '-').toUpperCase()}</button>)}</div>}
        foot={<span>{metric === 'brier' ? 'Lower is better.' : 'Higher is better.'} Logistic regression = transparent baseline; XGBoost = early fusion.</span>}>
        <div className="legend" style={{ marginBottom: 8 }}>
          <span><i className="swatch" style={{ background: 'var(--text-3)' }} />logistic regression</span>
          <span><i className="swatch" style={{ background: 'var(--accent)' }} />XGBoost</span>
        </div>
        {abl.map((k) => (
          <div key={k} style={{ marginBottom: 8 }}>
            <div className="row" style={{ gap: 6, marginBottom: 2 }}>
              <strong style={{ fontSize: 12.5 }}>{k}</strong>
              {r.ablation[k].modalities.map((m) => <i key={m} className="swatch" title={m} style={{ background: MODALITY_COLOR[m] }} />)}
            </div>
            <Bars max={mx} err items={[
              { label: 'logistic regression', value: r.ablation[k].logistic_regression.pooled_oof[metric], std: r.ablation[k].logistic_regression.fold_mean_std[metric]?.std, color: 'var(--text-3)' },
              { label: 'XGBoost', value: r.ablation[k].xgboost.pooled_oof[metric], std: r.ablation[k].xgboost.fold_mean_std[metric]?.std, color: 'var(--accent)' },
            ]} />
          </div>
        ))}
        {r.baselines.topographic_heuristic && (
          <div style={{ marginTop: 6 }}>
            <strong style={{ fontSize: 12.5 }}>No-training topographic heuristic (low HAND + flat)</strong>
            <Bars max={mx} items={[{ label: 'rank heuristic', value: r.baselines.topographic_heuristic.pooled_oof[metric], color: 'var(--series-5)' }]} />
          </div>
        )}
      </Panel>
      <div className="span-5 stack" style={{ gap: 16 }}>
        <Panel title="Fusion strategies" subtitle={`All modalities: ${r.fusion[Object.keys(r.fusion)[0]].modalities?.join(', ')}`}>
          <Bars max={mx} err items={Object.entries(r.fusion).map(([k, v]) => ({ label: k, value: v.pooled_oof[metric], std: v.fold_mean_std[metric]?.std, color: k === fusionBest[0] ? 'var(--accent)' : 'var(--series-1)' }))} />
          {Object.entries(r.fusion).filter(([, v]) => v.modality_weights).map(([k, v]) => (
            <div key={k} style={{ marginTop: 10 }}>
              <div className="faint" style={{ fontSize: 11.5, marginBottom: 4 }}>{k}: {k.startsWith('attention') ? 'mean attention weight per modality' : 'meta-learner coefficients'}</div>
              <div className="row wrap">{Object.entries(v.modality_weights!).map(([m, w]) => <span key={m} className="badge neutral"><i className="swatch" style={{ background: MODALITY_COLOR[m] }} />{m} {w.toFixed(2)}</span>)}</div>
            </div>
          ))}
        </Panel>
        <Panel title="Probability reliability" subtitle={`Early-fusion XGBoost · ECE ${r.fusion['early (XGBoost)']?.calibration.ece.toFixed(3)} · Brier ${fmt(r.fusion['early (XGBoost)']?.pooled_oof.brier, 4)}`}>
          <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
            <Calibration bins={r.fusion['early (XGBoost)'].calibration.bins} />
            <div className="faint" style={{ fontSize: 11.5 }}>Points on the dashed diagonal mean predicted probabilities match observed frequencies. Models are trained on a class-rebalanced sample, so probabilities are expected to be over-confident unless recalibrated — this is shown, not hidden.</div>
          </div>
        </Panel>
      </div>
      {r.block_size_sensitivity && <SensitivityPanel s={r.block_size_sensitivity} prevalence={r.data.prevalence} />}
      <Panel className="span-12" title="Fold-level results (early-fusion XGBoost)" subtitle="Spatial folds — variation shows how much performance depends on which land is held out">
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Fold</th><th className="num">Test pixels</th><th className="num">Prevalence</th><th className="num">Threshold</th><th className="num">Precision</th><th className="num">Recall</th><th className="num">F1</th><th className="num">ROC-AUC</th><th className="num">PR-AUC</th><th className="num">Brier</th></tr></thead>
            <tbody>
              {r.fusion['early (XGBoost)'].folds.map((f) => (
                <tr key={f.fold}><td>{f.fold}</td><td className="num">{f.n.toLocaleString()}</td><td className="num">{fmt(f.prevalence, 4)}</td><td className="num">{fmt(f.threshold, 3)}</td><td className="num">{fmt(f.precision)}</td><td className="num">{fmt(f.recall)}</td><td className="num">{fmt(f.f1)}</td><td className="num">{fmt(f.roc_auc)}</td><td className="num">{fmt(f.pr_auc)}</td><td className="num">{fmt(f.brier, 4)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}

function SensitivityPanel({ s, prevalence }: { s: NonNullable<FloodReport['block_size_sensitivity']>; prevalence: number }) {
  const sizes = Object.keys(s.results)
  const configs = Object.keys(s.results[sizes[0]] ?? {})
  return (
    <Panel className="span-12" title="Spatial-validation sensitivity: does the score survive larger held-out blocks?"
      subtitle={`${s.model}, ${s.n_folds} folds · pooled out-of-fold PR-AUC (± fold SD) by block size · random-model PR-AUC = ${fmt(prevalence, 3)}`}
      foot={<span>Larger blocks keep training land further from test land. Scores that fall sharply as blocks grow were partly earned from spatial proximity, not transferable knowledge.</span>}>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Modalities</th>{sizes.map((z) => <th key={z} className="num">{z}</th>)}<th className="num">Δ {sizes[0]} → {sizes[sizes.length - 1]}</th></tr></thead>
        <tbody>{configs.map((c) => {
          const a = s.results[sizes[0]][c]?.pr_auc, b = s.results[sizes[sizes.length - 1]][c]?.pr_auc
          return (
            <tr key={c}><td>{c}</td>
              {sizes.map((z) => <td key={z} className="num" style={{ whiteSpace: 'nowrap' }}>{fmt(s.results[z][c]?.pr_auc, 3)} <span className="faint">±{fmt(s.results[z][c]?.pr_auc_fold_std, 2)}</span></td>)}
              <td className="num">{a != null && b != null ? `${b - a >= 0 ? '+' : ''}${(b - a).toFixed(3)}` : '—'}</td></tr>
          )
        })}</tbody>
      </table></div>
    </Panel>
  )
}

function ExplainTab({ r }: { r: FloodReport }) {
  const imp = r.explainability.feature_importance.slice(0, 16)
  const tot = Object.values(r.explainability.modality_importance).reduce((a, b) => a + b, 0)
  return (
    <div className="grid cols-12">
      <Panel className="span-4" title="Reliance by modality" subtitle="Sum of mean |SHAP| over each modality's features">
        <Bars items={Object.entries(r.explainability.modality_importance).sort((a, b) => b[1] - a[1]).map(([m, v]) => ({ label: <ModalityTag m={m} />, value: v / tot, color: MODALITY_COLOR[m] }))} max={1} format={(v) => `${(v * 100).toFixed(0)}%`} />
        <div className="divider" />
        <div className="faint" style={{ fontSize: 11.5 }}>{r.explainability.method}. Importance describes what the model uses, not physical causality; correlated features (e.g. elevation and relative elevation) share credit.</div>
      </Panel>
      <Panel className="span-8" title="Feature importance" subtitle="Mean |SHAP value| (log-odds), final early-fusion model">
        <Bars items={imp.map((f) => ({ label: f.feature, sub: f.modality, value: f.mean_abs_shap, color: MODALITY_COLOR[f.modality] }))} format={(v) => v.toFixed(3)} />
      </Panel>
    </div>
  )
}

function DataTab({ manifest, report }: { manifest: any; report?: FloodReport }) {
  if (!manifest) return <EmptyState title="No manifest" />
  return (
    <div className="grid cols-12">
      <Panel className="span-6" title="Pipeline steps" subtitle={`Grid ${manifest.grid.width}×${manifest.grid.height} px · ${manifest.grid.transform[0]} m · ${manifest.grid.crs}`}>
        <table className="data">
          <tbody>
            {Object.entries(manifest.steps as Record<string, any>).map(([k, v]) => (
              <tr key={k}><td>{v.status === 'ok' ? <CheckCircle2 style={{ width: 15, color: 'var(--good)' }} /> : <CircleAlert style={{ width: 15, color: 'var(--critical)' }} />}</td>
                <td><strong>{k}</strong>{v.error && <div className="faint" style={{ fontSize: 11.5 }}>{v.error}</div>}</td><td className="num">{v.seconds ? `${v.seconds}s` : ''}</td></tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel className="span-6" title="Inputs by modality" subtitle="Constant layers (e.g. a single land-cover class) are excluded automatically">
        {report ? Object.entries(report.data.features).map(([m, fs]) => (
          <div key={m} style={{ marginBottom: 10 }}><ModalityTag m={m} /><div className="row wrap" style={{ marginTop: 5 }}>{fs.map((f) => <span key={f} className="badge neutral">{f}</span>)}</div></div>
        )) : <div className="faint">Model not trained yet.</div>}
        <div className="divider" />
        <div className="faint" style={{ fontSize: 12 }}>Label: {report?.label_definition ?? 'post-event water minus pre-event water'}. Post-event imagery is used only to build the label, never as an input.</div>
      </Panel>
      <Panel className="span-12" title="Known limitations">
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)' }}>{(report?.limitations ?? []).map((l) => <li key={l} style={{ marginBottom: 4 }}>{l}</li>)}</ul>
        {manifest.area.references?.length > 0 && <><div className="divider" /><div className="faint" style={{ fontSize: 12 }}>References: {manifest.area.references.join(' · ')}</div></>}
      </Panel>
    </div>
  )
}

function TrainPrompt({ areaKey, err }: { areaKey: string; err?: unknown }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const m = useMutation({ mutationFn: () => post('/jobs', { kind: 'flood_experiment', params: { area: areaKey } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }) })
  return (
    <EmptyState title="No trained model for this area yet">
      {err instanceof ApiError && !err.notAvailable ? err.message : 'Run the multimodal experiment (ablation + fusion + SHAP). It takes a few minutes and runs as a background job.'}
      <br /><br />
      {user && user.role !== 'viewer' ? (
        <button className="btn primary" onClick={() => m.mutate()} disabled={m.isPending || m.isSuccess}><Play />{m.isSuccess ? 'Job queued — see Reports → Jobs' : 'Run experiment'}</button>
      ) : <span className="faint">Sign in as an analyst (Settings) to start jobs.</span>}
    </EmptyState>
  )
}

export type { MapLayer }
