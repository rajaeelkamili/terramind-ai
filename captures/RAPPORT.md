# Captures — identité « PISÉ »

`avant/` : l'interface précédente. `apres/` : la refonte PISÉ, 14 pages à 1440, 1024 et 390 px
(nom `page-largeur-0.png`), capturées sur le serveur de dev Vite branché sur l'API réelle (`data_mode: real`).

## Ce qui a changé
- **Identité** : enduit de chaux #f2eee8, encre bitume, un pigment de terre par aléa (oued, argile cuite, ocre,
  olive d'argan), indigo réservé à l'IA. Polices Piazzolla / Schibsted Grotesk / Spline Sans Mono / Reem Kufi.
- **Mise en page** : plus de barre latérale ni de cartes KPI. Pages de risque en « scène » (carte collante + chapitres
  numérotés qui pilotent la carte), pages outils en « dossier » (sommaire collant + sections réglées).
- **Carte** : fond de levé clair (estompage Esri, pays voisins voilés, frontières à l'encre) ; palettes raster du
  backend alignées.
- **Navigation** : barre fine avec sélecteur d'aléa, recherche Ctrl K (pages, régions, couches, jeux de données),
  feuille « Index » listant chaque page avec sa question.

## Vérifications
- `tsc` sans erreur · `vitest` 14/14 · `npm run build` OK · lint : 8 avertissements (niveau de référence inchangé)
  · `pytest` backend 29/29.
- Aucune largeur de document > largeur de fenêtre aux trois tailles ; aucune erreur console applicative
  (seuls des avertissements WebGL du navigateur headless).
- Interactions testées dans le navigateur : recherche (« souss » → Souss-Massa), Index, Échap, suivi du chapitre
  actif au défilement, inspection d'un point sur la carte des couches (région renvoyée par l'API).
- Contraste : toutes les paires texte/fond ≥ 4,5:1 (voir `frontend/src/theme/CONTRAST.md`).

## Passe de finition (édition pop)
- Accueil « expédition » (survol satellite, phrase calculée depuis l'API, 4 portes illustrées), carte des couches en
  « poste de commandement » de nuit avec fil satellite FIRMS, palette pop pastel, titres Bricolage Grotesque.
- Barre : fil d'Ariane en pastille (tronqué si long), sous-titre de marque masqué sous 1560 px.
- Titres moins serrés ; noms de lieux longs une taille en dessous ; dates d'axe lisibles (« 2012 », « mai 2013 »).
- Constats : domaines traduits (« Sécheresse », « Sols ») au lieu des identifiants bruts.
- États partagés bilingues ; état d'erreur avec bouton « Réessayer » (testé : échec simulé puis rechargement).
- 42 captures refaites (14 pages × 1440 / 1024 / 390) : aucune largeur de document > fenêtre.
