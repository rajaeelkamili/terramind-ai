#!/bin/sh
# Writes the Alertmanager configuration (a Kubernetes Secret) from three lines of infrastructure/devops/.env:
#   ALERT_EMAIL_FROM=the Gmail address that sends
#   ALERT_EMAIL_PASSWORD=a Gmail app password (Google account > Security > App passwords), not the account password
#   ALERT_EMAIL_TO=who receives, comma separated
# Without them, Alertmanager still runs and shows the alerts, but sends no e-mail.
# Run inside the Jenkins container:
#   docker exec terramind-jenkins sh /repo/infrastructure/devops/alert-email.sh        # write the configuration
#   docker exec terramind-jenkins sh /repo/infrastructure/devops/alert-email.sh test   # send a test alert
#   sh infrastructure/devops/alert-email.sh print     # only print it (aws-demo.sh sends it to the AWS server)
set -eu
R=$(cd "$(dirname "$0")/../.." && pwd)
export KUBECONFIG="${KUBECONFIG:-/var/jenkins_home/.kube/config}"
val() { [ -f "$R/infrastructure/devops/.env" ] && sed -n "s/^$1=//p" "$R/infrastructure/devops/.env" | tail -1 | tr -d '\r'; }

if [ "${1:-}" = test ]; then
  # A fake alert with a clear name, so nobody takes it for a real problem; it expires after 5 minutes.
  kubectl -n monitoring exec deploy/alertmanager -- amtool alert add TestAlerteEquipe severity=info \
    --annotation='summary="Test du canal d alerte TerraMind, aucun incident"' --end="$(date -u -d '+5 min' +%Y-%m-%dT%H:%M:%SZ)" \
    --alertmanager.url=http://localhost:9093
  echo "Test alert sent to Alertmanager; the e-mail leaves after about 30 seconds."
  exit 0
fi

FROM=$(val ALERT_EMAIL_FROM || true); PASS=$(val ALERT_EMAIL_PASSWORD || true); TO=$(val ALERT_EMAIL_TO || true)
umask 077; F=$(mktemp); trap 'rm -f "$F"' EXIT
if [ -n "$FROM" ] && [ -n "$PASS" ] && [ -n "$TO" ]; then
  cat > "$F" <<CONF
global:
  smtp_smarthost: smtp.gmail.com:587
  smtp_from: "TerraMind CI/CD <$FROM>"
  smtp_auth_username: "$FROM"
  smtp_auth_password: "$PASS"
  smtp_require_tls: true
route:
  receiver: team-email
  group_by: [alertname]
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
receivers:
  - name: team-email
    email_configs:
      - to: "$TO"
        send_resolved: true
        headers:
          # technical alerts about the platform, never environmental warnings
          Subject: '[TerraMind technique] {{ .Status | toUpper }} {{ .CommonLabels.alertname }}'
CONF
  [ "${1:-}" = print ] && { cat "$F"; exit 0; }
  echo "Alertmanager will e-mail the alerts."
else
  printf 'route: { receiver: none }\nreceivers: [{ name: none }]\n' > "$F"
  [ "${1:-}" = print ] && exit 0 # nothing to send
  echo "ALERT_EMAIL_FROM, ALERT_EMAIL_PASSWORD or ALERT_EMAIL_TO missing in .env: alerts are shown but not e-mailed."
fi
kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n monitoring create secret generic alertmanager-config --from-file=alertmanager.yml="$F" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
# a new configuration is only read at start
if kubectl -n monitoring get deploy/alertmanager >/dev/null 2>&1; then kubectl -n monitoring rollout restart deploy/alertmanager >/dev/null; fi
