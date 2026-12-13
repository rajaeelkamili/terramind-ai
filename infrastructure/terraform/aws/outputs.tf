output "region" {
  value = var.region
}

output "cluster_name" {
  value = module.eks.cluster_name
}

output "kubeconfig_command" {
  value = "aws eks update-kubeconfig --region ${var.region} --name ${module.eks.cluster_name}"
}

output "ecr_repositories" {
  value = { for k, r in aws_ecr_repository.app : k => r.repository_url }
}

output "artifacts_bucket" {
  value = aws_s3_bucket.artifacts.bucket
}

output "efs_file_system_id" {
  value = aws_efs_file_system.data.id
}

output "db_endpoint" {
  value = aws_db_instance.postgres.address
}

output "db_master_secret_arn" {
  description = "Secrets Manager secret holding the generated database password."
  value       = aws_db_instance.postgres.master_user_secret[0].secret_arn
}

output "jenkins_instance_id" {
  value = var.create_jenkins ? aws_instance.jenkins[0].id : null
}
