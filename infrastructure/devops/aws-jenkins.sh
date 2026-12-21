#!/bin/sh
# Runs ON the Jenkins server of AWS, as root (sent by "aws-demo.sh jenkins" through Systems Manager):
#   aws-jenkins.sh install <bucket> <region>      aws-jenkins.sh password
# Run again to send newer commits: Jenkins keeps its password and its history.
set -eu
D=/opt/terramind-jenkins

case "$1" in
install)
  BUCKET=$2 REGION=$3
  mkdir -p "$D/shared"
  if [ ! -e /swapfile ]; then # 2 GB of memory is short for Jenkins and an image build
    fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  n=0
  until dnf install -y -q docker git openssl tar; do n=$((n + 1)); [ "$n" -lt 5 ] || exit 1; sleep 10; done
  systemctl enable --now docker

  # The repository is private: its main branch comes from S3, so no GitHub token is needed here
  aws s3 cp --only-show-errors "s3://$BUCKET/jenkins/main.bundle" "$D/main.bundle"
  [ -d "$D/repo.git" ] || git init -q --bare -b main "$D/repo.git"
  git -C "$D/repo.git" fetch -q "$D/main.bundle" +refs/heads/main:refs/heads/main
  COMMIT=$(git -C "$D/repo.git" rev-parse --short=12 main)

  # Password and certificate: made once, only on this server
  if [ ! -s "$D/jenkins.env" ]; then
    (umask 077; echo "JENKINS_ADMIN_PASSWORD=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24)" > "$D/jenkins.env")
  fi
  IMDS=$(curl -fsS -X PUT -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' http://169.254.169.254/latest/api/token)
  IP=$(curl -fsS -H "X-aws-ec2-metadata-token: $IMDS" http://169.254.169.254/latest/meta-data/public-ipv4)
  PASS=terramind # protects nothing by itself: the file is only readable by root and Jenkins
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=$IP" -addext "subjectAltName=IP:$IP" \
    -keyout "$D/key.pem" -out "$D/cert.pem" 2>/dev/null
  openssl pkcs12 -export -inkey "$D/key.pem" -in "$D/cert.pem" -passout "pass:$PASS" -out "$D/shared/jenkins.p12"
  rm "$D/key.pem"
  chown 1000 "$D/shared/jenkins.p12"
  chmod 400 "$D/shared/jenkins.p12"
  [ -e "$D/shared/sonar-token" ] || echo unused > "$D/shared/sonar-token" # SonarQube stays on the PC

  # Jenkins runs aws-demo.sh with this volume: only the region is in it, the role of the server does the rest
  docker volume create terramind-aws >/dev/null
  AWS_HOME=$(docker volume inspect -f '{{.Mountpoint}}' terramind-aws)
  mkdir -p "$AWS_HOME/.aws"
  printf '[default]\nregion = %s\n' "$REGION" > "$AWS_HOME/.aws/config"

  rm -rf "$D/build"
  mkdir "$D/build"
  git -C "$D/repo.git" archive main infrastructure/devops/jenkins | tar xf - -C "$D/build"
  n=0
  until docker build -q -t terramind/jenkins:local "$D/build/infrastructure/devops/jenkins"; do n=$((n + 1)); [ "$n" -lt 3 ] || exit 1; sleep 10; done
  docker rm -f terramind-jenkins >/dev/null 2>&1 || true
  docker run -d --name terramind-jenkins --restart unless-stopped --group-add "$(stat -c %g /var/run/docker.sock)" \
    --env-file "$D/jenkins.env" -e TERRAMIND_ON_AWS=true -e TERRAMIND_REPO_URL=file:///repo -e "TERRAMIND_JENKINS_URL=https://$IP:8443/" \
    -e 'JAVA_OPTS=-Xmx512m -Djenkins.install.runSetupWizard=false -Dhudson.plugins.git.GitSCM.ALLOW_LOCAL_CHECKOUT=true' \
    -e "JENKINS_OPTS=--httpPort=-1 --httpsPort=8443 --httpsKeyStore=/shared/jenkins.p12 --httpsKeyStorePassword=$PASS" \
    -v jenkins-home:/var/jenkins_home -v "$D/shared:/shared:ro" -v "$D/repo.git:/repo:ro" -v /var/run/docker.sock:/var/run/docker.sock \
    -p 8443:8443 terramind/jenkins:local >/dev/null
  n=0
  until [ "$(curl -ks -o /dev/null -w '%{http_code}' https://localhost:8443/login)" = 200 ]; do
    n=$((n + 1))
    [ "$n" -lt 60 ] || { docker logs --tail 40 terramind-jenkins; exit 1; }
    sleep 5
  done
  echo "Jenkins is ready, with main at $COMMIT"
  ;;
password)
  sed -n 's/^JENKINS_ADMIN_PASSWORD=//p' "$D/jenkins.env"
  ;;
*)
  echo "unknown command: $1" >&2
  exit 2
  ;;
esac
