# Small real deployment for an AWS Free plan account: one EC2 server running Kubernetes (k3s), ECR and S3.
# The full target architecture (EKS, RDS, EFS...) is in ../aws. The two are independent.
# State stays on the PC (terraform.tfstate, git-ignored): it holds no password and no key.
terraform {
  required_version = ">= 1.9"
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
