# --- Optional: Jenkins on its own server (aws-demo.sh jenkins), AWS Academy only -------------------------------------
# It publishes main with the role of the server: no AWS key is copied anywhere. The interface is HTTPS (self-signed
# certificate), for the allowed addresses only. Installation: infrastructure/devops/aws-jenkins.sh.
variable "jenkins" {
  description = "Create the Jenkins server."
  type        = bool
  default     = false
}

resource "aws_security_group" "jenkins" {
  count       = var.jenkins ? 1 : 0
  name        = "${local.name}-jenkins"
  description = "Jenkins, for the allowed addresses only"
  vpc_id      = data.aws_vpc.default.id
  ingress {
    description = "Jenkins over HTTPS"
    from_port   = 8443
    to_port     = 8443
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

resource "aws_instance" "jenkins" {
  count                                = var.jenkins ? 1 : 0
  ami                                  = data.aws_ssm_parameter.al2023.value
  instance_type                        = var.instance_type
  subnet_id                            = sort(data.aws_subnets.default.ids)[0]
  vpc_security_group_ids               = [aws_security_group.jenkins[0].id]
  iam_instance_profile                 = var.existing_instance_profile
  associate_public_ip_address          = true
  instance_initiated_shutdown_behavior = "stop"
  user_data_replace_on_change          = true
  user_data                            = <<-SH
    #!/bin/bash
    # stops by itself after ${var.auto_stop_hours} h, like the other server
    systemd-run --on-active=${var.auto_stop_hours}h /usr/sbin/shutdown -h now
  SH

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2 # the AWS tools run in a container, which needs the role of the server
  }

  root_block_device {
    volume_size = 30
    volume_type = "gp3"
    encrypted   = true
  }

  tags = { Name = "${local.name}-jenkins" }

  lifecycle {
    ignore_changes = [ami]
    precondition {
      condition     = local.academy
      error_message = "The Jenkins server uses the role of an AWS Academy lab (existing_instance_profile)."
    }
  }
}
