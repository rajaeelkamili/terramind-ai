#!/bin/sh
# Runs ON the AWS server, as root, from an unpacked release (sent by aws-demo.sh through Systems Manager):
#   aws-server.sh deploy <image tag> <registry> [bucket]    aws-server.sh data <bucket>      aws-server.sh status
set -eu
cd "$(dirname "$0")/../.."
export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"
NS="kubectl -n terramind"
NM="kubectl -n monitoring"
rnd() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }

rollback() {
  echo "Deployment of $TAG failed: going back to the previous version"
  $NS get pods
  for d in backend worker frontend; do $NS rollout undo "deployment/$d" || true; done
  exit 1
}

monitoring() { # Prometheus, Alertmanager and Grafana, as on the PC. $1: bucket that may hold the alert e-mail configuration
  M=infrastructure/monitoring
  kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f -
  kubectl -n monitoring get secret grafana-admin >/dev/null 2>&1 ||
    kubectl -n monitoring create secret generic grafana-admin --from-literal=admin-user=admin --from-literal=admin-password="$(rnd 20)"
  cm() { n=$1; shift; kubectl -n monitoring create configmap "$n" "$@" --dry-run=client -o yaml | kubectl apply -f -; }
  cm prometheus-rules --from-file="$M/prometheus/alerts.yml"
  cm grafana-datasources --from-file="$M/grafana/provisioning/datasources/prometheus.yml"
  cm grafana-providers --from-file="$M/grafana/provisioning/dashboards/terramind.yml"
  cm grafana-dashboards --from-file="$M/grafana/dashboards/terramind-platform.json"
  conf=$(mktemp)
  if [ -n "${1:-}" ] && aws s3 cp --only-show-errors "s3://$1/secrets/alertmanager.yml" "$conf" 2>/dev/null; then
    aws s3 rm --only-show-errors "s3://$1/secrets/alertmanager.yml"
    $NM create secret generic alertmanager-config --from-file=alertmanager.yml="$conf" --dry-run=client -o yaml | kubectl apply -f -
    if $NM get deploy/alertmanager >/dev/null 2>&1; then $NM rollout restart deploy/alertmanager; fi
    echo "Alerts will be e-mailed"
  elif ! $NM get secret alertmanager-config >/dev/null 2>&1; then
    printf 'route: { receiver: none }\nreceivers: [{ name: none }]\n' > "$conf"
    $NM create secret generic alertmanager-config --from-file=alertmanager.yml="$conf"
  fi
  rm -f "$conf"
  kubectl apply -k infrastructure/kubernetes/monitoring/aws-demo
  for d in prometheus alertmanager grafana; do $NM rollout status "deployment/$d" --timeout=300s; done
}

case "$1" in
deploy)
  TAG=$2 REG=$3
  # The server pulls with its own role, so no registry password is kept in the cluster
  region=$(echo "$REG" | cut -d. -f4)
  pass=$(aws ecr get-login-password --region "$region")
  for svc in backend frontend; do crictl pull --creds "AWS:$pass" "$REG/terramind-demo/$svc:$TAG"; done

  kubectl apply -f infrastructure/kubernetes/base/namespace.yaml
  # Application secrets: random, made once, only on the server
  if ! $NS get secret terramind-secrets >/dev/null 2>&1; then
    PG=$(rnd 32)
    $NS create secret generic terramind-secrets --from-literal=TM_SECRET_KEY="$(rnd 48)" \
      --from-literal=TM_ADMIN_PASSWORD="$(rnd 20)" --from-literal=POSTGRES_PASSWORD="$PG" \
      --from-literal=TM_DATABASE_URL="postgresql+psycopg://terramind:$PG@postgres:5432/terramind"
  fi

  mkdir -p .release
  cat > .release/kustomization.yaml <<KUST
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources: [../infrastructure/kubernetes/overlays/aws-demo]
images:
  - { name: terramind/backend,  newName: $REG/terramind-demo/backend,  newTag: "$TAG" }
  - { name: terramind/frontend, newName: $REG/terramind-demo/frontend, newTag: "$TAG" }
KUST
  $NS delete job migrate --ignore-not-found
  kubectl apply -k .release
  $NS wait --for=condition=complete job/migrate --timeout=600s || rollback
  for d in backend worker frontend; do $NS rollout status "deployment/$d" --timeout=420s || rollback; done
  curl -fsS --retry 10 --retry-delay 3 --retry-all-errors "${SITE:-http://localhost}/api/v1/health" || rollback
  echo; echo "Deployed $TAG"
  # a monitoring problem must not undo a release that works
  monitoring "${4:-}" || echo "WARNING: monitoring not ready, the site is not affected"
  ;;
data)
  aws s3 cp --only-show-errors "s3://$2/data/data.tar.gz" - |
    $NS exec -i deploy/backend -- tar xzf - -C /srv/terramind --no-same-owner --no-overwrite-dir -m
  $NS rollout restart deployment/backend deployment/worker
  for d in backend worker; do $NS rollout status "deployment/$d" --timeout=420s; done
  ;;
status)
  kubectl get nodes -o wide
  $NS get pods,svc
  $NM get pods
  ;;
*)
  echo "unknown command: $1" >&2
  exit 2
  ;;
esac
