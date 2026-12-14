import '@fontsource-variable/bricolage-grotesque/standard'
import '@fontsource-variable/schibsted-grotesk/wght'
import '@fontsource-variable/spline-sans-mono/wght'
import '@fontsource-variable/reem-kufi/wght'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { I18nProvider } from './app/i18n'
import { queryClient as qc } from './services/queryClient'
import './styles/base.css'
import './styles/kit.css'
import './styles/pages.css'


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <App />
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
)
