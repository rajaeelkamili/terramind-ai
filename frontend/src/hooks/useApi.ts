import { useQuery, type UseQueryOptions } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api, auth } from '../services/api'
import type * as T from '../types/api'

function useQ<R>(key: unknown[], path: string | null, opts: Partial<UseQueryOptions<R>> = {}) {
  return useQuery<R>({ queryKey: key, queryFn: () => api<R>(path!), enabled: path !== null, ...opts })
}

export const useHealth = () => useQ<T.Health>(['health'], '/health', { refetchInterval: 30_000 })
export const useDatasets = () => useQ<T.Dataset[]>(['datasets'], '/datasets')
export const useSources = () => useQ<T.DataSource[]>(['sources'], '/datasets/sources')
export const useProvenance = (id: string | null) => useQ<T.ProvenanceGraph>(['prov', id], id ? `/datasets/${encodeURIComponent(id)}/provenance` : null)
export const useRegions = () => useQ<T.Region[]>(['regions'], '/regions')
export const useRegionsGeo = () => useQ<GeoJSON.FeatureCollection>(['regions-geo'], '/regions/geojson')
export const useLayers = () => useQ<T.MapLayer[]>(['layers'], '/maps/layers')
export const useFloodAreas = () => useQ<T.FloodArea[]>(['flood-areas'], '/flood/areas')
export const useFloodReport = (area: string | null) => useQ<T.FloodReport>(['flood-report', area], area ? `/flood/${area}/report` : null, { retry: false })
export const useFloodManifest = (area: string | null) => useQ<any>(['flood-manifest', area], area ? `/flood/${area}/manifest` : null, { retry: false })
export const useDrought = () => useQ<T.DroughtSummary>(['drought'], '/drought/summary', { retry: false })
export const useDroughtRegion = (id: string | null) => useQ<T.DroughtRegion>(['drought', id], id ? `/drought/regions/${id}` : null, { retry: false })
export const useForecast = () => useQ<T.ForecastBenchmark>(['forecast'], '/drought/forecast-benchmark', { retry: false })
export const useFire = () => useQ<T.FireSummary>(['fire'], '/fire/summary', { retry: false })
export const useFireRegion = (id: string | null) => useQ<T.FireRegion>(['fire', id], id ? `/fire/regions/${id}/weather` : null, { retry: false })
export const useFirms = () => useQ<GeoJSON.FeatureCollection>(['firms'], '/fire/detections', { retry: false })
export const useLand = () => useQ<T.LandSummary[]>(['land'], '/land-degradation/areas')
export const useModels = () => useQ<T.ModelVersion[]>(['models'], '/models')
export const useExperiments = () => useQ<T.Experiment[]>(['experiments'], '/experiments')
export const useInsights = () => useQ<T.Insights>(['insights'], '/insights')
export const useReports = () => useQ<T.Report[]>(['reports'], '/reports')
export const useJobs = (poll = false) => useQ<T.Job[]>(['jobs'], '/jobs', { refetchInterval: poll ? 3000 : false })
export const useJobKinds = () => useQ<{ kind: string; description: string }[]>(['job-kinds'], '/jobs/kinds')
export const useSystem = () => useQ<T.SystemStatus>(['system'], '/monitoring/system', { refetchInterval: 10_000 })

export function useAuth() {
  const [token, setToken] = useState(auth.token)
  useEffect(() => {
    const on = () => setToken(auth.token)
    window.addEventListener('tm-auth', on)
    return () => window.removeEventListener('tm-auth', on)
  }, [])
  const me = useQuery<T.User>({ queryKey: ['me', token], queryFn: () => api<T.User>('/auth/me'), enabled: !!token, retry: false })
  return { token, user: me.data ?? null, loading: me.isLoading }
}
