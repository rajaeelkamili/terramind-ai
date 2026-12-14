// Language-ready architecture: all navigation and shell strings go through t(). Scientific content
// coming from the API stays in English until reviewed translations exist (never machine-invented).
import { createContext, useContext, useState, type ReactNode } from 'react'

type Lang = 'en' | 'fr'
const dict: Record<Lang, Record<string, string>> = {
  en: {
    overview: 'Morocco today', riskmap: 'Layer map', flood: 'Flood', fire: 'Wildfire', drought: 'Drought',
    land: 'Land Degradation', satellite: 'Satellite Explorer', temporal: 'Temporal Analysis', insights: 'Findings', data: 'Data Sources',
    models: 'Model lab', reports: 'Reports', monitoring: 'System health', settings: 'Settings',
    g_intel: 'Hazards', g_explore: 'Explore', g_science: 'Science & data', g_platform: 'Platform',
    search: 'Search regions, layers, datasets, pages…', brand_sub: 'Environmental risk · Morocco', foot_note: 'Every figure carries its source and date. This platform issues no alerts.', real: 'Real data', demo: 'Demo data (synthetic)', notfound: 'Page not found',
    n_overview: 'Morocco', n_flood: 'Flood', n_fire: 'Fire', n_drought: 'Drought', n_land: 'Land', index: 'Index', map: 'Map', g_hazards: 'Hazards', close: 'Close', menu: 'Open the index', searchBtn: 'Search', ss_hint: 'Regions, layers, datasets or pages — type at least 2 letters.', ss_none: 'No result for', skip: 'Skip to content', api_down: 'API offline', account: 'Account and settings', signin: 'Sign in',
  },
  fr: {
    overview: 'Le Maroc aujourd’hui', riskmap: 'Carte des couches', flood: 'Inondations', fire: 'Feux', drought: 'Sécheresse',
    land: 'Dégradation des terres', satellite: 'Explorateur satellite', temporal: 'Analyse temporelle', insights: 'Constats', data: 'Sources de données',
    models: 'Laboratoire de modèles', reports: 'Rapports', monitoring: 'Supervision système', settings: 'Paramètres',
    g_intel: 'Aléas', g_explore: 'Explorer', g_science: 'Science & données', g_platform: 'Plateforme',
    search: 'Rechercher régions, couches, jeux de données, pages…', brand_sub: 'Risques environnementaux · Maroc', foot_note: 'Chaque chiffre porte sa source et sa date. Cette plateforme n’émet aucune alerte.', real: 'Données réelles', demo: 'Données de démo (synthétiques)', notfound: 'Page introuvable',
    n_overview: 'Maroc', n_flood: 'Inondation', n_fire: 'Feux', n_drought: 'Sécheresse', n_land: 'Sols', index: 'Index', map: 'Carte', g_hazards: 'Aléas', close: 'Fermer', menu: 'Ouvrir l’index', searchBtn: 'Rechercher', ss_hint: 'Régions, couches, jeux de données ou pages — 2 lettres minimum.', ss_none: 'Aucun résultat pour', skip: 'Aller au contenu', api_down: 'API hors ligne', account: 'Compte et paramètres', signin: 'Se connecter',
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
