#!/bin/sh
# Creates the local Kubernetes cluster (three nodes), its secrets and its monitoring. Run inside the Jenkins container, which has the
# tools:   docker exec terramind-jenkins sh /repo/infrastructure/devops/cluster.sh
# Idempotent. Remove everything with:   docker exec terramind-jenkins kind delete cluster --name terramind
set -eu
R=$(cd "$(dirname "$0")/../.." && pwd)
export KUBECONFIG=/var/jenkins_home/.kube/config
mkdir -p "$(dirname "$KUBECONFIG")"
rnd() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }

kind get clusters 2>/dev/null | grep -qx terramind || kind create cluster --config "$R/infrastructure/devops/kind.yaml" --wait 180s --kubeconfig /tmp/kind-host
# Jenkins and the registry talk to the cluster on its own Docker network
for c in terramind-jenkins terramind-registry; do
  docker network inspect kind --format '{{range .Containers}}{{.Name}} {{end}}' | grep -qw "$c" || docker network connect kind "$c"
done
kind get kubeconfig --name terramind --internal > "$KUBECONFIG"
for node in $(kind get nodes --name terramind); do # every node pulls the images from the local registry
  docker exec "$node" sh -c 'mkdir -p /etc/containerd/certs.d/localhost:5001 && printf "[host.\"http://terramind-registry:5000\"]\n" > /etc/containerd/certs.d/localhost:5001/hosts.toml'
done

# Cluster DNS: Docker Desktop's DNS server sometimes stops answering after a restart, which made the pods unable to
# find the database. CoreDNS gets public servers as a fallback (names inside the cluster are still answered locally).
kubectl -n kube-system get configmap coredns -o jsonpath='{.data.Corefile}' > /tmp/Corefile
if ! grep -q 'forward . /etc/resolv.conf 1.1.1.1' /tmp/Corefile; then
  sed -i 's#forward . /etc/resolv.conf {#forward . /etc/resolv.conf 1.1.1.1 8.8.8.8 {#' /tmp/Corefile
  kubectl -n kube-system create configmap coredns --from-file=Corefile=/tmp/Corefile --dry-run=client -o yaml | kubectl apply -f -
  kubectl -n kube-system rollout restart deployment/coredns
fi

# Cluster network: kindnet checks every new connection against the network policies. With kind's default limits
# (100m CPU, 50Mi) it was throttled all the time, and pods could not reach the DNS or the database for minutes.
kubectl -n kube-system set resources daemonset/kindnet -c kindnet-cni --requests=cpu=100m,memory=64Mi --limits=cpu=500m,memory=256Mi
kubectl -n kube-system rollout status daemonset/kindnet --timeout=180s

# Resource metrics (kubectl top, autoscaling of the API)
kubectl apply -k "$R/infrastructure/kubernetes/metrics-server"

# Application secrets: random, made once, only in the cluster
kubectl apply -f "$R/infrastructure/kubernetes/base/namespace.yaml"
if ! kubectl -n terramind get secret terramind-secrets >/dev/null 2>&1; then
  PG=$(rnd 32)
  kubectl -n terramind create secret generic terramind-secrets --from-literal=TM_SECRET_KEY="$(rnd 48)" \
    --from-literal=TM_ADMIN_PASSWORD="$(rnd 20)" --from-literal=POSTGRES_PASSWORD="$PG" \
    --from-literal=TM_DATABASE_URL="postgresql+psycopg://terramind:$PG@postgres:5432/terramind"
fi

# Monitoring: the same dashboard and alert rules as the Docker Compose stack
kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f -
kubectl -n monitoring get secret grafana-admin >/dev/null 2>&1 ||
  kubectl -n monitoring create secret generic grafana-admin --from-literal=admin-user=admin --from-literal=admin-password="$(rnd 20)"
M=$R/infrastructure/monitoring
cm() { n=$1; shift; kubectl -n monitoring create configmap "$n" "$@" --dry-run=client -o yaml | kubectl apply -f -; }
cm prometheus-rules --from-file="$M/prometheus/alerts.yml"
cm grafana-datasources --from-file="$M/grafana/provisioning/datasources/prometheus.yml" --from-file="$R/infrastructure/kubernetes/monitoring/local/loki-datasource.yml"
cm grafana-providers --from-file="$M/grafana/provisioning/dashboards/terramind.yml"
cm grafana-dashboards --from-file="$M/grafana/dashboards/terramind-platform.json" --from-file="$R/infrastructure/kubernetes/monitoring/local/terramind-logs.json"
sh "$R/infrastructure/devops/alert-email.sh"
kubectl apply -k "$R/infrastructure/kubernetes/monitoring/local"
echo "Cluster ready. Site http://localhost:8088 (after the first deployment), Grafana http://localhost:3001, Prometheus http://localhost:9091"
