import type { Basemap } from './GeoMap'

/** Human names for the basemaps, used by every selector. */
export const BASEMAP_LABEL: Record<Basemap, string> = { relief: 'Relief', satellite: 'Sentinel-2', night: 'Nuit', none: 'None' }
