#!/bin/sh
# Copies the data already produced on this PC (data/, artifacts/) into the cluster's volume, then restarts the API so
# that it registers them. Once, after the first deployment:
#   docker exec terramind-jenkins sh /repo/infrastructure/devops/load-data.sh
set -eu
export KUBECONFIG=/var/jenkins_home/.kube/config
cd "$(dirname "$0")/../.."
tar cf - --exclude='*.db' --exclude='*.db-*' data/* artifacts/* | kubectl -n terramind exec -i deploy/backend -- tar xf - -C /srv/terramind --no-same-owner --no-overwrite-dir -m
kubectl -n terramind rollout restart deployment/backend deployment/worker
kubectl -n terramind rollout status deployment/backend --timeout=300s
