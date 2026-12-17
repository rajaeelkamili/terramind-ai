output "instance_id" {
  value = aws_instance.server.id
}

output "registry" {
  value = split("/", aws_ecr_repository.app["backend"].repository_url)[0]
}

output "bucket" {
  value = aws_s3_bucket.releases.bucket
}
