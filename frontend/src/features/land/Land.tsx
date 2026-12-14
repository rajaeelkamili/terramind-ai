import { useState } from 'react'
import { Bars, LineChart } from '../../charts/charts'
import { Async, Callout, EmptyState, OriginBadge, Panel, Stat, fmt, Mission } from '../../components/ui'
import { useLand, useLayers } from '../../hooks/useApi'
import { GeoMap, LegendScale } from '../../maps/GeoMap'
import { DomainBackdrop } from '../../components/DomainBackdrop'

export default function Land() {
  const land = useLand()
  const layers = useLayers()
  const [layerId, setLayerId] = useState<string | null>(null)
  return (
    <div className="page">
      <div className="hero">
        <DomainBackdrop domain="land" />
        <div>
          <div className="eyebrow">Land degradation · vegetation trend analysis</div>
          <h2>Long-term vegetation change from Sentinel-2</h2>
          <p>Annual peak-season NDVI composites, Theil–Sen slope and Mann–Kendall significance per pixel. A declining vegetation trend is <strong>a signal to investigate, not proof of desertification</strong>: irrigation changes, fallowing, rainfall variability and urban growth produce the same signature.</p>
        </div>
        <OriginBadge origin="derived" />
      </div>
      <Mission k="land" />
      <Async q={land} what="land-degradation analyses" h={300} empty={(d) => d.length === 0}>{(areas) => {
        const a = areas[0]
        const ls = (layers.data ?? []).filter((l) => l.id.startsWith(`land.${a.key}.`))
        const layer = ls.find((l) => l.id === layerId) ?? ls[0]
        const years = a.years.map(String)
        return (
          <>
            <div className="grid cols-12" style={{ marginBottom: 16 }}>
              <div className="span-3"><Stat label="Study area" value={a.area.name} meta={<span className="faint">{a.years[0]}–{a.years[a.years.length - 1]} · {a.years.length} annual composites</span>} /></div>
              <div className="span-3"><Stat label="Vegetated at least once" value={fmt(a.area_km2.analysed_vegetated, 1)} unit="km²" meta={<span className="faint">of {fmt(a.area_km2.study_area, 0)} km² study area</span>} /></div>
              <div className="span-3"><Stat label="Significant NDVI decline" value={fmt(a.area_km2.persistent_decline, 1)} unit="km²" meta={<span className="faint">screening signal, not a diagnosis</span>} /></div>
              <div className="span-3"><Stat label="Significant greening" value={fmt(a.area_km2.greening, 1)} unit="km²" meta={<span className="faint">Mann–Kendall p &lt; 0.05</span>} /></div>
            </div>
            <div className="grid cols-12">
              <Panel className="span-8" flush title={layer?.title ?? 'Layer'} subtitle={layer?.caveat || layer?.description}
                tools={<div className="seg">{ls.map((l) => <button key={l.id} aria-pressed={layer?.id === l.id} onClick={() => setLayerId(l.id)}>{l.title.replace(/^.*?—\s*/, '')}</button>)}</div>}>
                <div className="map-wrap" style={{ height: 480, border: 0, borderRadius: 0 }}>
                  {layer ? <GeoMap basemap="satellite" labels={false} bounds={[[a.bounds_wgs84[0], a.bounds_wgs84[1]], [a.bounds_wgs84[2], a.bounds_wgs84[3]]]} rasters={[{ id: layer.id, url: layer.image_url!, bounds: layer.bounds!, opacity: 0.85 }]} /> : <EmptyState title="No layers" />}
                  {layer && <div className="map-overlay" style={{ right: 50, bottom: 14, padding: 10, width: 230 }}><LegendScale palette={layer.legend.palette} vmin={layer.legend.vmin} vmax={layer.legend.vmax} units={layer.units} discrete={layer.legend.discrete} /></div>}
                </div>
              </Panel>
              <div className="span-4 stack" style={{ gap: 16 }}>
                <Panel title="NDVI by year" subtitle="Spring median composites: vegetated pixels vs bare-soil reference">
                  <LineChart x={years} height={190} formatY={(v) => v.toFixed(3)} series={[
                    { key: 'veg', label: 'mean, vegetated pixels', color: 'var(--series-1)', values: years.map((y) => a.ndvi_mean_by_year_vegetated[y] ?? null) },
                    { key: 'bare', label: 'median, bare soil (drift check)', color: 'var(--series-2)', values: years.map((y) => a.bare_soil_median_ndvi_by_year?.[y] ?? null) },
                  ]} />
                </Panel>
                <Panel title="Vegetation Condition Index" subtitle="Mean over vegetated pixels (0 = worst year in record, 100 = best)">
                  <Bars max={100} format={(v) => v.toFixed(0)} items={years.map((y) => ({ label: y, value: a.vci_mean_by_year_vegetated[y] ?? null, color: 'var(--dom-land)' }))} />
                </Panel>
              </div>
              <Panel className="span-12" title="Method & interpretation caveats">
                <p className="faint" style={{ marginTop: 0 }}>{a.method}</p>
                <ul style={{ paddingLeft: 18, color: 'var(--text-2)', fontSize: 12.5 }}>{a.interpretation_caveats.map((c) => <li key={c}>{c}</li>)}</ul>
              </Panel>
            </div>
          </>
        )
      }}</Async>
      {land.data?.length === 0 && <div style={{ marginTop: 16 }}><Callout>Run the vegetation ingestion job, then the land analysis (<span className="mono">python -m ai_engine.analyses land</span>).</Callout></div>}
    </div>
  )
}
