# Running, testing and operating TerraMind AI

## 1. Docker (full stack)

```bash
cp .env.example .env        # then set TM_SECRET_KEY, TM_ADMIN_PASSWORD, POSTGRES_PASSWORD, GRAFANA_ADMIN_PASSWORD
docker compose up -d --build
docker compose ps           # all services should become "healthy"
```

| Service | URL (bound to 127.0.0.1) | Notes |
|---|---|---|
| frontend (nginx) | http://localhost:8080 | proxies `/api` to the backend |
| backend (FastAPI) | http://localhost:8000/api/docs | runs `alembic upgrade head` on start |
| worker | — (metrics on :9101 inside the network) | consumes the job queue |
| postgres (PostGIS 16-3.4) | internal | volume `pgdata` |
| redis | internal | shared rate-limit store |
| mlflow | http://localhost:5000 | experiment runs are mirrored here (back-fill: `docker compose exec worker python -m ai_engine.common.tracking sync-mlflow`) |
| prometheus | http://localhost:9090 | scrapes API + worker; platform alerts in `alerts.yml` |
| grafana | http://localhost:3000 | dashboard "TerraMind AI — Platform health" is provisioned |

`./data` and `./artifacts` are bind-mounted, so data downloaded outside Docker is reused.
Populate data from inside the stack with `docker compose exec backend python scripts/bootstrap.py --mode real`
or submit ingestion jobs from the *Model Laboratory* page (analyst role).

Images: `infrastructure/docker/backend.Dockerfile` (Python 3.12-slim; rasterio/shapely/pyproj wheels bundle
GDAL/GEOS/PROJ; set `WITH_TORCH=true` to include PyTorch for the neural fusion models) and
`frontend.Dockerfile` (Node 24 build → nginx). Containers run as a non-root user.

## 2. Local development (no Docker)

Requires Python 3.12 and Node 24.

```bash
python -m venv .venv && . .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt
pip install -r backend/requirements-ml.txt --index-url https://download.pytorch.org/whl/cpu   # optional
cd frontend && npm ci && cd ..
python scripts/bootstrap.py --mode real               # or --mode demo (offline, synthetic)
cd backend && python -m uvicorn app.main:create_app --factory --port 8000 --reload
cd frontend && npm run dev                            # http://localhost:5173
```

Without `TM_DATABASE_URL` the API uses SQLite (`data/terramind.db`) and runs jobs in-process
(`TM_RUN_JOBS_INLINE=true`). On Windows, keep the virtualenv on a short path: GDAL DLLs inside very long
paths fail to load.

### Pipeline commands

```bash
python -m data_engineering.pipelines.regional            # boundaries, NASA POWER climate 1991–now, FIRMS 7-day
python -m ai_engine.analyses drought|fire|forecast|land|all
python -m data_engineering.pipelines.flood_event --area iriqui_2024 [--only historical sentinel1 ...]
python -m ai_engine.flood.experiment --area iriqui_2024 [--folds 5] [--quick]
python -m data_engineering.pipelines.vegetation --area draa_zagora
```

## 3. Tests

```bash
ruff check .
pytest                      # data/AI unit tests + API tests (isolated temp DB, synthetic fixtures)
TM_RUN_NETWORK_TESTS=1 pytest -m network   # optional live checks against public APIs
cd frontend && npm run lint && npx tsc -b && npx vitest run && npm run build
```

API tests never hit the network and never use real data folders: `backend/tests/conftest.py` points the
app at a temporary directory with a synthetic flood stack.

## 4. CI/CD (`.github/workflows`)

* `ci.yml` – ruff, pytest with coverage, migrations up/down/up and an API smoke test against a PostGIS
  service container, frontend lint/typecheck/tests/build, `pip-audit`, `npm audit`, gitleaks secret scan,
  Docker image builds (not pushed). SonarQube runs only when the repository variable `SONAR_ENABLED=true`
  and secrets `SONAR_TOKEN`/`SONAR_HOST_URL` exist.
* `deploy-staging.yml` – **manual only** (`workflow_dispatch`, must type `deploy`), requires the
  `STAGING_ENABLED` variable, a protected `staging` environment and `STAGING_*` secrets. Nothing deploys automatically.

## 5. Jenkins on AWS, Kubernetes and Terraform

The DevOps stack: **GitHub** (source and Actions CI) · **Jenkins** on AWS EC2 (CI/CD and deployment) ·
**SonarQube** (code quality gate) · **Docker** (images) · **Kubernetes** on Amazon EKS (runtime) ·
**Terraform** (AWS infrastructure) · **Prometheus + Grafana** (monitoring).

```
GitHub ──push──▶ GitHub Actions (lint, tests, security, Terraform validate, manifest checks, image build)
   │
   └──webhook──▶ Jenkins (EC2, private subnet, SSM access only)
                   lint · tests · SonarQube quality gate · pip-audit / npm audit / gitleaks · docker build
                   main + DEPLOY_STAGING + manual approval ─▶ push to ECR ─▶ kubectl apply -k (EKS)
Terraform (infrastructure/terraform/aws): VPC · EKS · ECR · RDS PostgreSQL 16 · EFS · S3 · Jenkins EC2 + IAM
Kubernetes (infrastructure/kubernetes): API + HPA, worker, front end, Redis, migration Job, network policies
Monitoring: kube-prometheus-stack (Prometheus + Grafana) scraping the API and worker metrics
```

| Piece | Location | Notes |
|---|---|---|
| Jenkins pipeline | [`Jenkinsfile`](../../Jenkinsfile) | AWS access from the EC2 instance role (no stored AWS keys); deployment only on `main`, only when `DEPLOY_STAGING` is ticked, and only after a person clicks **Deploy**; `terraform plan` optional, **apply is never automated** |
| AWS infrastructure | [`infrastructure/terraform/aws`](../../infrastructure/terraform/aws) | remote S3 state; RDS password generated into Secrets Manager (not in state); encrypted storage everywhere; S3 public access blocked; ECR scan on push and immutable tags; Jenkins with no inbound ports and IMDSv2; Jenkins may only edit the `terramind` namespace |
| Kubernetes | [`infrastructure/kubernetes`](../../infrastructure/kubernetes/README.md) | `overlays/local` (Docker Desktop, kind, minikube) and `overlays/aws` (EKS, EFS, internal ALB); non-root containers, probes, resource limits, PodDisruptionBudget, default-deny network policies |
| Monitoring on Kubernetes | `infrastructure/kubernetes/monitoring` | Helm values for kube-prometheus-stack; Grafana admin password from an existing Secret |
| SonarQube | `sonar-project.properties` | used by Jenkins (`SONAR_ENABLED=true` + server "sonarqube") and by GitHub Actions (`vars.SONAR_ENABLED`) |

Cost warning: applying the Terraform creates billable AWS resources (EKS control plane, NAT gateway,
RDS, EFS, EC2). Nothing in this repository applies it automatically.

A much smaller version for an AWS Free plan account (one EC2 server with k3s, ECR, S3) is in
`infrastructure/terraform/aws-demo`: see the guide, in French, [aws-demo.md](aws-demo.md). Deployed on real AWS in an AWS Academy lab.

## 6. The whole chain on one PC (no AWS account, no cost)

`infrastructure/devops` runs the same pipeline locally. Each AWS part has a stand-in:

| On AWS (Terraform, not created) | On the PC |
|---|---|
| Jenkins on EC2 | `terramind-jenkins` container, http://localhost:8090 |
| SonarQube | container, http://localhost:9100 |
| Amazon ECR | `terramind-registry` container, `localhost:5001` |
| Amazon EKS | three-node Kubernetes cluster made by kind (one control plane, two workers), site on http://localhost:8088 |
| RDS PostgreSQL | PostGIS StatefulSet in the cluster |
| kube-prometheus-stack | Prometheus http://localhost:9091 and Grafana http://localhost:3001 in the cluster |
| CloudWatch Logs | Loki and Alloy in the cluster: the logs of every application pod in Grafana (dashboard "TerraMind - logs") |
| Metrics Server (EKS add-on) | metrics-server: `kubectl top` and the autoscaler of the API |

```bash
sh infrastructure/devops/init-env.sh                                     # random passwords in infrastructure/devops/.env
docker compose -f infrastructure/devops/compose.yml up -d --build
docker exec terramind-jenkins sh /repo/infrastructure/devops/cluster.sh  # Git Bash: put MSYS_NO_PATHCONV=1 in front
```

Jenkins builds from GitHub: `init-env.sh` writes the https address of the `origin` remote to `.env` (a public
repository needs no credential; for a private one, set `TERRAMIND_GIT_CREDENTIALS` to the id of a Jenkins credential).
A push reaches Jenkins at once through a webhook: GitHub cannot reach a PC, so the free relay smee.io forwards it.

```bash
curl -s -o /dev/null -w '%{redirect_url}\n' https://smee.io/new   # a new channel; put it in .env as SMEE_URL=...
gh api repos/OWNER/REPO/hooks -f name=web -f 'events[]=push' -f config[url]=<the channel> -f config[content_type]=json
docker compose -f infrastructure/devops/compose.yml --profile webhook up -d smee
```

The relay calls `/git/notifyCommit`, which may only make Jenkins look for new commits (Jenkins is started with
`NOTIFY_COMMIT_ACCESS_CONTROL=disabled-for-polling`): a forged call cannot start or change a build. Without the
webhook, Jenkins checks GitHub every 5 minutes (every 2 minutes for the local clone, when no GitHub address is set).
It builds new commits of `main`, `demo-*` and `feat/devops*`. A
green build of `main` is pushed to the registry and rolled out; a failed rollout goes back to the previous version
(`deploy.sh`). After the first deployment, `load-data.sh` copies the data of the PC into the cluster.

**Rollback, tested on 22 December 2026.** `deploy.sh` stops a release as soon as one of its pods cannot start (crash
loop, missing image, bad configuration) instead of waiting for the full timeout: a release whose site crashed was rolled
back in 40 seconds (it took 7 minutes before). It also takes the database back: it notes the Alembic revision before the
release and, on failure, runs `alembic downgrade` to it with the new image. Deployments carry `progressDeadlineSeconds`
(4 minutes for the API and the worker, 2 for the site) as a second safety net.

Rules for migrations, so that this stays safe:

- every migration has a real `downgrade()`; `backend/tests/test_migrations.py` fails the build otherwise, and checks
  that upgrade, downgrade and upgrade again all work;
- changes are made in two steps (expand, then contract): add the new column or table first, ship the code that uses it,
  and remove the old one only in a later release. The previous version of the code then still works if a release is
  rolled back.
The two copies of the site run on two different nodes. The API, the worker and the database follow their volumes, which
are local disks in kind, so they are not spread: real high availability needs shared storage (EFS and RDS on AWS).
`cluster.sh` also gives CoreDNS public servers as a fallback, because Docker Desktop's DNS server sometimes stops
answering after a restart. Needs about 6 GB of memory for Docker and 12 GB of disk. Jenkins controls Docker through its socket: local use only.

## 7. Production checklist

* Set `TM_ENV=production`; the API refuses to start with the development secret key or default admin password.
* Strong `TM_SECRET_KEY` (`python -c "import secrets; print(secrets.token_urlsafe(48))"`), restrict `TM_CORS_ORIGINS`.
* Terminate TLS in front of nginx; keep ports bound to localhost or a private network.
* Move `data/` and `artifacts/` to durable storage (object storage / network volume) and back up PostgreSQL.
* Schedule `firms_refresh` and `regional_ingest` jobs (e.g. cron calling `POST /api/v1/jobs` with an analyst token).
