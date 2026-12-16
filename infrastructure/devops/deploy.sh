#!/bin/sh
# Deploys one release to the local cluster: push to the registry, migrate, roll out, smoke-test, and roll back if it
# fails. Called by the Jenkinsfile:   deploy.sh <image tag>
set -eu
TAG=$1
REG=localhost:5001
NS="kubectl -n terramind"
export KUBECONFIG=/var/jenkins_home/.kube/config
cd "$(dirname "$0")/../.."

for svc in backend frontend; do
  docker tag "terramind/$svc:$TAG" "$REG/terramind/$svc:$TAG"
  docker push -q "$REG/terramind/$svc:$TAG"
done

mkdir -p .release
cat > .release/kustomization.yaml <<KUST
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources: [../infrastructure/kubernetes/overlays/kind]
images:
  - { name: terramind/backend,  newName: $REG/terramind/backend,  newTag: "$TAG" }
  - { name: terramind/frontend, newName: $REG/terramind/frontend, newTag: "$TAG" }
KUST

rollback() {
  echo "Deployment of $TAG failed: going back to the previous version"
  $NS get pods
  for d in backend worker frontend; do $NS rollout undo "deployment/$d" || true; done
  exit 1
}
$NS delete job migrate --ignore-not-found
kubectl apply -k .release
$NS wait --for=condition=complete job/migrate --timeout=600s || rollback
for d in backend worker frontend; do $NS rollout status "deployment/$d" --timeout=420s || rollback; done
curl -fsS --retry 10 --retry-delay 3 --retry-all-errors http://terramind-control-plane:30080/api/v1/health || rollback
echo; echo "Deployed $TAG: http://localhost:8088"
