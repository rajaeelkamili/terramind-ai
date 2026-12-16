#!/bin/sh
# Idempotent: safe to run at each start.
set -eu
S=http://sonarqube:9000
P=$SONAR_ADMIN_PASSWORD
if ! curl -fsS -u "admin:$P" "$S/api/authentication/validate" | grep -q '"valid":true'; then # gitleaks:allow (a variable, not a password)
  curl -fsS -u admin:admin -X POST "$S/api/users/change_password" --data-urlencode login=admin \
    --data-urlencode previousPassword=admin --data-urlencode "password=$P"
fi
if [ ! -s /shared/sonar-token ]; then
  curl -sS -u "admin:$P" -X POST "$S/api/user_tokens/revoke" -d name=jenkins >/dev/null
  curl -fsS -u "admin:$P" -X POST "$S/api/user_tokens/generate" -d name=jenkins \
    | sed -n 's/.*"token":"\([^"]*\)".*/\1/p' | tr -d '\n' > /shared/sonar-token
  test -s /shared/sonar-token
  chown 1000:1000 /shared/sonar-token && chmod 400 /shared/sonar-token
fi
# links in the analysis reports must open from the PC
curl -fsS -u "admin:$P" -X POST "$S/api/settings/set" -d key=sonar.core.serverBaseURL --data-urlencode value=http://localhost:9100
echo "SonarQube ready"
