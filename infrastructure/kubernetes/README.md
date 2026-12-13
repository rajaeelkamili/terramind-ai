# Kubernetes deployment

Kustomize manifests for the TerraMind stack: API (2–6 replicas with an autoscaler), background worker,
web front end (nginx), Redis, a one-off migration Job, a shared data volume, network policies that deny
all inbound traffic except the paths the app needs, and non-root containers.

```
base/                 common manifests
overlays/local/       Docker Desktop / kind / minikube — adds PostGIS in the cluster, uses local images
overlays/aws/         EKS — EFS storage, internal ALB ingress, Amazon RDS for the database
monitoring/           Helm values for kube-prometheus-stack (Prometheus + Grafana)
```

## Secrets (never committed)

All overlays expect a Secret named `terramind-secrets` in the `terramind` namespace.

Local:
```bash
kubectl create namespace terramind
kubectl -n terramind create secret generic terramind-secrets \
  --from-literal=TM_SECRET_KEY="$(openssl rand -base64 48)" \
  --from-literal=TM_ADMIN_PASSWORD="$(openssl rand -base64 18)" \
  --from-literal=POSTGRES_PASSWORD="$PGPASS" \
  --from-literal=TM_DATABASE_URL="postgresql+psycopg://terramind:$PGPASS@postgres:5432/terramind"
```

AWS: read the RDS password that RDS generated in Secrets Manager (`terraform output db_master_secret_arn`)
and build `TM_DATABASE_URL` from `terraform output db_endpoint`. For production, sync it with the
External Secrets Operator rather than creating it by hand.

## Local cluster

```bash
docker compose build backend frontend          # builds terramind/backend:local and terramind/frontend:local
kubectl apply -k infrastructure/kubernetes/overlays/local
kubectl -n terramind wait --for=condition=complete job/migrate --timeout=300s
kubectl -n terramind port-forward svc/frontend 8080:80
```

## AWS (EKS)

1. `infrastructure/terraform/aws`: `terraform init -backend-config=backend.hcl`, `terraform plan`, then
   `terraform apply` **only after reviewing the plan** — this creates billable resources (EKS, NAT gateway, RDS, EFS, EC2).
2. `aws eks update-kubeconfig ...` (see `terraform output kubeconfig_command`).
3. Install the AWS Load Balancer Controller (Helm chart `eks/aws-load-balancer-controller`).
4. Create `terramind-secrets` as above.
5. Run the Jenkins pipeline with `DEPLOY_STAGING=true`; it pushes images to ECR and applies `overlays/aws`
   with the release tag and the EFS id.

The data directory starts empty on a new cluster: run the pipelines once
(`kubectl -n terramind exec deploy/worker -- python /app/scripts/bootstrap.py --mode real`).
