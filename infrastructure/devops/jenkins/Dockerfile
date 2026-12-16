# Jenkins controller for the local tool chain: plugins and configuration are code, nothing is clicked in the UI.
FROM jenkins/jenkins:lts-jdk21
USER root
ARG KUBECTL_VERSION=v1.34.0
ARG KIND_VERSION=v0.30.0
ARG SONAR_SCANNER_VERSION=7.2.0.5079
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:28-cli /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/docker-buildx
RUN curl -fsSL -o /usr/local/bin/kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl" \
 && curl -fsSL -o /usr/local/bin/kind "https://kind.sigs.k8s.io/dl/${KIND_VERSION}/kind-linux-amd64" \
 && chmod +x /usr/local/bin/kubectl /usr/local/bin/kind \
 && curl -fsSL -o /tmp/s.zip "https://binaries.sonarsource.com/Distribution/sonar-scanner-cli/sonar-scanner-cli-${SONAR_SCANNER_VERSION}-linux-x64.zip" \
 && unzip -q /tmp/s.zip -d /opt && mv "/opt/sonar-scanner-${SONAR_SCANNER_VERSION}-linux-x64" /opt/sonar-scanner && rm /tmp/s.zip \
 && git config --system --add safe.directory '*'
USER jenkins
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt
COPY casc.yaml /usr/share/jenkins/casc.yaml
# the kind cluster, once cluster.sh has made it
ENV CASC_JENKINS_CONFIG=/usr/share/jenkins/casc.yaml KUBECONFIG=/var/jenkins_home/.kube/config
