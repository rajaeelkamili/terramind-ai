# Petit déploiement réel sur AWS

Une version réduite de TerraMind sur un compte AWS **Free plan** : un serveur EC2 avec Kubernetes (k3s), les images dans
ECR, les versions et les données dans S3. L'architecture complète (EKS, RDS, EFS) reste décrite dans
[`infrastructure/terraform/aws`](../../infrastructure/terraform/aws) ; les deux sont indépendantes.

**État : déployé pour de vrai le 17 décembre 2026** dans un lab AWS Academy, avec les données (voir « Ce qui a été testé »).
Un lab est temporaire : il faut refaire le déploiement à chaque session. Le mode compte personnel n'a été testé que sur
un simulateur.

```
PC ou Jenkins ── images ──▶ ECR ──┐
      │                           ▼
      ├── manifestes, données ─▶ S3 ─▶ EC2 : k3s ─▶ site, API, worker, PostGIS, Redis
      └── commandes ─▶ Systems Manager ─▲      port 80, seulement pour votre adresse
Terraform crée : serveur, ECR, S3, droits IAM, pare-feu (15 ressources)
```

## Rester gratuit

- S'inscrire avec **Sign up for AWS (new)**, par exemple avec Google. La version « advanced » exige une carte bancaire ;
  la nouvelle n'en demande normalement pas. Si une carte est exigée, s'arrêter. Ne jamais cliquer sur **Upgrade**.
- Ne pas activer **AWS Organizations** ni **Control Tower** : cela fait passer le compte en plan payant.
- Le serveur `m7i-flex.large` est marqué « Free tier eligible ». Il consomme 0,102 $ de crédits par heure à Stockholm
  (prix AWS du 17 décembre 2026), soit environ 0,81 $ pour 8 heures. Le disque, l'adresse publique et le stockage
  s'ajoutent.
- Il **s'arrête seul 8 heures après chaque démarrage**. Arrêté, il ne consomme plus que son disque et le stockage.
- Après la soutenance : `down` supprime tout.

## Avec AWS Academy (sans carte bancaire)

Solution choisie par l'équipe, si l'établissement est membre. L'enseignant crée un cours « Learner Lab » et invite les
étudiants. Pas de compte AWS à créer, donc l'étape 1 ci-dessous ne s'applique pas.

1. Dans le lab : **Start Lab**, puis **AWS Details > AWS CLI > Show**, et copier le bloc.
2. Coller le bloc dans le terminal (rien ne s'affiche), à refaire à chaque session, car la clé expire après quelques heures :
```bash
sh infrastructure/devops/aws-demo.sh login-lab
```
   Si le collage échoue, copier le bloc puis lancer, dans PowerShell :
```powershell
Get-Clipboard | & "C:\Program Files\Git\bin\bash.exe" infrastructure/devops/aws-demo.sh login-lab
```
3. Continuer à partir de `check`, puis `plan`, `up`, `deploy`, `data`. `check` dit aussi, en 10 secondes, si le lab
   permet Amazon EKS (nécessaire à l'architecture complète de `infrastructure/terraform/aws`).

Le script reconnaît le lab : région `us-east-1`, serveur `t3.small` (2 Go, la plus grande taille permise), et
le rôle `LabInstanceProfile` fourni par AWS, car un lab interdit de créer des rôles et des utilisateurs. Terraform gère alors
6 ressources au lieu de 15 ; le script crée lui-même l'espace S3, dont le lab interdit de lire certains réglages. Jenkins peut publier
les versions avec la clé du lab (voir « Jenkins avec AWS »).

Le module **Sandbox** du cours « AWS Academy Cloud Developing » convient aussi : EC2, ECR, S3 et Systems Manager y sont
autorisés. **Tout y est effacé quand le minuteur arrive à zéro**, et dépasser le budget du lab le désactive.

## Étapes

Docker Desktop doit être ouvert. Les commandes se lancent dans Git Bash, depuis le dossier du projet.

**1. Préparer le compte (une fois, dans la console AWS)**
   1. Activer la double authentification (MFA) sur le compte principal.
   2. Dans IAM, créer un utilisateur avec la politique `AdministratorAccess`, puis une clé d'accès pour lui (usage « CLI »).
      Ne jamais créer de clé pour le compte principal, ne jamais mettre la clé dans Git, un message ou une capture.

**2. Se connecter.** Taper la clé, puis `eu-north-1` (Stockholm) comme région : c'est celle que la nouvelle inscription donne
pour le Maroc. Elle reste dans un volume Docker du PC.
```bash
sh infrastructure/devops/aws-demo.sh login
sh infrastructure/devops/aws-demo.sh check     # compte, réseau par défaut, serveurs gratuits autorisés
```
Si `m7i-flex.large` n'est pas dans la liste de `check`, s'arrêter là.

**3. Voir, puis créer**
```bash
sh infrastructure/devops/aws-demo.sh plan      # ne crée rien
sh infrastructure/devops/aws-demo.sh up        # demande d'écrire « yes »
```
Pour recevoir une alerte de dépense, copier d'abord `infrastructure/terraform/aws-demo/terraform.tfvars.example` en
`terraform.tfvars` et y mettre `alert_email`.

**4. Déployer, puis envoyer les données**
```bash
sh infrastructure/devops/aws-demo.sh deploy    # dernière image construite par Jenkins
sh infrastructure/devops/aws-demo.sh data
sh infrastructure/devops/aws-demo.sh status    # adresse du site, état du cluster
```
Le premier envoi d'images est long : environ 530 Mo.

**Surveillance sur AWS.** `deploy` installe aussi Prometheus, Alertmanager et Grafana, comme sur le PC. Grafana s'ouvre en
lecture seule, sans mot de passe, sur `http://<adresse>:3000`, et seulement depuis votre connexion. Si `.env` contient les
réglages d'alerte par e-mail, `deploy` les envoie dans l'espace S3 privé. Le serveur les lit puis les efface : les alertes
partent alors du serveur AWS vers l'équipe. Testé dans un k3s local, pas encore dans un vrai lab.

**5. Prendre les captures :** console EC2, ECR, S3, sortie de `status`, site ouvert à l'adresse AWS.

**6. Arrêter ou supprimer**
```bash
sh infrastructure/devops/aws-demo.sh stop      # « start » le relance, avec une nouvelle adresse
sh infrastructure/devops/aws-demo.sh down      # supprime tout, demande « yes »
```
L'état Terraform (la liste de ce qui a été créé) est rangé dans un bucket S3 privé et versionné du compte,
`terramind-tfstate-<compte>-<région>`, que le script crée au premier usage. Un fichier verrou posé à côté
(`use_lockfile`) empêche le PC et Jenkins de modifier l'infrastructure en même temps. Un ancien
`terraform.tfstate` resté sur le PC est copié une fois dans le bucket, puis renommé en `terraform.tfstate.copied-to-s3`.
`down` supprime d'abord les ressources, puis ce bucket une fois l'état vide. Après `down`, vérifier dans la console EC2
qu'il ne reste aucun serveur, puis supprimer la clé d'accès.

Test sans compte AWS, contre un AWS simulé (Moto) : `sh infrastructure/devops/test-aws-state.sh`. Le même test tourne
dans la CI GitHub. Il vérifie la création du bucket, l'écriture de l'état, le refus d'une deuxième modification
pendant le verrou, la copie d'un ancien état local et la suppression par `down`.

## Jenkins avec AWS

Le serveur se crée à la main (`up`). Jenkins publie ensuite chaque version de `main` dessus : images vers ECR, puis
déploiement sur le serveur.

**Avec AWS Academy.** Jenkins utilise la clé enregistrée sur le PC par `login-lab`, la même que le script : rien n'est
stocké dans Jenkins. Elle expire après quelques heures : refaire `login-lab` avant chaque lancement.

1. `login-lab`, `up`, puis `data` une fois (voir plus haut).
2. Dans Jenkins, branche `main`, **Build with Parameters** : cocher **DEPLOY_AWS_DEMO**, laisser **AWS_DEMO_KEY** sur
   `saved-on-this-pc`, lancer, puis cliquer sur **Deploy** quand Jenkins le demande.

Le job court ci-dessous a publié sur un vrai lab le 20 décembre 2026. L'étape du pipeline complet utilise la même clé
et la même commande, mais elle n'a pas encore tourné sur un lab : il lui faut environ 10 Go libres sur le disque.

**Plus court**, pour une version de `main` qui a déjà passé le pipeline complet : le job **TerraMind AI - publish on
AWS** reconstruit seulement les images (depuis le cache de Docker), demande l'accord, puis publie sur le serveur. Il ne
relance ni les tests, ni SonarQube, ni les analyses de sécurité.

**Jenkins installé sur AWS (lab AWS Academy).** Un second serveur `t3.small` peut publier à la place du PC. Il utilise le
rôle du serveur (`LabInstanceProfile`), donc **aucune clé AWS n'est copiée**.
```bash
sh infrastructure/devops/aws-demo.sh jenkins            # après « up » ; demande d'écrire « yes »
sh infrastructure/devops/aws-demo.sh jenkins-password   # utilisateur : admin
```
1. Ouvrir l'adresse affichée, `https://<adresse>:8443`. Le navigateur signale le certificat, car le serveur l'a fabriqué
   lui-même. La page ne s'ouvre que depuis votre connexion.
2. Lancer **TerraMind AI - publish on AWS**, puis cliquer sur **Deploy** quand Jenkins le demande.
3. Après de nouveaux commits sur `main`, relancer `jenkins` : le code est envoyé par S3, sans jeton GitHub.

Ce serveur n'a que 2 Go de mémoire : il construit et publie, mais les tests, SonarQube et les analyses de sécurité restent
dans le Jenkins du PC. `down` le supprime avec le reste.
**État : testé sur un AWS simulé, pas encore dans un vrai lab.**

**Avec un compte personnel**, une clé limitée vaut mieux que la vôtre :

1. Dans IAM, créer une clé pour l'utilisateur `terramind-demo-jenkins`, déjà créé par Terraform. Il peut seulement publier
   une version : il ne peut ni créer ni supprimer de serveur.
2. Dans Jenkins, *Manage Jenkins > Credentials*, ajouter « Username with password », identifiant `aws-demo` : clé
   d'accès comme nom, clé secrète comme mot de passe.
3. Lancer `main` avec **DEPLOY_AWS_DEMO** coché et **AWS_DEMO_KEY** sur `jenkins-credential`, puis cliquer sur **Deploy**
   quand Jenkins le demande.

## Sécurité

- Pas de SSH : les commandes passent par Systems Manager. Seuls les ports 80 (site) et 3000 (Grafana, lecture
  seule) sont ouverts, plus le port 8443 du serveur Jenkins s'il existe, et seulement à votre adresse.
- Chrome et Edge peuvent afficher une alerte avant d'ouvrir le site, car il n'a **pas de HTTPS** : ne pas s'y connecter avec un compte. C'est une démonstration, pas une production.
- Si votre connexion change (université, partage du téléphone), relancer `up` pour autoriser la nouvelle adresse.
- Les mots de passe de l'application sont tirés au hasard sur le serveur et n'en sortent pas.
- Une version qui échoue est remplacée par la précédente, sauf la première, qui n'en a pas. Une migration de la base
  n'est pas annulée.

## Ce qui a été testé (17 décembre 2026)

| Test | Résultat |
|---|---|
| Création sur un AWS simulé (Moto) | 15 ressources sur 15 |
| **Vrai AWS**, lab AWS Academy, `us-east-1` | serveur, ECR et S3 créés ; images envoyées ; site, API, worker, PostGIS et Redis démarrés ; données chargées ; site ouvert dans un navigateur |
| Même chose sur un serveur neuf, sans intervention | 8 minutes pour `up`, `deploy` et `data`, images déjà dans ECR |
| **Jenkins vers AWS**, job court, lab AWS Academy, 20 décembre | réussi en 10 minutes : images reconstruites, accord donné, images envoyées dans ECR, application démarrée ; puis `data` ; site, API et contrôle `/health/live` à 200 |
| Mémoire utilisée sur ce serveur de 2 Go | environ 0,9 Go au repos |
| Arrêt et redémarrage du serveur simulé | réussis |
| Suppression sur le simulateur | 14 sur 15 : Moto ne connaît pas une fonction nécessaire pour supprimer l'utilisateur Jenkins |
| Ouverture à tout Internet (`0.0.0.0/0`) | refusée, comme prévu |
| Script de déploiement, dans un espace isolé du cluster local | application déployée, données chargées |
| Version inexistante | retour à la version précédente, site resté disponible |
| k3s dans la version prévue | site servi sur le port 80 |

Au premier démarrage réel, le téléchargement de k3s a échoué et l'installation a été terminée à la main. Le script réessaie
maintenant jusqu'à 5 fois.

**Reste à vérifier sur un compte personnel :** les droits IAM, l'étape Jenkins, et les services que le plan Free autorise.
