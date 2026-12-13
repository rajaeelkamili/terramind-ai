#!/bin/bash
# Bootstraps the Jenkins controller (Amazon Linux 2023). The initial admin password stays on the instance:
#   sudo docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
set -euo pipefail
dnf install -y docker git
systemctl enable --now docker

mkdir -p /opt/jenkins-image /var/jenkins_home && chown 1000:1000 /var/jenkins_home
cat > /opt/jenkins-image/Dockerfile <<'DOCKERFILE'
FROM jenkins/jenkins:lts-jdk21
USER root
RUN apt-get update && apt-get install -y --no-install-recommends docker.io unzip curl \
 && curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/aws.zip \
 && unzip -q /tmp/aws.zip -d /tmp && /tmp/aws/install && rm -rf /tmp/aws /tmp/aws.zip \
 && curl -fsSL -o /usr/local/bin/kubectl "https://dl.k8s.io/release/v1.34.0/bin/linux/amd64/kubectl" \
 && chmod +x /usr/local/bin/kubectl && rm -rf /var/lib/apt/lists/*
RUN jenkins-plugin-cli --plugins workflow-aggregator git github-branch-source docker-workflow \
    sonar pipeline-utility-steps credentials-binding timestamper ws-cleanup
USER jenkins
DOCKERFILE
docker build -t terramind-jenkins:local /opt/jenkins-image

docker run -d --name jenkins --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -v /var/jenkins_home:/var/jenkins_home \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --group-add "$(getent group docker | cut -d: -f3)" \
  terramind-jenkins:local
