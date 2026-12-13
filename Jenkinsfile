// TerraMind AI — Jenkins pipeline (controller on AWS EC2, see infrastructure/terraform/aws/jenkins.tf).
// Every build: lint, tests, SonarQube, security scans, Docker images.
// Push to ECR and deploy to EKS staging happen only on main, when DEPLOY_STAGING is ticked AND a person approves.
// AWS access comes from the EC2 instance role — no AWS keys are stored in Jenkins.

pipeline {
  agent any

  parameters {
    booleanParam(name: 'DEPLOY_STAGING', defaultValue: false, description: 'Push images to ECR and deploy to EKS staging (main only, asks for approval)')
    booleanParam(name: 'TERRAFORM_PLAN', defaultValue: false, description: 'Run terraform plan (never apply) for infrastructure/terraform/aws')
  }

  environment {
    AWS_REGION   = 'eu-west-3'
    CLUSTER_NAME = 'terramind-staging'
    IMAGE_TAG    = "${env.GIT_COMMIT ? env.GIT_COMMIT.take(12) : env.BUILD_NUMBER}"
  }

  options {
    timestamps()
    timeout(time: 60, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '30'))
    disableConcurrentBuilds()
  }

  stages {
    stage('Backend: lint & tests') {
      agent { docker { image 'python:3.12-slim'; reuseNode true; args '-e HOME=/tmp' } }
      steps {
        sh '''
          python -m venv /tmp/venv && . /tmp/venv/bin/activate
          pip install -q -r backend/requirements.txt -r backend/requirements-dev.txt
          ruff check .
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
          sh 'npm ci && npm run lint && npx tsc -b && npx vitest run && npm run build'
        }
      }
    }

    stage('SonarQube') {
      // Needs a SonarQube server named "sonarqube" in Manage Jenkins → System, with its token stored there.
      when { expression { return env.SONAR_ENABLED == 'true' } }
      steps {
        script {
          def scanner = tool 'sonar-scanner'
          withSonarQubeEnv('sonarqube') { sh "${scanner}/bin/sonar-scanner" }
        }
        timeout(time: 10, unit: 'MINUTES') { waitForQualityGate abortPipeline: true }
      }
    }

    stage('Security scans') {
      parallel {
        stage('Python dependencies') {
          agent { docker { image 'python:3.12-slim'; reuseNode true; args '-e HOME=/tmp' } }
          steps { sh 'pip install -q pip-audit && pip-audit -r backend/requirements.txt' }
        }
        stage('npm dependencies') {
          agent { docker { image 'node:24-alpine'; reuseNode true; args '-e HOME=/tmp' } }
          steps { dir('frontend') { sh 'npm audit --omit=dev --audit-level=high' } }
        }
        stage('Secrets in repository') {
          steps { sh 'docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest detect --source /repo --no-banner' }
        }
      }
    }

    stage('Docker images') {
      steps {
        sh '''
          docker build -f infrastructure/docker/backend.Dockerfile  -t terramind/backend:${IMAGE_TAG}  .
          docker build -f infrastructure/docker/frontend.Dockerfile -t terramind/frontend:${IMAGE_TAG} .
        '''
      }
    }

    stage('Kubernetes manifests') {
      steps {
        sh '''
          kubectl kustomize infrastructure/kubernetes/overlays/local > /dev/null
          kubectl kustomize infrastructure/kubernetes/overlays/aws   > /dev/null
        '''
      }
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
    always { cleanWs(deleteDirs: true, notFailBuild: true) }
  }
}
