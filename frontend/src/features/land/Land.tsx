// Land degradation — a Stage page on the study area. Chapter 1 shows the place itself (Sentinel-2 mosaic, no layer);
// chapter 2 lays the change layers over it (trend class, slope…); chapter 3 is the year-by-year record; chapter 4
// the method and why a decline is a signal to investigate, not a diagnosis.
import { Link } from 'react-router-dom'
import { Bars, LineChart } from '../../charts/charts'
import { Block, Chapter, Fact, Facts, PageHead, ProvenanceTag, Seg, Stage } from '../../components/kit'
import { Async, Callout, fmt, useMission } from '../../components/ui'
import { useLand, useLayers } from '../../hooks/useApi'
import { useUrlChoice, useUrlValue } from '../../hooks/useUrlState'
import { GeoMap, LegendScale } from '../../maps/GeoMap'
import { useI18n } from '../../app/i18n'

export default function Land() {
  const { lang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('land')
  const land = useLand()
  const layers = useLayers()
  const [chapter, setChapter] = useUrlChoice<string>('chapter', ['place', 'change', 'years', 'method'])
  const [layerId, setLayerId] = useUrlValue('layer')
  const a = land.data?.[0]
  const ls = a ? (layers.data ?? []).filter((l) => l.id.startsWith(`land.${a.key}.`)) : []
  const layer = ls.find((l) => l.id === layerId) ?? ls[0]
  const showLayer = chapter !== 'place' && !!layer
  const short = (t: string) => t.replace(/^.*?—\s*/, '')

  const chapters = [
    { id: 'place', label: fr ? 'Le lieu' : 'The place' },
    { id: 'change', label: fr ? 'Ce qui a changé' : 'What changed' },
    { id: 'years', label: fr ? 'Année par année' : 'Year by year' },
    { id: 'method', label: fr ? 'Méthode' : 'Method' },
  ]

  return (
    <Stage hazard="land" active={chapter} onActive={setChapter} chapters={chapters}
      map={a ? <GeoMap basemap="satellite" labels={false} padding={30} ticks="none"
        bounds={[[a.bounds_wgs84[0], a.bounds_wgs84[1]], [a.bounds_wgs84[2], a.bounds_wgs84[3]]]}
        rasters={showLayer ? [{ id: layer.id, url: layer.image_url!, bounds: layer.bounds!, opacity: 0.85 }] : []} />
        : <GeoMap />}
      mapCaption={a && (showLayer
        ? <><div className="sc-title"><span>{short(layer.title)}</span></div>
            <LegendScale palette={layer.legend.palette} vmin={layer.legend.vmin} vmax={layer.legend.vmax} units={layer.units} discrete={layer.legend.discrete} /></>
        : <><div className="sc-title">{a.area.name}</div><span className="faint">{fr ? 'Mosaïque Sentinel-2 sans nuages (EOX) — aucune couche d’analyse' : 'Sentinel-2 cloudless mosaic (EOX) — no analysis layer'}</span></>)}
      head={<PageHead photo="land" kicker={<><i className="kchip" />{fr ? 'Dégradation des terres' : 'Land degradation'}</>}
        title={fr ? <>Le vert <em>recule</em>-t-il&nbsp;?</> : <>Is the green <em>retreating</em>?</>}
        lede={fr ? 'Un printemps par an, vu par Sentinel-2, pixel par pixel : où la végétation s’est clairsemée, où elle a reverdi. Un signal à aller vérifier sur le terrain, pas un verdict.' : 'One spring a year, seen by Sentinel-2, pixel by pixel: where vegetation thinned, where it greened. A signal to check on the ground, not a verdict.'}
        question={mission.question} />}>

      <Async q={land} what={fr ? 'les analyses de dégradation' : 'land-degradation analyses'} h={320} empty={(d) => d.length === 0}>{(areas) => {
        const a = areas[0]
        const years = a.years.map(String)
        return (
          <>
            <Chapter id="place" n="01" title={a.area.name}
              lede={fr ? `${a.years.length} composites annuels, ${a.years[0]}–${a.years.at(-1)}. La carte montre d’abord le terrain tel que le voit Sentinel-2.` : `${a.years.length} annual composites, ${a.years[0]}–${a.years.at(-1)}. The map first shows the ground as Sentinel-2 sees it.`}>
              <Facts cols={2}>
                <Fact label={fr ? 'Zone d’étude' : 'Study area'} value={fmt(a.area_km2.study_area, 0)} unit="km²" origin="observed" source="Sentinel-2" size="lg" tone="land" />
                <Fact label={fr ? 'Végétalisée au moins une année' : 'Vegetated at least once'} value={fmt(a.area_km2.analysed_vegetated, 1)} unit="km²" origin="derived" source="NDVI" />
              </Facts>
            </Chapter>

            <Chapter id="change" n="02" title={fr ? 'Ce qui a changé' : 'What changed'}
              lede={fr ? 'Les pixels dont la tendance est significative (Mann–Kendall p < 0,05). Changez de couche dans la légende de la carte.' : 'Pixels whose trend is significant (Mann–Kendall p < 0.05). Switch layers in the map legend.'}>
              <Facts cols={2}>
                <Fact label={fr ? 'Déclin significatif du NDVI' : 'Significant NDVI decline'} value={fmt(a.area_km2.persistent_decline, 1)} unit="km²" note={fr ? 'signal de dépistage, pas un diagnostic' : 'screening signal, not a diagnosis'} origin="derived" source="Mann–Kendall" tone="land" />
                <Fact label={fr ? 'Reverdissement significatif' : 'Significant greening'} value={fmt(a.area_km2.greening, 1)} unit="km²" origin="derived" source="Mann–Kendall" />
              </Facts>
              {layer && <Block title={layer.title} note={layer.caveat || layer.description}
                tools={ls.length > 1 ? <Seg size="sm" label={fr ? 'Couche' : 'Layer'} value={layer.id} onChange={setLayerId} options={ls.map((l) => [l.id, short(l.title)] as const)} /> : undefined}
                foot={<><ProvenanceTag type="derived" source="Sentinel-2 L2A" /><Link to={`/map?layer=${encodeURIComponent(layer.id)}`}>{fr ? 'Ouvrir dans la carte des couches' : 'Open in the layer map'} →</Link></>} />}
            </Chapter>

            <Chapter id="years" n="03" title={fr ? 'Année par année' : 'Year by year'}
              lede={fr ? 'La courbe du sol nu sert de contrôle : si elle dérive, le capteur ou le traitement dérive aussi.' : 'The bare-soil curve is a control: if it drifts, the sensor or the processing drifts too.'}>
              <Block title={fr ? 'NDVI par année' : 'NDVI by year'} note={fr ? 'Composites médians de printemps' : 'Spring median composites'}>
                <LineChart x={years} height={220} formatY={(v) => v.toFixed(3)} series={[
                  { key: 'veg', label: fr ? 'moyenne, pixels végétalisés' : 'mean, vegetated pixels', color: 'var(--land)', values: years.map((y) => a.ndvi_mean_by_year_vegetated[y] ?? null) },
                  { key: 'bare', label: fr ? 'médiane, sol nu (contrôle)' : 'median, bare soil (drift check)', color: 'var(--series-5)', dashed: true, values: years.map((y) => a.bare_soil_median_ndvi_by_year?.[y] ?? null) },
                ]} />
              </Block>
              <Block title={fr ? 'Indice d’état de la végétation (VCI)' : 'Vegetation Condition Index'} note={fr ? '0 = pire année de l’historique, 100 = meilleure' : '0 = worst year in record, 100 = best'} foot={<ProvenanceTag type="derived" source="Sentinel-2 NDVI" />}>
                <Bars max={100} format={(v) => v.toFixed(0)} items={years.map((y) => ({ label: y, value: a.vci_mean_by_year_vegetated[y] ?? null, color: 'var(--land)' }))} />
              </Block>
            </Chapter>

            <Chapter id="method" n="04" title={fr ? 'Méthode et précautions' : 'Method and caveats'}>
              <div className="method"><p>{a.method}</p><ul>{a.interpretation_caveats.map((c) => <li key={c}>{c}</li>)}</ul></div>
              <Callout>{fr ? 'Irrigation, jachère, variabilité des pluies et urbanisation produisent la même signature qu’une dégradation : vérifier sur le terrain avant toute conclusion.' : 'Irrigation, fallowing, rainfall variability and urban growth produce the same signature as degradation: verify on the ground before drawing conclusions.'}</Callout>
            </Chapter>
          </>
        )
      }}</Async>
      {land.data?.length === 0 && <Callout>{fr ? 'Lancez l’ingestion de végétation puis l’analyse' : 'Run the vegetation ingestion job, then the land analysis'} (<span className="mono">python -m ai_engine.analyses land</span>).</Callout>}
    </Stage>
  )
}
