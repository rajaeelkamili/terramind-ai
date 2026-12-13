# Jenkins controller on EC2, in a private subnet, with no inbound rules at all.
# Reach the UI with SSM port forwarding:
#   aws ssm start-session --target <instance-id> --document-name AWS-StartPortForwardingSession \
#     --parameters portNumber=8080,localPortNumber=8080
# Its instance role can push to the two ECR repositories and deploy to the "terramind" namespace only.

data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

data "aws_iam_policy_document" "ec2_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "jenkins" {
  count              = var.create_jenkins ? 1 : 0
  name_prefix        = "${local.name}-jenkins-"
  assume_role_policy = data.aws_iam_policy_document.ec2_trust.json
}

resource "aws_iam_role_policy_attachment" "jenkins_ssm" {
  count      = var.create_jenkins ? 1 : 0
  role       = aws_iam_role.jenkins[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "jenkins_deploy" {
  count = var.create_jenkins ? 1 : 0
  role  = aws_iam_role.jenkins[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      {
        Effect = "Allow"
        Action = ["ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload",
        "ecr:PutImage", "ecr:BatchGetImage", "ecr:DescribeImages"]
        Resource = [for r in aws_ecr_repository.app : r.arn]
      },
      { Effect = "Allow", Action = ["eks:DescribeCluster"], Resource = module.eks.cluster_arn },
    ]
  })
}

resource "aws_iam_instance_profile" "jenkins" {
  count       = var.create_jenkins ? 1 : 0
  name_prefix = "${local.name}-jenkins-"
  role        = aws_iam_role.jenkins[0].name
}

resource "aws_security_group" "jenkins" {
  count       = var.create_jenkins ? 1 : 0
  name_prefix = "${local.name}-jenkins-"
  description = "Jenkins: no inbound access; outbound for Git, ECR, EKS, package mirrors"
  vpc_id      = module.vpc.vpc_id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "jenkins" {
  count                  = var.create_jenkins ? 1 : 0
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.jenkins_instance_type
  subnet_id              = module.vpc.private_subnets[0]
  vpc_security_group_ids = [aws_security_group.jenkins[0].id]
  iam_instance_profile   = aws_iam_instance_profile.jenkins[0].name
  user_data              = file("${path.module}/jenkins-user-data.sh")

  metadata_options {
    http_tokens = "required" # IMDSv2 only
  }

  root_block_device {
    volume_size = 60
    volume_type = "gp3"
    encrypted   = true
  }

  tags = { Name = "${local.name}-jenkins" }

  lifecycle {
    ignore_changes = [ami]
  }
}
