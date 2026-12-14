import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { LoadingBlock } from '../components/ui'
import { Shell } from './Shell'

const Overview = lazy(() => import('../features/overview/Overview'))
const RiskMap = lazy(() => import('../features/riskmap/RiskMap'))
const Flood = lazy(() => import('../features/flood/Flood'))
const Fire = lazy(() => import('../features/fire/Fire'))
const Drought = lazy(() => import('../features/drought/Drought'))
const Land = lazy(() => import('../features/land/Land'))
const SatelliteExplorer = lazy(() => import('../features/satellite/SatelliteExplorer'))
const Temporal = lazy(() => import('../features/temporal/Temporal'))
const Insights = lazy(() => import('../features/insights/Insights'))
const DataSources = lazy(() => import('../features/data/DataSources'))
const ModelLab = lazy(() => import('../features/models/ModelLab'))
const Reports = lazy(() => import('../features/reports/Reports'))
const Monitoring = lazy(() => import('../features/monitoring/Monitoring'))
const SettingsPage = lazy(() => import('../features/settings/Settings'))

function NotFound() {
  return (
    <div className="pad">
      <div className="page-head">
        <div className="ph-kicker">404</div>
        <h1 className="ph-title">This page is not on the map.</h1>
        <p className="ph-lede">The address does not match any TerraMind page. Open the index (top right) or go back to <Link to="/">Morocco today</Link>.</p>
      </div>
    </div>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="pad"><LoadingBlock h={400} /></div>}>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Overview />} />
            <Route path="map" element={<RiskMap />} />
            <Route path="flood" element={<Flood />} />
            <Route path="fire" element={<Fire />} />
            <Route path="drought" element={<Drought />} />
            <Route path="land" element={<Land />} />
            <Route path="satellite" element={<SatelliteExplorer />} />
            <Route path="temporal" element={<Temporal />} />
            <Route path="insights" element={<Insights />} />
            <Route path="data" element={<DataSources />} />
            <Route path="models" element={<ModelLab />} />
            <Route path="reports" element={<Reports />} />
            <Route path="monitoring" element={<Monitoring />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
