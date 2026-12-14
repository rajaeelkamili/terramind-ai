import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { LoadingBlock } from '../components/ui'
import { pageLoaders } from './routes'
import { Shell } from './Shell'

const Overview = lazy(pageLoaders[''])
const RiskMap = lazy(pageLoaders['map'])
const Flood = lazy(pageLoaders['flood'])
const Fire = lazy(pageLoaders['fire'])
const Drought = lazy(pageLoaders['drought'])
const Land = lazy(pageLoaders['land'])
const SatelliteExplorer = lazy(pageLoaders['satellite'])
const Temporal = lazy(pageLoaders['temporal'])
const Insights = lazy(pageLoaders['insights'])
const DataSources = lazy(pageLoaders['data'])
const ModelLab = lazy(pageLoaders['models'])
const Reports = lazy(pageLoaders['reports'])
const Monitoring = lazy(pageLoaders['monitoring'])
const SettingsPage = lazy(pageLoaders['settings'])
const Region = lazy(pageLoaders['region'])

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
            <Route path="region/:id" element={<Region />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
