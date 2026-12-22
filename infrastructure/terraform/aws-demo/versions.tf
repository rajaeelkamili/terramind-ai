# Small real deployment for an AWS Free plan account: one EC2 server running Kubernetes (k3s), ECR and S3.
# The full target architecture (EKS, RDS, EFS...) is in ../aws. The two are independent.
# State: in a private, versioned S3 bucket of the account, with a lock file next to it, so that the PC and Jenkins share
# one state and cannot change it at the same time. aws-demo.sh creates the bucket and fills in the backend settings.
terraform {
  required_version = ">= 1.11" # use_lockfile
  backend "s3" {}
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project   = "terramind-ai"
      Stack     = local.name
      ManagedBy = "terraform"
    }
  }
}
