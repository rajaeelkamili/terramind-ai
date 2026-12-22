#!/bin/sh
# Deploys one release to the local cluster: push to the registry, migrate, roll out, smoke-test, and roll back if it
# fails. Called by the Jenkinsfile:   deploy.sh <image tag>
#
# Fail fast: a new pod that cannot start (crash loop, missing image, bad configuration) stops the release at once,
# instead of waiting for the full timeout. A rollback also takes the database back to the revision it had before.
set -eu
TAG=$1
REG=localhost:5001
NS="kubectl -n terramind"
TIMEOUT=${DEPLOY_TIMEOUT:-240} # seconds a deployment may take, the same order as progressDeadlineSeconds
export KUBECONFIG=${KUBECONFIG:-/var/jenkins_home/.kube/config}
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

# Database revision before this release (empty on the very first deployment).
# If the API already runs but the database cannot be read, stop here: nothing has changed yet,
# and a rollback without the old revision could not take the database back.
PREV_REV=
if $NS get deployment backend >/dev/null 2>&1; then
  for try in 1 2 3 4 5 6; do
    if out=$($NS exec deploy/backend -- alembic -c database/alembic.ini current 2>/dev/null); then
      PREV_REV=$(printf '%s\n' "$out" | awk 'NR==1{print $1}'); break
    fi
    [ "$try" -lt 6 ] || { echo "The database cannot be read from the cluster: nothing deployed, try again later"; exit 1; }
    echo "Database not reachable yet (try $try of 6), waiting 20 s"; sleep 20
  done
fi
echo "Database revision before the release: ${PREV_REV:-none}"
MIGRATED=no

stuck_pods() { # pods of this release that cannot start; prints "pod:reason ...". $1: optional label selector
  $NS get pods ${1:+-l "$1"} -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.spec.containers[0].image}{" "}{.status.initContainerStatuses[*].state.waiting.reason}{" "}{.status.containerStatuses[*].state.waiting.reason}{"\n"}{end}' |
    awk -v tag=":$TAG" 'index($2, tag) { for (i = 3; i <= NF; i++) if ($i ~ /BackOff|^Err|CreateContainer|InvalidImageName/) print $1 ":" $i }' |
    paste -sd' ' -
}

downgrade() { # back to the revision of the previous release, run with the new image (it knows both revisions)
  [ -n "$PREV_REV" ] || return 0
  if [ "$MIGRATED" != yes ]; then # the release failed elsewhere while the migration was still running: let it end
    $NS wait --for=condition=complete job/migrate --timeout=300s >/dev/null 2>&1 || true
    if [ "$($NS get job migrate -o jsonpath='{.status.succeeded}' 2>/dev/null)" != 1 ]; then
      # still not done: stop it, so that it cannot change the database later under the old version
      $NS delete job migrate --ignore-not-found --wait=true
      return 0
    fi
  fi
  echo "Taking the database back to revision $PREV_REV"
  $NS delete job migrate-down --ignore-not-found
  cat <<JOB | kubectl apply -f -
apiVersion: batch/v1
kind: Job
metadata: { name: migrate-down, namespace: terramind }
spec:
  backoffLimit: 0
  ttlSecondsAfterFinished: 86400
  template:
    metadata: { labels: { app.kubernetes.io/name: migrate-down, app.kubernetes.io/part-of: terramind } }
    spec:
      restartPolicy: Never
      serviceAccountName: terramind-app
      securityContext: { runAsNonRoot: true, runAsUser: 10001, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: migrate-down
          image: $REG/terramind/backend:$TAG
          command: ["sh", "-c", "alembic -c database/alembic.ini downgrade $PREV_REV && alembic -c database/alembic.ini current"]
          envFrom: [{ configMapRef: { name: terramind-config } }, { secretRef: { name: terramind-secrets } }]
          securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
          resources: { requests: { cpu: 100m, memory: 256Mi }, limits: { memory: 512Mi } }
JOB
  if $NS wait --for=condition=complete job/migrate-down --timeout=300s; then
    echo "Database revision now: $($NS logs job/migrate-down | tail -1)"
  else
    $NS logs job/migrate-down | tail -20 || true
    echo "WARNING: the database could not be taken back to $PREV_REV; restore it from a backup"
  fi
}

rollback() {
  echo "Deployment of $TAG failed ($1): going back to the previous version"
  $NS get pods
  for d in backend worker frontend; do $NS rollout undo "deployment/$d" || true; done
  for d in backend worker frontend; do $NS rollout status "deployment/$d" --timeout=300s || true; done
  downgrade
  exit 1
}

wait_job() { # the migration Job: complete, failed, or stuck
  start=$(date +%s)
  while :; do
    [ "$($NS get job migrate -o jsonpath='{.status.succeeded}')" = 1 ] && return 0
    [ -n "$($NS get job migrate -o jsonpath='{.status.conditions[?(@.type=="Failed")].type}')" ] && rollback "migration failed"
    # only the migration pod here: the API and the worker may restart until the database is ready
    s=$(stuck_pods app.kubernetes.io/name=migrate); [ -z "$s" ] || rollback "the migration cannot start: $s"
    [ $(( $(date +%s) - start )) -lt 600 ] || rollback "migration timed out"
    sleep 5
  done
}

wait_rollout() { # one deployment: ready, stuck, or too slow
  start=$(date +%s)
  until $NS rollout status "deployment/$1" --timeout=5s >/dev/null 2>&1; do
    s=$(stuck_pods); [ -z "$s" ] || rollback "$1 cannot start: $s"
    [ $(( $(date +%s) - start )) -lt "$TIMEOUT" ] || rollback "$1 not ready after ${TIMEOUT}s"
    sleep 5
  done
  echo "deployment/$1 ready after $(( $(date +%s) - start ))s"
}

$NS delete job migrate migrate-down --ignore-not-found
kubectl apply -k .release
wait_job; MIGRATED=yes
# Pods that crashed while waiting for the database get a fresh start, so that a crash from now on means a real fault.
for p in $(stuck_pods | tr ' ' '\n' | cut -d: -f1 | sort -u); do $NS delete pod "$p" --wait=false; done
echo "Database revision after the migration: $($NS logs job/migrate | tail -1)"
for d in backend worker frontend; do wait_rollout "$d"; done
curl -fsS --retry 10 --retry-delay 3 --retry-all-errors http://terramind-control-plane:30080/api/v1/health || rollback "smoke test"
echo; echo "Deployed $TAG: http://localhost:8088"
