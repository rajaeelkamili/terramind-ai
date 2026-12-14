// Language-ready architecture: all navigation and shell strings go through t(). Scientific content
// coming from the API stays in English until reviewed translations exist (never machine-invented).
import { createContext, useContext, useState, type ReactNode } from 'react'

type Lang = 'en' | 'fr'
const dict: Record<Lang, Record<string, string>> = {
  en: {
    overview: 'Overview', riskmap: 'Global Risk Map', flood: 'Flood Intelligence', fire: 'Fire Intelligence', drought: 'Drought Intelligence',
    land: 'Land Degradation', satellite: 'Satellite Explorer', temporal: 'Temporal Analysis', insights: 'AI Insights', data: 'Data Sources',
    models: 'Model Laboratory', reports: 'Reports', monitoring: 'System Monitoring', settings: 'Settings',
    g_intel: 'Intelligence', g_explore: 'Exploration', g_science: 'Science & Data', g_platform: 'Platform',
    search: 'Search regions, layers, datasets…', collapse: 'Collapse', real: 'Real-data mode', demo: 'Demo mode (synthetic)', notfound: 'Page not found',
  },
  fr: {
    overview: "Vue d'ensemble", riskmap: 'Carte globale des risques', flood: 'Inondations', fire: 'Feux', drought: 'Sécheresse',
    land: 'Dégradation des terres', satellite: 'Explorateur satellite', temporal: 'Analyse temporelle', insights: 'Analyses IA', data: 'Sources de données',
    models: 'Laboratoire de modèles', reports: 'Rapports', monitoring: 'Supervision système', settings: 'Paramètres',
    g_intel: 'Renseignement', g_explore: 'Exploration', g_science: 'Science & données', g_platform: 'Plateforme',
    search: 'Rechercher régions, couches, jeux de données…', collapse: 'Réduire', real: 'Mode données réelles', demo: 'Mode démo (synthétique)', notfound: 'Page introuvable',
  },
}

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: string) => string }>({ lang: 'en', setLang: () => {}, t: (k) => k })

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>((localStorage.getItem('tm.lang') as Lang) || 'en')
  const setLang = (l: Lang) => {
    localStorage.setItem('tm.lang', l)
    document.documentElement.lang = l
    setLangState(l)
  }
  return <Ctx.Provider value={{ lang, setLang, t: (k) => dict[lang][k] ?? dict.en[k] ?? k }}>{children}</Ctx.Provider>
}
export const useI18n = () => useContext(Ctx)
