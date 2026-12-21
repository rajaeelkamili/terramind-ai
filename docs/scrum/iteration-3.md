# Itération DevOps 3 : revue et rétrospective

**Dates :** 21 au 24 décembre 2026. **État au 21 décembre, après le lab AWS du soir.**
**Objectif :** sécurité, alertes, qualité des images et pipeline complet vers AWS.
**Rédigé par** Rajae ELKAMILI (Product Owner), en l’absence de Chaimae BAHLAOUANE, qui le relira à son retour.

Tableau : *TerraMind AI - Scrum* (GitHub Projects). Les itérations 1 et 2 y ont été reconstituées à partir des pull requests datées ; l'itération 3 y est suivie directement.

## Revue de l'itération

| Tâche | Responsable | Points | État |
|---|---|---|---|
| nº 21 Faire tourner le site et la base sans droits administrateur | Houda | 3 | Terminé |
| nº 23 Envoyer les alertes Prometheus par e-mail (Alertmanager) | Houda | 3 | Terminé |
| nº 25 Bloquer le code mal formaté, alléger l'image de l'API, analyser les images | Chaimae | 5 | Terminé |
| nº 28 Mettre à jour le cluster du PC et vérifier les redémarrages de l'API | Rajae | 2 | Terminé |
| nº 29 Tableau Scrum et revue d'itération | Chaimae | 2 | Terminé avec ce document |
| nº 27 Pipeline complet jusqu'à AWS, avec Jenkins sur un serveur AWS | Rajae | 8 | Terminé (lab du 21 décembre) |

**Points terminés : 23 sur 23.** Les pull requests 30, 31, 32 et 34 font partie de la tâche nº 27 et n'ont pas de points à elles.

**Ce qui est mesuré à la fin de la journée**
- Pipeline Jenkins du PC : exécutions 13, 14 et 15 réussies, de 11 à 13 minutes du commit au site déployé.
- SonarQube : 85 % du code nouveau testé (80 % exigés) ; 59 % pour tout le code (55 % avant l'itération).
- Trivy : 0 faille critique ou élevée dans les deux images (11 failles élevées dans l'image de l'API avant la nº 31).
- Image de l'API : 1,11 Go (1,75 Go avant la nº 25).
- Alertes : un e-mail d'essai envoyé par Alertmanager est bien arrivé le 21 décembre.
- Conteneurs : plus aucun ne tourne en administrateur dans le cluster.

**Le lab AWS Academy du 21 décembre**
- Jenkins installé sur son propre serveur EC2, avec le rôle du lab et aucune clé copiée : publication sur le serveur AWS réussie, après l'accord d'une personne.
- Pipeline complet depuis le PC avec `DEPLOY_AWS_DEMO` : l'exécution 17 a échoué à la dernière étape (elle cherchait le serveur dans la région eu-west-3 au lieu de us-east-1). Corrigé dans la nº 34 ; l'exécution 18 a réussi des tests jusqu'au serveur AWS, en 12 minutes.
- Sur AWS : le site et Grafana répondent, et une alerte d'essai envoyée par Alertmanager est arrivée par e-mail.

## Rétrospective

**Ce qui a bien marché**
- Les contrôles du pipeline ont arrêté de vrais problèmes : SonarQube a refusé l'exécution 12 (64 % de code nouveau testé), Trivy a trouvé une faille critique dans l'image du site puis 11 failles élevées dans celle de l'API. Rien de tout cela n'a été déployé.
- Chacune a travaillé dans sa propre pull request, depuis son propre compte, avec une relecture avant la fusion.
- Les alertes arrivent maintenant par e-mail à l'équipe.

**Ce qui a moins bien marché**
- Remettre en forme 54 fichiers d'un coup a rendu « nouvelles » des lignes anciennes et non testées : SonarQube a bloqué la version suivante jusqu'à l'ajout de 14 tests.
- Le disque du PC qui fait tourner la chaîne s'est rempli plusieurs fois ; il a fallu compacter le disque de Docker et redémarrer le PC.
- Les tâches AWS ne peuvent avancer que pendant un lab, et le lab efface tout à la fin. Le lab a d'ailleurs révélé un défaut de région que les essais hors lab ne pouvaient pas voir.
- Le tableau Scrum n'a été mis en place qu'à l'itération 3.

**Ce qu'on change**
- Séparer une grosse remise en forme du reste du travail, et la faire suivre tout de suite de ses tests.
- Garder au moins 10 Go libres sur le PC et ne conserver que deux versions des images (celle qui tourne et celle du retour en arrière).
- Prévoir le lab AWS en début d'itération, avec la liste des essais à faire.
- Ouvrir le tableau dès le premier jour de la prochaine itération.
