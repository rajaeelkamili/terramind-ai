#!/bin/sh
# Runs ON the AWS server, as root, from an unpacked release (sent by aws-demo.sh through Systems Manager):
#   aws-server.sh deploy <image tag> <registry>      aws-server.sh data <bucket>      aws-server.sh status
set -eu
cd "$(dirname "$0")/../.."
export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"
NS="kubectl -n terramind"
rnd() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }

rollback() {
  echo "Deployment of $TAG failed: going back to the previous version"
  $NS get pods
  for d in backend worker frontend; do $NS rollout undo "deployment/$d" || true; done
  exit 1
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
  ;;
*)
  echo "unknown command: $1" >&2
  exit 2
  ;;
esac
