// The business function of every page: the operational question it answers, the decision it supports,
// and the scope of the evidence behind it. Read by useMission(k) and shown as the "?" line of each page head.
export type MissionKey =
  | 'overview' | 'riskmap' | 'flood' | 'fire' | 'drought' | 'land' | 'satellite' | 'temporal'
  | 'insights' | 'data' | 'models' | 'reports' | 'monitoring' | 'settings'

export type Domain = 'flood' | 'fire' | 'drought' | 'land' | 'science' | 'platform' | 'explore'

interface MissionText { question: string; decision: string; scope: string }

export const MISSIONS: Record<MissionKey, { domain: Domain; en: MissionText; fr: MissionText }> = {
  overview: {
    domain: 'explore',
    en: { question: 'Where in Morocco do current indicators deviate most from normal, in which domain?', decision: 'Triage — which region and which hazard to examine first.', scope: '12 ADM1 regions · SPI, fire weather, FIRMS 7 d · 2 case studies' },
    fr: { question: 'Où, au Maroc, les indicateurs actuels s’écartent-ils le plus de la normale, et pour quel aléa ?', decision: 'Priorisation — quelle région et quel aléa examiner en premier.', scope: '12 régions ADM1 · SPI, météo du feu, FIRMS 7 j · 2 études de cas' },
  },
  riskmap: {
    domain: 'explore',
    en: { question: 'What does each ingested layer show at a given place, and how do two layers compare?', decision: 'Locate, inspect and compare evidence before an analysis or a field visit.', scope: 'Every layer backed by ingested data — nothing else is listed' },
    fr: { question: 'Que montre chaque couche ingérée en un lieu donné, et comment deux couches se comparent-elles ?', decision: 'Localiser, inspecter et comparer les preuves avant une analyse ou une mission terrain.', scope: 'Toutes les couches adossées à des données ingérées — aucune autre' },
  },
  flood: {
    domain: 'flood',
    en: { question: 'Which pixels flooded during the event, and which input modalities explain flood susceptibility?', decision: 'Choose the input data worth acquiring and the fusion strategy for a flood model.', scope: 'Lake Iriqui, Sept 2024 · 100 m grid · spatial block cross-validation' },
    fr: { question: 'Quels pixels ont été inondés pendant l’événement, et quelles modalités expliquent la susceptibilité ?', decision: 'Choisir les données à acquérir et la stratégie de fusion d’un modèle inondation.', scope: 'Lac Iriqui, sept. 2024 · grille 100 m · validation croisée par blocs spatiaux' },
  },
  fire: {
    domain: 'fire',
    en: { question: 'Where is the atmosphere currently favourable to fire spread, and where are active fires detected?', decision: 'Position surveillance and prevention where fire weather is unusual for the season.', scope: 'Hot-Dry-Windy index per region · NASA FIRMS 7-day detections' },
    fr: { question: 'Où l’atmosphère favorise-t-elle actuellement la propagation du feu, et où des feux actifs sont-ils détectés ?', decision: 'Orienter surveillance et prévention là où la météo du feu est inhabituelle.', scope: 'Indice Hot-Dry-Windy par région · détections NASA FIRMS 7 jours' },
  },
  drought: {
    domain: 'drought',
    en: { question: 'How dry is each region relative to its own climate, over 3 and 12 months?', decision: 'Flag regions entering or leaving meteorological drought for water-resource planning.', scope: 'SPI-3 / SPI-12 from NASA POWER monthly precipitation, 1991–2020 reference' },
    fr: { question: 'Quel est le déficit de chaque région par rapport à son propre climat, sur 3 et 12 mois ?', decision: 'Signaler les régions qui entrent en sécheresse météorologique ou en sortent, pour la gestion de l’eau.', scope: 'SPI-3 / SPI-12 issus des précipitations mensuelles NASA POWER, référence 1991–2020' },
  },
  land: {
    domain: 'land',
    en: { question: 'Where has vegetation cover declined or recovered persistently since 2017?', decision: 'Target field verification and restoration effort in the oasis belt.', scope: 'Middle Drâa oases · Sentinel-2 NDVI 2017–2025 · Mann-Kendall + Sen slope' },
    fr: { question: 'Où le couvert végétal a-t-il décliné ou progressé durablement depuis 2017 ?', decision: 'Cibler la vérification terrain et l’effort de restauration dans les palmeraies.', scope: 'Oasis du Moyen Drâa · NDVI Sentinel-2 2017–2025 · Mann-Kendall + pente de Sen' },
  },
  satellite: {
    domain: 'explore',
    en: { question: 'What changed on the ground between two acquisitions, or between two sensors?', decision: 'Confirm visually what an index or a model reports before relying on it.', scope: 'Processed Sentinel-1 / Sentinel-2 products on a common grid · side-by-side or cross-fade' },
    fr: { question: 'Qu’est-ce qui a changé au sol entre deux acquisitions, ou entre deux capteurs ?', decision: 'Confirmer visuellement ce qu’un indice ou un modèle annonce avant de s’y fier.', scope: 'Produits Sentinel-1 / Sentinel-2 traités sur une grille commune · côte à côte ou fondu' },
  },
  temporal: {
    domain: 'explore',
    en: { question: 'How have precipitation, SPI and temperature evolved in a region since 2000?', decision: 'Place the current situation in its multi-year context before concluding.', scope: 'Monthly regional series, 2000–present · NASA POWER' },
    fr: { question: 'Comment précipitations, SPI et température ont-ils évolué dans une région depuis 2000 ?', decision: 'Replacer la situation actuelle dans son contexte pluriannuel avant de conclure.', scope: 'Séries régionales mensuelles, 2000 à aujourd’hui · NASA POWER' },
  },
  insights: {
    domain: 'science',
    en: { question: 'What do the stored results say, in plain language, with their evidence?', decision: 'Brief decision-makers without over-stating what the data supports.', scope: 'Generated only from computed results — every statement cites its evidence' },
    fr: { question: 'Que disent les résultats enregistrés, en langage clair, avec leurs preuves ?', decision: 'Informer les décideurs sans exagérer ce que les données soutiennent.', scope: 'Produit uniquement à partir des résultats calculés — chaque énoncé cite sa preuve' },
  },
  data: {
    domain: 'science',
    en: { question: 'Where does each dataset come from, how was it processed, and is it current?', decision: 'Judge whether a result can be trusted and re-used.', scope: 'Full catalogue · licences · processing lineage · freshness' },
    fr: { question: 'D’où vient chaque jeu de données, comment a-t-il été traité, est-il à jour ?', decision: 'Juger si un résultat est fiable et réutilisable.', scope: 'Catalogue complet · licences · traçabilité des traitements · fraîcheur' },
  },
  models: {
    domain: 'science',
    en: { question: 'How well does each model perform under spatial validation, compared with simple baselines?', decision: 'Promote, keep experimental or retire a model version.', scope: 'Model registry · recorded experiments · out-of-fold metrics' },
    fr: { question: 'Quelle est la performance de chaque modèle en validation spatiale, face à des références simples ?', decision: 'Promouvoir, garder en expérimentation ou retirer une version de modèle.', scope: 'Registre de modèles · expériences enregistrées · métriques hors-pli' },
  },
  reports: {
    domain: 'science',
    en: { question: 'What should be handed over, for which region or event, with which caveats?', decision: 'Produce a citable, reproducible summary and trigger new processing jobs.', scope: 'Structured reports built from stored results · background jobs' },
    fr: { question: 'Que faut-il transmettre, pour quelle région ou quel événement, avec quelles réserves ?', decision: 'Produire une synthèse citable et reproductible, et lancer de nouveaux traitements.', scope: 'Rapports structurés issus des résultats enregistrés · tâches de fond' },
  },
  monitoring: {
    domain: 'platform',
    en: { question: 'Is the platform healthy, and are its data and jobs up to date?', decision: 'Detect stale data or failing jobs before they reach an analysis.', scope: 'API, database, job queue and dataset freshness' },
    fr: { question: 'La plateforme est-elle en bonne santé, ses données et ses tâches sont-elles à jour ?', decision: 'Détecter données périmées ou tâches en échec avant qu’elles n’atteignent une analyse.', scope: 'API, base de données, file de tâches et fraîcheur des données' },
  },
  settings: {
    domain: 'platform',
    en: { question: 'Who is signed in, in which language, and in which data mode?', decision: 'Configure access and presentation for your session.', scope: 'Account · language · data mode' },
    fr: { question: 'Qui est connecté, dans quelle langue et dans quel mode de données ?', decision: 'Configurer l’accès et la présentation de votre session.', scope: 'Compte · langue · mode de données' },
  },
}
