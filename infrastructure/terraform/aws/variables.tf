variable "region" {
  description = "AWS region (eu-west-3 Paris is closest to Morocco among EU regions)."
  type        = string
  default     = "eu-west-3"
}

variable "environment" {
  description = "Environment name, used in resource names."
  type        = string
  default     = "staging"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "kubernetes_version" {
  type    = string
  default = "1.34"
}

variable "node_instance_types" {
  type    = list(string)
  default = ["t3.large"]
}

variable "node_min" {
  type    = number
  default = 2
}

variable "node_max" {
  type    = number
  default = 4
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 50
}

variable "create_jenkins" {
  description = "Create the Jenkins controller on EC2 (reachable through SSM port forwarding only)."
  type        = bool
  default     = true
}

variable "jenkins_instance_type" {
  type    = string
  default = "t3.large"
}

variable "cluster_admin_arns" {
  description = "IAM principal ARNs given cluster-admin on EKS (for example your SSO admin role)."
  type        = list(string)
  default     = []
}
