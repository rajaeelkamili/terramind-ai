terraform {
  required_version = ">= 1.11" # use_lockfile
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
  # Remote state: copy backend.hcl.example to backend.hcl, fill it in, then
  #   terraform init -backend-config=backend.hcl
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = "terramind-ai"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
