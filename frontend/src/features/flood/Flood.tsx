// Flood — a Stage page on a case study. The map is the study area: chapter 1 shows the satellite-observed water
// (the layer you pick), chapter 2 the model's out-of-fold susceptibility (click a pixel to inspect it), chapters
// 3–5 the experiments, the explanations and the pipeline. Observation and model are never drawn as the same thing.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, Play, Waves } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bars, Calibration } from '../../charts/charts'
import { Block, Chapter, Fact, Facts, PageHead, ProvenanceTag, Seg, Stage } from '../../components/kit'
import { Async, Callout, EmptyState, ErrorState, MODALITY_COLOR, ModalityTag, fmt, useMission } from '../../components/ui'
import { useAuth, useFloodAreas, useFloodManifest, useFloodReport, useLayers } from '../../hooks/useApi'
import { useUrlChoice, useUrlValue } from '../../hooks/useUrlState'
import { GeoMap, LegendScale, type Basemap } from '../../maps/GeoMap'
import { BASEMAP_LABEL } from '../../maps/basemaps'
import { ApiError, api, post } from '../../services/api'
import type { FloodInspect, FloodReport, MapLayer } from '../../types/api'
import { useI18n } from '../../app/i18n'

type Metric = 'pr_auc' | 'roc_auc' | 'f1' | 'brier' | 'iou'

export default function Flood() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('flood')
  const areas = useFloodAreas()
  const [areaKey, setAreaKey] = useUrlValue('area')
  const area = areas.data?.find((a) => a.key === areaKey) ?? areas.data?.[0]
  const report = useFloodReport(area?.key ?? null)
  const manifest = useFloodManifest(area?.key ?? null)
  const layers = useLayers()
  const [chapter, setChapter] = useUrlChoice<string>('chapter', ['observed', 'model', 'experiments', 'explain', 'data'])
  const [obsId, setObsId] = useUrlValue('layer')
  const [basemap, setBasemap] = useUrlChoice<Basemap>('basemap', ['satellite', 'relief'])
  const [showObs, setShowObs] = useState(false)
  const [pt, setPt] = useState<FloodInspect | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [inspectErr, setInspectErr] = useState<unknown>(null)

  const ls = useMemo(() => (layers.data ?? []).filter((l) => area && l.id.startsWith(`flood.${area.key}.`)), [layers.data, area])
  const obs = ls.filter((l) => ['observation', 'input', 'reference'].includes(l.category))
  const obsLayer = obs.find((l) => l.id === obsId) ?? obs.find((l) => l.id.endsWith('.flood_label')) ?? obs[0]
  const label = ls.find((l) => l.id.endsWith('.flood_label'))
  const sus = ls.find((l) => l.category === 'susceptibility')

  const chapters = [
    { id: 'observed', label: fr ? 'Observé' : 'Observed' },
    { id: 'model', label: fr ? 'Susceptibilité' : 'Susceptibility' },
    { id: 'experiments', label: fr ? 'Expériences' : 'Experiments' },
    { id: 'explain', label: fr ? 'Explication' : 'Explanation' },
    { id: 'data', label: fr ? 'Données' : 'Data' },
  ]

  if (areas.isLoading) return <div className="pad"><Async q={areas} h={400}>{() => null}</Async></div>
  if (areas.error) return <div className="pad"><ErrorState error={areas.error} what={fr ? 'les zones d’étude' : 'flood study areas'} /></div>
  if (!area) return (
    <div className="pad"><EmptyState title={fr ? 'Aucune zone d’étude inondation ingérée' : 'No flood study area ingested'} icon={<Waves />}>
      {fr ? 'Lancez l’ingestion inondation' : 'Run the flood ingestion job'} (<span className="mono">python -m data_engineering.pipelines.flood_event</span>).</EmptyState></div>
  )

  const steps = manifest.data?.steps ?? {}
  const agr = steps.cross_sensor_agreement
  const b = manifest.data?.bounds_wgs84 ?? sus?.bounds ?? obsLayer?.bounds
  const bounds = b ? ([[b[0], b[1]], [b[2], b[3]]] as [[number, number], [number, number]]) : undefined
  const onModel = chapter !== 'observed' && !!sus
  const rasters = onModel
    ? [{ id: sus!.id, url: sus!.image_url!, bounds: sus!.bounds!, opacity: showObs ? 0.55 : chapter === 'model' ? 0.88 : 0.6 }, ...(showObs && label ? [{ id: label.id, url: label.image_url!, bounds: label.bounds!, opacity: 0.9 }] : [])]
    : obsLayer ? [{ id: obsLayer.id, url: obsLayer.image_url!, bounds: obsLayer.bounds!, opacity: 0.9 }] : []
  const shown: MapLayer | undefined = onModel ? sus : obsLayer
  const inspect = async (lon: number, lat: number) => {
    if (!onModel) return
    setInspecting(true); setInspectErr(null)
    try { setPt(await api<FloodInspect>(`/flood/${area.key}/inspect?lon=${lon}&lat=${lat}`)) } catch (e) { setInspectErr(e) } finally { setInspecting(false) }
    if (chapter !== 'model') document.getElementById('ch-model')?.scrollIntoView({ block: 'start' })
  }
  const bestPr = report.data ? Math.max(...Object.values(report.data.fusion).map((f) => f.pooled_oof.pr_auc ?? 0)) : null

  return (
    <Stage hazard="flood" active={chapter} onActive={setChapter} chapters={chapters}
      map={bounds ? <GeoMap basemap={basemap} labels={false} ticks="none" padding={24} bounds={bounds} rasters={rasters} onClick={inspect} /> : <GeoMap />}
      mapCaption={shown && <>
        <div className="sc-title"><span>{shown.title}</span><Seg size="sm" label={fr ? 'Fond de carte' : 'Basemap'} value={basemap} onChange={setBasemap} options={(['satellite', 'relief'] as Basemap[]).map((x) => [x, BASEMAP_LABEL[x]] as const)} /></div>
        {onModel ? <LegendScale palette={sus!.legend.palette} vmin={0} vmax={1} units={fr ? 'probabilité' : 'probability'} />
          : <LegendScale palette={shown.legend.palette} vmin={shown.legend.vmin} vmax={shown.legend.vmax} units={shown.units} discrete={shown.legend.discrete} />}
        <div style={{ marginTop: 8 }}><ProvenanceTag type={onModel ? 'model' : shown.origin} source={shown.source_datasets.join(', ')} /></div>
        {chapter === 'model' && <div className="faint" style={{ marginTop: 6 }}>{fr ? 'Cliquez un pixel pour l’inspecter.' : 'Click a pixel to inspect it.'}</div>}
      </>}
      head={<PageHead photo={area.key.startsWith('iriqui') ? 'flood' : undefined /* the photo shows Lake Iriqui */} kicker={<><i className="kchip" />{fr ? 'Inondation · étude de cas' : 'Flood · case study'}</>}
        title={area.name}
        lede={<>{area.event}. {fr ? 'L’eau observée par satellite et l’estimation de susceptibilité du modèle sont montrées séparément. Aucune des deux n’est une prévision de crue.' : 'Satellite-observed water and the model’s susceptibility estimate are shown separately. Neither is a flood forecast.'}</>}
        question={mission.question}
        aside={areas.data!.length > 1 ? <label className="field">{fr ? 'Zone d’étude' : 'Study area'}<select value={area.key} onChange={(e) => { setAreaKey(e.target.value); setPt(null) }}>{areas.data!.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</select></label> : undefined} />}>

      <Chapter id="observed" n="01" title={fr ? 'L’eau que les satellites ont vue' : 'The water satellites saw'}
        lede={fr ? 'Deux capteurs indépendants — optique (Sentinel-2) et radar (Sentinel-1). Aucun n’est la vérité terrain ; leur accord mesure la confiance.' : 'Two independent sensors — optical (Sentinel-2) and radar (Sentinel-1). Neither is ground truth; their agreement measures confidence.'}>
        <Facts cols={3}>
          <Fact label={fr ? 'Eau après l’événement (optique)' : 'Water after the event (optical)'} value={fmt(steps.post_event_water?.water_area_km2, 1)} unit="km²" origin="derived" source="Sentinel-2 MNDWI" size="lg" tone="flood" />
          <Fact label={fr ? 'Eau après l’événement (radar)' : 'Water after the event (radar)'} value={fmt(agr?.s1_water_km2, 1)} unit="km²" origin="derived" source="Sentinel-1 VV · Otsu" />
          <Fact label={fr ? 'Accord optique ↔ radar' : 'Optical ↔ radar agreement'} value={fmt(agr?.iou_s2_vs_s1, 2)} unit="IoU" origin="derived" source="S2 × S1" />
        </Facts>
        <Block title={fr ? 'Couche affichée sur la carte' : 'Layer shown on the map'} note={fr ? 'Dérivées d’observations satellite — pas de sortie de modèle' : 'Derived from satellite observations — not model output'}>
          <div className="pick-list" role="radiogroup" aria-label={fr ? 'Couche d’observation' : 'Observation layer'}>
            {obs.map((l) => (
              <button key={l.id} role="radio" aria-checked={obsLayer?.id === l.id} onClick={() => setObsId(l.id)}>
                <span>{l.title}</span><span className="mono faint">{l.category}</span>
              </button>
            ))}
          </div>
        </Block>
        <Block title={fr ? 'Acquisitions utilisées' : 'Acquisitions used'}>
          <dl className="kv">
            <dt>{fr ? 'Dates S2 après' : 'Post-event S2 dates'}</dt><dd>{steps.post_event_water?.dates?.join(', ') ?? '—'}</dd>
            <dt>{fr ? 'Couverture après' : 'Post-event coverage'}</dt><dd>{fmt((steps.post_event_water?.coverage ?? Number.NaN) * 100, 1)} %</dd>
            <dt>{fr ? 'Scènes S2 avant' : 'Pre-event S2 scenes'}</dt><dd>{steps.pre_event_satellite?.scenes_read ?? '—'}</dd>
            <dt>{fr ? 'Dates S1 après' : 'S1 post dates'}</dt><dd>{steps.sentinel1?.post?.dates?.join(', ') ?? '—'}</dd>
            <dt>{fr ? 'Seuil SAR' : 'SAR threshold'}</dt><dd>{fmt(steps.sentinel1?.post?.otsu_threshold_db, 1)} dB</dd>
          </dl>
        </Block>
      </Chapter>

      <Chapter id="model" n="02" title={fr ? 'Où le modèle situe la susceptibilité' : 'Where the model places susceptibility'}
        lede={fr ? 'Chaque pixel est prédit par un modèle qui n’a jamais vu son bloc de 5 km. Cliquez un pixel : observations et interprétation du modèle restent séparées.' : 'Each pixel is predicted by a model that never saw its 5 km block. Click a pixel: observations and model interpretation stay apart.'}>
        {!area.has_model || !sus ? <TrainPrompt areaKey={area.key} fr={fr} /> : (
          <>
            <Facts cols={2}>
              <Fact label={fr ? 'Meilleur PR-AUC (validation spatiale)' : 'Best PR-AUC (spatial CV)'} value={bestPr == null ? '—' : fmt(bestPr, 3)} origin="model" source={fr ? 'blocs spatiaux' : 'spatial blocks'} tone="flood" />
              <Fact label={fr ? 'Hasard (= prévalence)' : 'Random (= prevalence)'} value={report.data ? fmt(report.data.data.prevalence, 3) : '—'} note={fr ? 'PR-AUC d’un modèle aléatoire' : 'PR-AUC of a random model'} origin="derived" />
            </Facts>
            <label className="check"><input type="checkbox" checked={showObs} onChange={(e) => setShowObs(e.target.checked)} />{fr ? 'Superposer l’inondation observée' : 'Overlay observed inundation'}</label>
            <Block title={fr ? 'Inspection du pixel' : 'Pixel inspection'}>
              {inspecting && <p className="faint" role="status">{fr ? 'Lecture du pixel…' : 'Reading pixel…'}</p>}
              {inspectErr ? <ErrorState error={inspectErr} what={fr ? 'le pixel' : 'the pixel'} /> : null}
              {!pt && !inspecting && !inspectErr && <div className="state"><h4>{fr ? 'Cliquez la carte' : 'Click the map'}</h4><p>{fr ? 'Vous verrez les observations au pixel, les entrées manquantes et les contributions SHAP.' : 'You will see the observations at the pixel, missing-input warnings and SHAP contributions.'}</p></div>}
              {pt && !pt.inside && <div className="state"><h4>{fr ? 'Hors de la zone d’étude' : 'Outside the study area'}</h4></div>}
              {pt?.inside && <Inspection pt={pt} fr={fr} />}
            </Block>
          </>
        )}
      </Chapter>

      <Chapter id="experiments" n="03" title={fr ? 'Combiner les sources aide-t-il vraiment ?' : 'Does combining sources really help?'}
        lede={fr ? 'Ablation par modalité et stratégies de fusion, évaluées sur des terres tenues à l’écart.' : 'Modality ablation and fusion strategies, scored on held-out land.'}>
        {report.data ? <Experiments r={report.data} fr={fr} /> : <TrainPrompt areaKey={area.key} err={report.error} fr={fr} />}
      </Chapter>

      <Chapter id="explain" n="04" title={fr ? 'Sur quoi le modèle s’appuie' : 'What the model relies on'}
        lede={fr ? 'L’importance décrit ce que le modèle utilise, pas une causalité physique.' : 'Importance describes what the model uses, not physical causality.'}>
        {report.data ? <Explain r={report.data} fr={fr} /> : <TrainPrompt areaKey={area.key} err={report.error} fr={fr} />}
      </Chapter>

      <Chapter id="data" n="05" title={fr ? 'Chaîne de traitement et limites' : 'Pipeline and limits'}>
        <DataSection manifest={manifest.data} report={report.data} fr={fr} />
      </Chapter>
    </Stage>
  )
}

const yesNo = (v: number | null | undefined, fr: boolean) => (v === null || v === undefined ? (fr ? 'pas de donnée (nuage / lacune)' : 'no data (cloud / gap)') : v >= 0.5 ? (fr ? 'oui' : 'yes') : (fr ? 'non' : 'no'))

function Inspection({ pt, fr }: { pt: FloodInspect; fr: boolean }) {
  return (
    <div className="stack" style={{ gap: 18 }}>
      <span className="mono faint">{pt.lat!.toFixed(4)}°N {Math.abs(pt.lon!).toFixed(4)}°W · {pt.pixel!.size_m} m</span>
      <div>
        <div className="row between" style={{ marginBottom: 6 }}><strong>{fr ? 'Ce qui a été observé' : 'What was observed'}</strong><ProvenanceTag type="derived" /></div>
        <dl className="kv">
          <dt>{fr ? 'Eau après (S2)' : 'Water after (S2)'}</dt><dd>{yesNo(pt.observations!.post_event_water, fr)}</dd>
          <dt>{fr ? 'Eau avant (S2)' : 'Water before (S2)'}</dt><dd>{yesNo(pt.observations!.pre_event_water, fr)}</dd>
          <dt>{fr ? 'Nouvellement inondé (étiquette)' : 'Newly inundated (label)'}</dt><dd>{yesNo(pt.observations!.newly_inundated, fr)}</dd>
          <dt>{fr ? 'Eau après (radar S1)' : 'Water after (S1 SAR)'}</dt><dd>{yesNo(pt.observations!.post_event_sar_water, fr)}</dd>
        </dl>
      </div>
      {pt.model && (
        <div>
          <div className="row between" style={{ marginBottom: 6 }}><strong>{fr ? 'Ce que le modèle en pense' : 'What the model makes of it'}</strong><ProvenanceTag type="model" /></div>
          <dl className="kv">
            <dt>{fr ? 'Probabilité hors pli (validée)' : 'Out-of-fold probability (validated)'}</dt><dd>{fmt(pt.model.out_of_fold_probability, 3)}</dd>
            <dt>{fr ? 'Probabilité modèle final (intra-échantillon)' : 'Final-model probability (in-sample)'}</dt><dd>{fmt(pt.model.in_sample_probability, 3)}</dd>
            <dt>{fr ? 'Version' : 'Model version'}</dt><dd className="mono" style={{ fontSize: 11 }}>{pt.model.model_version}</dd>
          </dl>
          <p className="faint" style={{ fontSize: 12, margin: '12px 0 8px' }}>{fr ? 'Principales contributions SHAP (log-odds ; + augmente, − diminue)' : 'Top SHAP contributions (log-odds; + raises, − lowers)'}</p>
          <ShapBars items={pt.model.top_contributions} />
          <p className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>{pt.model.note}</p>
        </div>
      )}
      {pt.missing_inputs && pt.missing_inputs.length > 0 && (
        <Callout kind="warning"><strong>{fr ? 'Entrées manquantes à ce pixel :' : 'Missing inputs at this pixel:'}</strong> {pt.missing_inputs.join(', ')}. {fr ? 'XGBoost suit des branches par défaut apprises ; prudence accrue.' : 'XGBoost routes missing values through learned default branches; treat with extra caution.'}</Callout>
      )}
    </div>
  )
}

function ShapBars({ items }: { items: { feature: string; modality: string; value: number | null; shap_logit: number }[] }) {
  const mx = Math.max(...items.map((i) => Math.abs(i.shap_logit)), 1e-6)
  return (
    <div className="shap">
      {items.map((i) => (
        <div key={i.feature} className="shap-row">
          <span className="shap-name" title={`${i.modality} · value ${i.value ?? 'missing'}`}><i className="swatch" style={{ background: MODALITY_COLOR[i.modality] }} />{i.feature}</span>
          <div className="shap-track">
            <i className="shap-zero" />
            <i className="shap-bar" style={{ background: MODALITY_COLOR[i.modality], left: i.shap_logit >= 0 ? '50%' : `${50 - (Math.abs(i.shap_logit) / mx) * 50}%`, width: `${(Math.abs(i.shap_logit) / mx) * 50}%` }} />
          </div>
          <span className="mono shap-v">{i.shap_logit >= 0 ? '+' : ''}{i.shap_logit.toFixed(2)}</span>
        </div>
      ))}
    </div>
  )
}

const ABL_ORDER = ['satellite', 'satellite+meteorological', 'satellite+meteorological+geospatial', 'full (+historical)', 'geospatial only', 'meteorological only']

function Experiments({ r, fr }: { r: FloodReport; fr: boolean }) {
  const [metric, setMetric] = useState<Metric>('pr_auc')
  const abl = ABL_ORDER.filter((k) => r.ablation[k])
  const mx = metric === 'brier' ? undefined : 1
  const fusionBest = Object.entries(r.fusion).sort((a, b) => (b[1].pooled_oof.pr_auc ?? 0) - (a[1].pooled_oof.pr_auc ?? 0))[0]
  const early = r.fusion['early (XGBoost)']
  return (
    <>
      <p className="method" style={{ margin: 0 }}>
        Validation : {r.validation.scheme}, {r.validation.block_km} km, {r.validation.n_folds} {fr ? 'plis' : 'folds'}. {fr ? 'Taux positif' : 'Positive rate'} {fmt(r.data.prevalence * 100, 2)} % {fr ? 'de' : 'of'} {r.data.valid_pixels.toLocaleString()} pixels. {fr ? 'Seuils' : 'Thresholds'} : {r.validation.threshold}.
      </p>
      <Block title={fr ? 'Ablation par modalité' : 'Modality ablation'} note={fr ? 'Score hors pli groupé ; moustache = ± 1 écart-type entre plis' : 'Pooled out-of-fold score; whisker = ± 1 SD across folds'}
        tools={<Seg size="sm" label={fr ? 'Métrique' : 'Metric'} value={metric} onChange={setMetric} options={(['pr_auc', 'roc_auc', 'f1', 'iou', 'brier'] as const).map((m) => [m, m.replace('_', '-').toUpperCase()] as const)} />}
        foot={<><ProvenanceTag type="model" source={fr ? 'validation croisée spatiale' : 'spatial cross-validation'} /><span>{metric === 'brier' ? (fr ? 'Plus bas = meilleur.' : 'Lower is better.') : (fr ? 'Plus haut = meilleur.' : 'Higher is better.')}</span></>}>
        <div className="legend" style={{ marginBottom: 10 }}>
          <span><i className="swatch" style={{ background: 'var(--rule-2)' }} />{fr ? 'régression logistique' : 'logistic regression'}</span>
          <span><i className="swatch" style={{ background: 'var(--flood)' }} />XGBoost</span>
        </div>
        {abl.map((k) => (
          <div key={k} className="abl">
            <div className="abl-h"><strong>{k}</strong>{r.ablation[k].modalities.map((m) => <i key={m} className="swatch" title={m} style={{ background: MODALITY_COLOR[m] }} />)}</div>
            <Bars max={mx} err items={[
              { label: fr ? 'régression logistique' : 'logistic regression', value: r.ablation[k].logistic_regression.pooled_oof[metric], std: r.ablation[k].logistic_regression.fold_mean_std[metric]?.std, color: 'var(--rule-2)' },
              { label: 'XGBoost', value: r.ablation[k].xgboost.pooled_oof[metric], std: r.ablation[k].xgboost.fold_mean_std[metric]?.std, color: 'var(--flood)' },
            ]} />
          </div>
        ))}
        {r.baselines.topographic_heuristic && (
          <div className="abl">
            <div className="abl-h"><strong>{fr ? 'Heuristique topographique sans apprentissage' : 'No-training topographic heuristic'}</strong></div>
            <Bars max={mx} items={[{ label: 'low HAND + flat', value: r.baselines.topographic_heuristic.pooled_oof[metric], color: 'var(--series-5)' }]} />
          </div>
        )}
      </Block>
      <Block title={fr ? 'Stratégies de fusion' : 'Fusion strategies'} note={`${fr ? 'Toutes modalités' : 'All modalities'} : ${r.fusion[Object.keys(r.fusion)[0]].modalities?.join(', ')}`}>
        <Bars max={mx} err items={Object.entries(r.fusion).map(([k, v]) => ({ label: k, value: v.pooled_oof[metric], std: v.fold_mean_std[metric]?.std, color: k === fusionBest[0] ? 'var(--flood)' : 'var(--rule-2)' }))} />
        {Object.entries(r.fusion).filter(([, v]) => v.modality_weights).map(([k, v]) => (
          <div key={k} style={{ marginTop: 12 }}>
            <div className="faint" style={{ fontSize: 12, marginBottom: 6 }}>{k} : {k.startsWith('attention') ? (fr ? 'poids d’attention moyen par modalité' : 'mean attention weight per modality') : (fr ? 'coefficients du méta-apprenant' : 'meta-learner coefficients')}</div>
            <div className="row wrap">{Object.entries(v.modality_weights!).map(([m, w]) => <span key={m} className="tag"><i className="swatch" style={{ background: MODALITY_COLOR[m] }} />{m} {w.toFixed(2)}</span>)}</div>
          </div>
        ))}
      </Block>
      {early && (
        <Block title={fr ? 'Fiabilité des probabilités' : 'Probability reliability'} note={`XGBoost early fusion · ECE ${early.calibration.ece.toFixed(3)} · Brier ${fmt(early.pooled_oof.brier, 4)}`}>
          <div className="calib">
            <Calibration bins={early.calibration.bins} />
            <p className="faint">{fr ? 'Sur la diagonale, les probabilités prédites égalent les fréquences observées. Le modèle est entraîné sur un échantillon rééquilibré : il est attendu sur-confiant sans recalibration — c’est montré, pas caché.' : 'On the diagonal, predicted probabilities match observed frequencies. The model is trained on a rebalanced sample, so it is expected to be over-confident unless recalibrated — this is shown, not hidden.'}</p>
          </div>
        </Block>
      )}
      {r.block_size_sensitivity && <Sensitivity s={r.block_size_sensitivity} prevalence={r.data.prevalence} fr={fr} />}
      {early && (
        <Block title={fr ? 'Résultats par pli (XGBoost early fusion)' : 'Fold-level results (XGBoost early fusion)'} note={fr ? 'La variation montre combien la performance dépend des terres tenues à l’écart' : 'Variation shows how much performance depends on which land is held out'}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{fr ? 'Pli' : 'Fold'}</th><th className="num">n</th><th className="num">{fr ? 'Prév.' : 'Prev.'}</th><th className="num">{fr ? 'Seuil' : 'Thr.'}</th><th className="num">P</th><th className="num">R</th><th className="num">F1</th><th className="num">ROC</th><th className="num">PR</th><th className="num">Brier</th></tr></thead>
              <tbody>{early.folds.map((f) => (
                <tr key={f.fold}><td>{f.fold}</td><td className="num">{f.n.toLocaleString()}</td><td className="num">{fmt(f.prevalence, 4)}</td><td className="num">{fmt(f.threshold, 3)}</td><td className="num">{fmt(f.precision)}</td><td className="num">{fmt(f.recall)}</td><td className="num">{fmt(f.f1)}</td><td className="num">{fmt(f.roc_auc)}</td><td className="num">{fmt(f.pr_auc)}</td><td className="num">{fmt(f.brier, 4)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Block>
      )}
    </>
  )
}

function Sensitivity({ s, prevalence, fr }: { s: NonNullable<FloodReport['block_size_sensitivity']>; prevalence: number; fr: boolean }) {
  const sizes = Object.keys(s.results)
  const configs = Object.keys(s.results[sizes[0]] ?? {})
  return (
    <Block title={fr ? 'Le score tient-il avec des blocs plus grands ?' : 'Does the score survive larger held-out blocks?'}
      note={`${s.model}, ${s.n_folds} ${fr ? 'plis' : 'folds'} · PR-AUC (± ${fr ? 'écart-type' : 'SD'}) · ${fr ? 'hasard' : 'random'} = ${fmt(prevalence, 3)}`}
      foot={<span>{fr ? 'Un score qui chute quand les blocs grandissent devait une partie de sa valeur à la proximité spatiale.' : 'A score that falls as blocks grow was partly earned from spatial proximity, not transferable knowledge.'}</span>}>
      <div className="table-wrap"><table>
        <thead><tr><th>{fr ? 'Modalités' : 'Modalities'}</th>{sizes.map((z) => <th key={z} className="num">{z}</th>)}<th className="num">Δ</th></tr></thead>
        <tbody>{configs.map((c) => {
          const a = s.results[sizes[0]][c]?.pr_auc, b = s.results[sizes[sizes.length - 1]][c]?.pr_auc
          return (
            <tr key={c}><td>{c}</td>
              {sizes.map((z) => <td key={z} className="num" style={{ whiteSpace: 'nowrap' }}>{fmt(s.results[z][c]?.pr_auc, 3)} <span className="faint">±{fmt(s.results[z][c]?.pr_auc_fold_std, 2)}</span></td>)}
              <td className="num">{a != null && b != null ? `${b - a >= 0 ? '+' : ''}${(b - a).toFixed(3)}` : '—'}</td></tr>
          )
        })}</tbody>
      </table></div>
    </Block>
  )
}

function Explain({ r, fr }: { r: FloodReport; fr: boolean }) {
  const imp = r.explainability.feature_importance.slice(0, 16)
  const tot = Object.values(r.explainability.modality_importance).reduce((a, b) => a + b, 0)
  return (
    <>
      <Block title={fr ? 'Dépendance par modalité' : 'Reliance by modality'} note={fr ? 'Somme des |SHAP| moyens des variables de chaque modalité' : 'Sum of mean |SHAP| over each modality’s features'} foot={<ProvenanceTag type="model" source="SHAP" />}>
        <Bars items={Object.entries(r.explainability.modality_importance).sort((a, b) => b[1] - a[1]).map(([m, v]) => ({ label: <ModalityTag m={m} />, value: v / tot, color: MODALITY_COLOR[m] }))} max={1} format={(v) => `${(v * 100).toFixed(0)}%`} />
      </Block>
      <Block title={fr ? 'Importance des variables' : 'Feature importance'} note={fr ? '|SHAP| moyen (log-odds), modèle final' : 'Mean |SHAP| (log-odds), final model'}>
        <Bars items={imp.map((f) => ({ label: f.feature, sub: f.modality, value: f.mean_abs_shap, color: MODALITY_COLOR[f.modality] }))} format={(v) => v.toFixed(3)} />
      </Block>
      <p className="method" style={{ margin: 0 }}>{r.explainability.method}. {fr ? 'Les variables corrélées (altitude et altitude relative) se partagent le crédit.' : 'Correlated features (e.g. elevation and relative elevation) share credit.'}</p>
    </>
  )
}

function DataSection({ manifest, report, fr }: { manifest: any; report?: FloodReport; fr: boolean }) {
  if (!manifest) return <div className="state"><h4>{fr ? 'Pas de manifeste' : 'No manifest'}</h4></div>
  return (
    <>
      <Block title={fr ? 'Étapes de la chaîne' : 'Pipeline steps'} note={`${fr ? 'Grille' : 'Grid'} ${manifest.grid.width}×${manifest.grid.height} px · ${manifest.grid.transform[0]} m · ${manifest.grid.crs}`}>
        <ul className="steps">
          {Object.entries(manifest.steps as Record<string, any>).map(([k, v]) => (
            <li key={k} className={v.status === 'ok' ? 'ok' : 'ko'}>
              {v.status === 'ok' ? <Check aria-label="ok" /> : <CircleAlert aria-label={fr ? 'échec' : 'failed'} />}
              <span><b>{k}</b>{v.error && <small>{v.error}</small>}</span>
              <span className="mono faint">{v.seconds ? `${v.seconds}s` : ''}</span>
            </li>
          ))}
        </ul>
      </Block>
      <Block title={fr ? 'Entrées par modalité' : 'Inputs by modality'} note={fr ? 'Les couches constantes sont exclues automatiquement' : 'Constant layers are excluded automatically'}>
        {report ? Object.entries(report.data.features).map(([m, fs]) => (
          <div key={m} style={{ marginBottom: 12 }}><ModalityTag m={m} /><div className="row wrap" style={{ marginTop: 6, gap: 6 }}>{fs.map((f) => <span key={f} className="tag">{f}</span>)}</div></div>
        )) : <p className="faint">{fr ? 'Modèle pas encore entraîné.' : 'Model not trained yet.'}</p>}
        <p className="faint" style={{ fontSize: 12.5 }}>{fr ? 'Étiquette' : 'Label'} : {report?.label_definition ?? 'post-event water minus pre-event water'}. {fr ? 'L’imagerie post-événement ne sert qu’à construire l’étiquette, jamais comme entrée.' : 'Post-event imagery is used only to build the label, never as an input.'}</p>
      </Block>
      <div className="method">
        <h4>{fr ? 'Limites connues' : 'Known limitations'}</h4>
        <ul>{(report?.limitations ?? []).map((l) => <li key={l}>{l}</li>)}</ul>
        {manifest.area.references?.length > 0 && <p style={{ marginTop: 10 }}>{fr ? 'Références' : 'References'} : {manifest.area.references.join(' · ')}</p>}
      </div>
    </>
  )
}

function TrainPrompt({ areaKey, err, fr }: { areaKey: string; err?: unknown; fr: boolean }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const m = useMutation({ mutationFn: () => post('/jobs', { kind: 'flood_experiment', params: { area: areaKey } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }) })
  return (
    <div className="state">
      <h4>{fr ? 'Aucun modèle entraîné pour cette zone' : 'No trained model for this area yet'}</h4>
      <p>{err instanceof ApiError && !err.notAvailable ? err.message : (fr ? 'Lancez l’expérience multimodale (ablation + fusion + SHAP). Quelques minutes, en tâche de fond.' : 'Run the multimodal experiment (ablation + fusion + SHAP). It takes a few minutes and runs as a background job.')}</p>
      {user && user.role !== 'viewer'
        ? <button className="btn" onClick={() => m.mutate()} disabled={m.isPending || m.isSuccess}><Play />{m.isSuccess ? (fr ? 'Tâche en file — voir Rapports' : 'Job queued — see Reports') : (fr ? 'Lancer l’expérience' : 'Run experiment')}</button>
        : <p className="faint">{fr ? 'Connectez-vous comme analyste (Paramètres) pour lancer des tâches.' : 'Sign in as an analyst (Settings) to start jobs.'}</p>}
      {m.error ? <ErrorState error={m.error} what={fr ? 'la tâche' : 'the job'} /> : null}
    </div>
  )
}
