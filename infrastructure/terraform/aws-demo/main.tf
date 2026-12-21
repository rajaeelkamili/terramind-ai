data "aws_caller_identity" "current" {}

data "aws_vpc" "default" {
  default = true
}

data "aws_ec2_instance_type_offerings" "zones" {
  location_type = "availability-zone"
  filter {
    name   = "instance-type"
    values = [var.instance_type]
  }
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
  filter {
    name   = "default-for-az"
    values = ["true"]
  }
  filter {
    name   = "availability-zone"
    values = data.aws_ec2_instance_type_offerings.zones.locations
  }
}

data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

locals {
  name       = "terramind-demo"
  account_id = data.aws_caller_identity.current.account_id
  academy    = var.existing_instance_profile != ""
  bucket     = "${local.name}-${local.account_id}"
  bucket_arn = "arn:aws:s3:::${local.bucket}"
}

# --- Docker images -----------------------------------------------------------------------------------------------
resource "aws_ecr_repository" "app" {
  for_each             = toset(["backend", "frontend"])
  name                 = "${local.name}/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true # a demo must be easy to remove completely
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "app" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 3 images: storage uses credits"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
      action       = { type = "expire" }
    }]
  })
}

# An AWS Academy lab does not let Terraform read every bucket setting: there, aws-demo.sh makes and removes the bucket.
# --- Releases (Kubernetes manifests) and data, read by the server --------------------------------------------------
resource "aws_s3_bucket" "releases" {
  count         = local.academy ? 0 : 1
  bucket        = local.bucket
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "releases" {
  count                   = local.academy ? 0 : 1
  bucket                  = aws_s3_bucket.releases[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "releases" {
  count  = local.academy ? 0 : 1
  bucket = aws_s3_bucket.releases[0].id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# --- Server: no SSH, commands go through AWS Systems Manager -------------------------------------------------------
resource "aws_iam_role" "server" {
  count = local.academy ? 0 : 1
  name  = "${local.name}-server"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ec2.amazonaws.com" } }]
  })
}

resource "aws_iam_role_policy_attachment" "server_ssm" {
  count      = local.academy ? 0 : 1
  role       = aws_iam_role.server[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "server" {
  count = local.academy ? 0 : 1
  name  = "read-releases"
  role  = aws_iam_role.server[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
        Resource = [for r in aws_ecr_repository.app : r.arn]
      },
      { Effect = "Allow", Action = ["s3:GetObject"], Resource = "${local.bucket_arn}/*" },
    ]
  })
}

resource "aws_iam_instance_profile" "server" {
  count = local.academy ? 0 : 1
  name  = "${local.name}-server"
  role  = aws_iam_role.server[0].name
}

resource "aws_security_group" "server" {
  name        = "${local.name}-server"
  description = "The site, for the allowed addresses only"
  vpc_id      = data.aws_vpc.default.id
  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = var.allowed_cidrs
  }
  ingress {
    description = "Grafana, read-only"
    from_port   = 3000
    to_port     = 3000
    protocol    = "tcp"
    cidr_blocks = var.allowed_cidrs
  }
  egress {
    description = "Image and package downloads, AWS APIs"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "server" {
  ami                                  = data.aws_ssm_parameter.al2023.value
  instance_type                        = var.instance_type
  subnet_id                            = sort(data.aws_subnets.default.ids)[0]
  vpc_security_group_ids               = [aws_security_group.server.id]
  iam_instance_profile                 = local.academy ? var.existing_instance_profile : aws_iam_instance_profile.server[0].name
  associate_public_ip_address          = true
  instance_initiated_shutdown_behavior = "stop" # the automatic stop keeps the disk
  user_data_replace_on_change          = true
  user_data = templatefile("${path.module}/user-data.sh.tftpl", {
    k3s_version     = var.k3s_version
    auto_stop_hours = var.auto_stop_hours
  })

  metadata_options {
    http_tokens                 = "required" # IMDSv2 only
    http_put_response_hop_limit = 1          # containers cannot borrow the server's AWS permissions
  }

  root_block_device {
    volume_size = 30
    volume_type = "gp3"
    encrypted   = true
  }

  tags = { Name = local.name }

  lifecycle {
    ignore_changes = [ami]
  }
}

# --- Jenkins: may publish a release, nothing else -------------------------------------------------------------------
# No key is created here (it would end up in the Terraform state). Create it in the AWS console when you need it.
resource "aws_iam_user" "jenkins" {
  count         = local.academy ? 0 : 1
  name          = "${local.name}-jenkins"
  force_destroy = true
}

resource "aws_iam_user_policy" "jenkins" {
  count = local.academy ? 0 : 1
  name  = "publish-release"
  user  = aws_iam_user.jenkins[0].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken", "ec2:DescribeInstances", "ssm:DescribeInstanceInformation", "ssm:GetCommandInvocation"], Resource = "*" },
      {
        Effect = "Allow"
        Action = ["ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload",
        "ecr:PutImage", "ecr:BatchGetImage", "ecr:DescribeImages"]
        Resource = [for r in aws_ecr_repository.app : r.arn]
      },
      { Effect = "Allow", Action = ["s3:PutObject"], Resource = "${local.bucket_arn}/releases/*" },
      {
        Effect = "Allow"
        Action = ["ssm:SendCommand"]
        Resource = [
          aws_instance.server.arn,
          "arn:aws:ssm:${var.region}::document/AWS-RunShellScript",
        ]
      },
    ]
  })
}

# --- Spending alert -------------------------------------------------------------------------------------------------
resource "aws_budgets_budget" "demo" {
  count        = var.alert_email == "" ? 0 : 1
  name         = local.name
  budget_type  = "COST"
  limit_amount = tostring(var.budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_types {
    include_credit = false # count what is used, even when credits pay for it
  }
  dynamic "notification" {
    for_each = [50, 80]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}
