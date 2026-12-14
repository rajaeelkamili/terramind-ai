// Page loaders, shared by the router (lazy pages) and by page transitions (which preload the target page so the
// animation lands on the real page rather than on the loading skeleton). A loader's import is cached by the bundler.
export const pageLoaders = {
  '': () => import('../features/overview/Overview'),
  map: () => import('../features/riskmap/RiskMap'),
  flood: () => import('../features/flood/Flood'),
  fire: () => import('../features/fire/Fire'),
  drought: () => import('../features/drought/Drought'),
  land: () => import('../features/land/Land'),
  satellite: () => import('../features/satellite/SatelliteExplorer'),
  temporal: () => import('../features/temporal/Temporal'),
  insights: () => import('../features/insights/Insights'),
  data: () => import('../features/data/DataSources'),
  models: () => import('../features/models/ModelLab'),
  reports: () => import('../features/reports/Reports'),
  monitoring: () => import('../features/monitoring/Monitoring'),
  settings: () => import('../features/settings/Settings'),
  region: () => import('../features/region/Region'),
} as const

/** Loads the page for a pathname ("/fire" → Fire); unknown paths resolve at once. */
export function preloadPage(pathname: string): Promise<unknown> {
  const key = pathname.replace(/^\//, '').split('/')[0] as keyof typeof pageLoaders
  return pageLoaders[key]?.() ?? Promise.resolve()
}
