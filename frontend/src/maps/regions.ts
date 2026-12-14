// Helpers to put per-region values onto the ADM1 GeoJSON and to frame a region on the map.
import type { LngLatBoundsLike } from 'maplibre-gl'
import { MOROCCO_BOUNDS } from './GeoMap'

type FC = GeoJSON.FeatureCollection

/** Copy of the region collection with `prop` set from `values` (null where the API has no value). */
export function withValues(geo: FC, prop: string, values: Record<string, number | null | undefined>): FC {
  return {
    ...geo,
    features: geo.features.map((f) => {
      const id = (f.properties as any)?.region_id
      const v = values[id]
      return { ...f, properties: { ...f.properties, [prop]: v === undefined || v === null || Number.isNaN(v) ? null : v } }
    }),
  }
}

/** Bounds of one region (from its `bbox` property), or the national frame. */
export function regionBounds(geo: FC | undefined, id: string | null | undefined): LngLatBoundsLike {
  if (!geo || !id) return MOROCCO_BOUNDS
  const f = geo.features.find((x) => (x.properties as any)?.region_id === id)
  const b = (f?.properties as any)?.bbox as number[] | undefined
  return b?.length === 4 ? [[b[0], b[1]], [b[2], b[3]]] : MOROCCO_BOUNDS
}
