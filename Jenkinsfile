// TerraMind AI — Jenkins pipeline. Two controllers can run it:
//  - local (infrastructure/devops): after a green build, main is deployed to the kind cluster on the same PC;
//  - AWS EC2 (infrastructure/terraform/aws/jenkins.tf): ECR and EKS, as described below.
// Every build: lint, tests, SonarQube, security scans, Docker images.
// Push to ECR and deploy to EKS staging happen only on main, when DEPLOY_STAGING is ticked AND a person approves.
// AWS access comes from the EC2 instance role — no AWS keys are stored in Jenkins.

pipeline {
  agent any

  parameters {
    booleanParam(name: 'DEPLOY_STAGING', defaultValue: false, description: 'Push images to ECR and deploy to EKS staging (main only, asks for approval)')
    booleanParam(name: 'DEPLOY_LOCAL', defaultValue: false, description: 'Deploy this branch to the local cluster (main is always deployed there)')
    booleanParam(name: 'DEPLOY_AWS_DEMO', defaultValue: false, description: 'Publish main on the small AWS server (docs/devops/aws-demo.md; asks for approval)')
    choice(name: 'AWS_DEMO_KEY', choices: ['saved-on-this-pc', 'jenkins-credential'], description: 'AWS key for DEPLOY_AWS_DEMO: the one saved by aws-demo.sh login-lab (AWS Academy) or login, or the Jenkins credential "aws-demo"')
    booleanParam(name: 'TERRAFORM_PLAN', defaultValue: false, description: 'Run terraform plan (never apply) for infrastructure/terraform/aws')
  }

  environment {
    AWS_REGION   = 'eu-west-3'
    CLUSTER_NAME = 'terramind-staging'
    IMAGE_TAG    = "${env.GIT_COMMIT ? env.GIT_COMMIT.take(12) : env.BUILD_NUMBER}"
    // downloads are kept between builds
    PIP_CACHE_DIR    = "${env.JENKINS_HOME}/.cache/pip"
    npm_config_cache = "${env.JENKINS_HOME}/.cache/npm"
    TF_PLUGIN_CACHE_DIR = "${env.JENKINS_HOME}/.cache/terraform"
  }

  options {
    timestamps()
    timeout(time: 60, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '30'))
    disableConcurrentBuilds()
  }

  stages {
    stage('Backend: lint & tests') {
      agent { dockerfile { dir 'infrastructure/docker'; filename 'ci-python.Dockerfile'; reuseNode true; args '-e HOME=/tmp' } }
      steps {
        // retry() covers downloads only, here and below: a failing test or scan still fails the build at once
        retry(3) {
          sh '''
            python -m venv /tmp/venv && . /tmp/venv/bin/activate
            pip install -q -r backend/requirements.txt -r backend/requirements-dev.txt
          '''
        }
        sh '''
          . /tmp/venv/bin/activate
          ruff check .
          ruff format --check .
          pytest -q --cov=backend/app --cov=ai_engine --cov=data_engineering \
                 --cov-report=xml:coverage.xml --junitxml=pytest.xml
        '''
      }
      post { always { junit allowEmptyResults: true, testResults: 'pytest.xml' } }
    }

    stage('Frontend: lint, type-check, tests, build') {
      agent { docker { image 'node:24-alpine'; reuseNode true; args '-e HOME=/tmp' } }
      steps {
        dir('frontend') {
          retry(3) { sh 'npm ci' }
          sh 'npm run lint && npx tsc -b && npx vitest run --coverage && npm run build'
        }
      }
    }

    stage('SonarQube') {
      // Needs a SonarQube server named "sonarqube" in Manage Jenkins → System, with its token stored there.
      when { expression { return env.SONAR_ENABLED == 'true' } }
      steps {
        script {
          def scanner = tool 'sonar-scanner'
          // the scanner waits for the quality gate itself and fails the build when it is red: no webhook needed
          withSonarQubeEnv('sonarqube') { sh "${scanner}/bin/sonar-scanner -Dsonar.qualitygate.wait=true -Dsonar.qualitygate.timeout=600" }
        }
      }
    }

    stage('Security scans') {
      parallel {
        stage('Python dependencies') {
          agent { docker { image 'python:3.12-slim'; reuseNode true; args '-e HOME=/tmp' } }
          steps {
            retry(3) { sh 'pip install -q pip-audit' }
            // GHSA-rr9w-vmjp-9cg9: Pillow ImageMath, no fix yet and never called here (docs/security/accepted-risks.md)
            sh '/tmp/.local/bin/pip-audit -r backend/requirements.txt --ignore-vuln GHSA-rr9w-vmjp-9cg9'
          }
        }
        stage('npm dependencies') {
          agent { docker { image 'node:24-alpine'; reuseNode true; args '-e HOME=/tmp' } }
          steps { dir('frontend') { sh 'npm audit --omit=dev --audit-level=high' } }
        }
        stage('Secrets in repository') {
          agent { docker { image 'zricethezav/gitleaks:latest'; reuseNode true; args '--entrypoint= -e HOME=/tmp' } }
          steps { sh 'git config --global --add safe.directory "*" && gitleaks detect --source . --no-banner' }
        }
      }
    }

    stage('Docker images') {
      steps {
        retry(2) {
          sh '''
            docker build -f infrastructure/docker/backend.Dockerfile  -t terramind/backend:${IMAGE_TAG}  .
            docker build -f infrastructure/docker/frontend.Dockerfile -t terramind/frontend:${IMAGE_TAG} .
          '''
        }
      }
    }

    stage('Image scan (Trivy)') {
      steps {
        // Lists the high and critical vulnerabilities that have a fix, then fails on a critical one.
        retry(2) { sh 'docker pull -q aquasec/trivy:0.77.0' }
        sh '''
          for i in terramind/backend:${IMAGE_TAG} terramind/frontend:${IMAGE_TAG}; do
            docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache aquasec/trivy:0.77.0 \
              image --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --no-progress "$i"
            docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v trivy-cache:/root/.cache aquasec/trivy:0.77.0 \
              image --scanners vuln --severity CRITICAL --ignore-unfixed --exit-code 1 --no-progress --skip-db-update "$i"
          done
        '''
      }
    }

    stage('Kubernetes manifests') {
      steps {
        sh '''
          kubectl kustomize infrastructure/kubernetes/overlays/local > /dev/null
          kubectl kustomize infrastructure/kubernetes/overlays/kind  > /dev/null
          kubectl kustomize infrastructure/kubernetes/overlays/aws   > /dev/null
          kubectl kustomize infrastructure/kubernetes/overlays/aws-demo > /dev/null
        '''
      }
    }

    stage('Terraform: format & validate') {
      agent { docker { image 'hashicorp/terraform:1.13'; reuseNode true; args '--entrypoint= -e HOME=/tmp' } }
      steps {
        dir('infrastructure/terraform/aws') { // needs no AWS account: checks the code, creates nothing
          sh '''
            mkdir -p "$TF_PLUGIN_CACHE_DIR"
            terraform fmt -check -recursive
          '''
          retry(3) { sh 'terraform init -backend=false -input=false' }
          sh 'terraform validate'
        }
        dir('infrastructure/terraform/aws-demo') {
          sh 'terraform fmt -check -recursive'
          retry(3) { sh 'terraform init -backend=false -input=false' }
          sh 'terraform validate'
        }
      }
    }

    stage('Deploy to the local cluster') {
      when { allOf { expression { return env.LOCAL_CLUSTER == 'true' }; anyOf { branch 'main'; expression { return params.DEPLOY_LOCAL } } } }
      steps { sh 'sh infrastructure/devops/deploy.sh "$IMAGE_TAG"' }
    }

    stage('Terraform plan') {
      when { expression { return params.TERRAFORM_PLAN } }
      agent { docker { image 'hashicorp/terraform:1.13'; reuseNode true; args '--entrypoint=' } }
      steps {
        dir('infrastructure/terraform/aws') {
          sh '''
            terraform fmt -check -recursive
            terraform init -input=false -backend-config=backend.hcl
            terraform validate
            terraform plan -input=false -out=tfplan
          '''
          archiveArtifacts artifacts: 'tfplan', fingerprint: true
          // Apply is deliberately not automated: review the plan and apply by hand.
        }
      }
    }

    // The server is created by hand (aws-demo.sh up). Jenkins only publishes a release on it, with either
    //  - the key saved on this PC by "aws-demo.sh login-lab" (AWS Academy) or "login": the Docker volume terramind-aws,
    //    also used by the script. Nothing is stored in Jenkins. An AWS Academy key expires after a few hours.
    //  - or the key of the "terramind-demo-jenkins" user (own account), stored as the username/password credential "aws-demo".
    stage('Approve AWS demo') {
      when { allOf { branch 'main'; expression { return params.DEPLOY_AWS_DEMO } } }
      steps { timeout(time: 30, unit: 'MINUTES') { input message: "Deploy ${env.IMAGE_TAG} to the AWS demo server?", ok: 'Deploy' } }
    }

    stage('Deploy to the AWS demo server') {
      when { beforeAgent true; allOf { branch 'main'; expression { return params.DEPLOY_AWS_DEMO } } }
      agent { dockerfile { dir 'infrastructure/devops'; filename 'aws-tools.Dockerfile'; reuseNode true; args '-u root -e AWS_TOOLS=1 -e HOME=/root -v terramind-aws:/root -v /var/run/docker.sock:/var/run/docker.sock' } }
      steps {
        script {
          if (params.AWS_DEMO_KEY == 'jenkins-credential') {
            withCredentials([usernamePassword(credentialsId: 'aws-demo', usernameVariable: 'AWS_ACCESS_KEY_ID', passwordVariable: 'AWS_SECRET_ACCESS_KEY')]) {
              sh 'AWS_REGION=eu-north-1 sh infrastructure/devops/aws-demo.sh deploy "$IMAGE_TAG"'
            }
          } else {
            // the region saved with the key (us-east-1 in AWS Academy), not the EKS region of this file
            sh 'unset AWS_REGION; sh infrastructure/devops/aws-demo.sh deploy "$IMAGE_TAG"'
          }
        }
      }
    }

    stage('Approve staging deployment') {
      when { allOf { branch 'main'; expression { return params.DEPLOY_STAGING } } }
      steps {
        timeout(time: 30, unit: 'MINUTES') {
          input message: "Deploy ${env.IMAGE_TAG} to EKS staging?", ok: 'Deploy'
        }
      }
    }

    stage('Push to ECR') {
      when { allOf { branch 'main'; expression { return params.DEPLOY_STAGING } } }
      steps {
        script {
          env.AWS_ACCOUNT_ID = sh(returnStdout: true, script: 'aws sts get-caller-identity --query Account --output text').trim()
          env.REGISTRY = "${env.AWS_ACCOUNT_ID}.dkr.ecr.${env.AWS_REGION}.amazonaws.com"
        }
        sh '''
          aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "$REGISTRY"
          for svc in backend frontend; do
            docker tag terramind/$svc:${IMAGE_TAG} $REGISTRY/terramind/$svc:${IMAGE_TAG}
            docker push $REGISTRY/terramind/$svc:${IMAGE_TAG}
          done
        '''
      }
    }

    stage('Deploy to EKS staging') {
      when { allOf { branch 'main'; expression { return params.DEPLOY_STAGING } } }
      steps {
        withCredentials([string(credentialsId: 'terramind-efs-id', variable: 'EFS_ID')]) {
          sh '''
            aws eks update-kubeconfig --region "$AWS_REGION" --name "$CLUSTER_NAME"
            mkdir -p .release
            cat > .release/kustomization.yaml <<KUST
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources: [../infrastructure/kubernetes/overlays/aws]
images:
  - { name: terramind/backend,  newName: $REGISTRY/terramind/backend,  newTag: ${IMAGE_TAG} }
  - { name: terramind/frontend, newName: $REGISTRY/terramind/frontend, newTag: ${IMAGE_TAG} }
patches:
  - target: { kind: StorageClass, name: terramind-efs }
    patch: '[{"op": "replace", "path": "/parameters/fileSystemId", "value": "$EFS_ID"}]'
KUST
            kubectl -n terramind delete job migrate --ignore-not-found
            kubectl apply -k .release
            kubectl -n terramind wait --for=condition=complete job/migrate --timeout=600s
            kubectl -n terramind rollout status deployment/backend  --timeout=600s
            kubectl -n terramind rollout status deployment/worker   --timeout=600s
            kubectl -n terramind rollout status deployment/frontend --timeout=300s
          '''
        }
      }
    }
  }

  post {
    always {
      script { // the PC's disk is small: keep the images of this build and of the previous one only
        if (env.LOCAL_CLUSTER == 'true') sh 'sh infrastructure/devops/cleanup-images.sh "$IMAGE_TAG" || true'
      }
      cleanWs(deleteDirs: true, notFailBuild: true)
    }
  }
}
