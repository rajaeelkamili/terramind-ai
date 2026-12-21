# Terraform, AWS CLI and Docker client for aws-demo.sh: nothing to install on the PC, and the same tools in Jenkins.
FROM hashicorp/terraform:1.13
RUN apk add --no-cache aws-cli docker-cli curl git
ENTRYPOINT []
CMD ["sh"]
