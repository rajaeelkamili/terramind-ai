# Petit déploiement réel sur AWS

Une version réduite de TerraMind sur un compte AWS **Free plan** : un serveur EC2 avec Kubernetes (k3s), les images dans
ECR, les versions et les données dans S3. L'architecture complète (EKS, RDS, EFS) reste décrite dans
[`infrastructure/terraform/aws`](../../infrastructure/terraform/aws) ; les deux sont indépendantes.

**État : testé sans compte AWS** (voir « Ce qui a été testé »). Rien n'a encore été créé chez Amazon.

```
PC ou Jenkins ── images ──▶ ECR ──┐
      │                           ▼
      ├── manifestes, données ─▶ S3 ─▶ EC2 : k3s ─▶ site, API, worker, PostGIS, Redis
      └── commandes ─▶ Systems Manager ─▲      port 80, seulement pour votre adresse
Terraform crée : serveur, ECR, S3, droits IAM, pare-feu (15 ressources)
```

## Rester gratuit

- À la création du compte, choisir le plan **Free**. Ne jamais cliquer sur **Upgrade**.
- Ne pas activer **AWS Organizations** ni **Control Tower** : cela fait passer le compte en plan payant.
- Le serveur `m7i-flex.large` est marqué « Free tier eligible ». Il consomme 0,112 $ de crédits par heure à Paris
  (prix AWS du 17 décembre 2026), soit environ 0,90 $ pour 8 heures. Le disque, l'adresse publique et le stockage
  s'ajoutent.
- Il **s'arrête seul 8 heures après chaque démarrage**. Arrêté, il ne consomme plus que son disque et le stockage.
- Après la soutenance : `down` supprime tout.

## Étapes

Docker Desktop doit être ouvert. Les commandes se lancent dans Git Bash, depuis le dossier du projet.

**1. Préparer le compte (une fois, dans la console AWS)**
   1. Activer la double authentification (MFA) sur le compte principal.
   2. Dans IAM, créer un utilisateur avec la politique `AdministratorAccess`, puis une clé d'accès pour lui (usage « CLI »).
      Ne jamais créer de clé pour le compte principal, ne jamais mettre la clé dans Git, un message ou une capture.

**2. Se connecter.** Taper la clé, puis `eu-west-3` comme région. Elle reste dans un volume Docker du PC.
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

**5. Prendre les captures :** console EC2, ECR, S3, sortie de `status`, site ouvert à l'adresse AWS.

**6. Arrêter ou supprimer**
```bash
sh infrastructure/devops/aws-demo.sh stop      # « start » le relance, avec une nouvelle adresse
sh infrastructure/devops/aws-demo.sh down      # supprime tout, demande « yes »
```
Ne pas effacer `infrastructure/terraform/aws-demo/terraform.tfstate` avant `down` : sans ce fichier, Terraform ne sait plus
quoi supprimer. Après `down`, vérifier dans la console EC2 qu'il ne reste aucun serveur, puis supprimer la clé d'accès.

## Jenkins avec AWS

1. Dans IAM, créer une clé pour l'utilisateur `terramind-demo-jenkins`, déjà créé par Terraform. Il peut seulement publier
   une version : il ne peut ni créer ni supprimer de serveur.
2. Dans Jenkins, *Manage Jenkins > Credentials*, ajouter « Username with password », identifiant `aws-demo` : clé
   d'accès comme nom, clé secrète comme mot de passe.
3. Lancer `main` avec **DEPLOY_AWS_DEMO** coché, puis cliquer sur **Deploy** quand Jenkins le demande.

## Sécurité

- Pas de SSH : les commandes passent par Systems Manager. Seul le port 80 est ouvert, et seulement à votre adresse.
- Le site n'a **pas de HTTPS** : ne pas s'y connecter avec un compte. C'est une démonstration, pas une production.
- Si votre connexion change (université, partage du téléphone), relancer `up` pour autoriser la nouvelle adresse.
- Les mots de passe de l'application sont tirés au hasard sur le serveur et n'en sortent pas.
- Une version qui échoue est remplacée par la précédente, sauf la première, qui n'en a pas. Une migration de la base
  n'est pas annulée.

## Ce qui a été testé (17 décembre 2026)

| Test | Résultat |
|---|---|
| Création sur un AWS simulé (Moto) | 15 ressources sur 15 |
| Arrêt et redémarrage du serveur simulé | réussis |
| Suppression sur le simulateur | 14 sur 15 : Moto ne connaît pas une fonction nécessaire pour supprimer l'utilisateur Jenkins |
| Ouverture à tout Internet (`0.0.0.0/0`) | refusée, comme prévu |
| Script de déploiement, dans un espace isolé du cluster local | application déployée, données chargées |
| Version inexistante | retour à la version précédente, site resté disponible |
| k3s dans la version prévue | site servi sur le port 80 |

**Reste à vérifier sur un vrai compte :** le démarrage du serveur Amazon Linux, l'envoi des images vers ECR, les commandes
par Systems Manager, les droits IAM, l'étape Jenkins, et les services que le plan Free autorise vraiment.
