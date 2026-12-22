#!/bin/sh
# Tests the Terraform state of the AWS demo against a simulated AWS (Moto, in a container): no AWS account, no cost.
#   - the state bucket is created, versioned, and holds the state after an apply
#   - a lock held by someone else stops Terraform
#   - down removes the resources, then the state bucket
# Run from the repository root: sh infrastructure/devops/test-aws-state.sh
set -eu
R=$(cd "$(dirname "$0")/../.." && pwd)
export MSYS_NO_PATHCONV=1
NET=terramind-moto
docker network create "$NET" >/dev/null 2>&1 || true
docker rm -f terramind-moto >/dev/null 2>&1 || true
docker run -d --rm --name terramind-moto --network "$NET" motoserver/moto:5.2.7 >/dev/null
trap 'docker rm -f terramind-moto >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1 || true' EXIT
docker image inspect terramind/aws-tools:local >/dev/null 2>&1 ||
  docker build -t terramind/aws-tools:local - < "$R/infrastructure/devops/aws-tools.Dockerfile"

# a copy of the configuration, so that nothing in the working tree changes
docker run --rm -i --network "$NET" -v "$(cd "$R" && (pwd -W 2>/dev/null || pwd)):/src:ro" \
  -e AWS_TOOLS=1 -e AWS_ENDPOINT_URL=http://terramind-moto:5000 -e AWS_ACCESS_KEY_ID=test -e AWS_SECRET_ACCESS_KEY=test \
  -e AWS_REGION=eu-west-3 -e 'TF_VAR_allowed_cidrs=["203.0.113.10/32"]' -e TF_IN_AUTOMATION=1 \
  terramind/aws-tools:local sh -eu -s <<'TEST'
mkdir -p /repo/infrastructure/devops /repo/infrastructure/terraform/aws-demo
cp /src/infrastructure/devops/aws-demo.sh /repo/infrastructure/devops/
cp /src/infrastructure/terraform/aws-demo/*.tf /src/infrastructure/terraform/aws-demo/*.tftpl /repo/infrastructure/terraform/aws-demo/
rm -f /repo/infrastructure/terraform/aws-demo/terraform.tfstate*
cd /repo
until aws s3api list-buckets >/dev/null 2>&1; do sleep 1; done
B=terramind-tfstate-123456789012-eu-west-3
K=aws-demo/terraform.tfstate
ok() { echo "PASS: $1"; }
ko() { echo "FAIL: $1"; exit 1; }
export TF_DATA_DIR=/root/terraform # as in aws-demo.sh
TF="terraform -chdir=/repo/infrastructure/terraform/aws-demo"

sh infrastructure/devops/aws-demo.sh plan >/tmp/plan.log 2>&1 || { tail -30 /tmp/plan.log; ko "plan"; }
grep -q "Plan:" /tmp/plan.log && ok "plan runs with the state in S3 ($(sed 's/\x1b\[[0-9;]*m//g' /tmp/plan.log | grep -o 'Plan: [0-9]* to add'))"
[ "$(aws s3api get-bucket-versioning --bucket $B --query Status --output text)" = Enabled ] && ok "state bucket made and versioned"

# a small part of the demo for real (the registry), so that the state holds something
$TF apply -input=false -auto-approve -target=aws_ecr_repository.app >/tmp/apply.log 2>&1 || { tail -20 /tmp/apply.log; ko "apply"; }
aws s3api head-object --bucket $B --key $K >/dev/null && ok "state written to s3://$B/$K"
$TF state list | grep -q aws_ecr_repository.app && ok "state read back from S3: $($TF state list | wc -l) resources"
aws s3api head-object --bucket $B --key $K.tflock >/dev/null 2>&1 && ko "lock left after apply" || ok "lock released after apply"

# a state left on the PC by the former version of the script is copied into the bucket, then renamed
L=/repo/infrastructure/terraform/aws-demo/terraform.tfstate
$TF state pull > $L
aws s3api delete-object --bucket $B --key $K >/dev/null
rm -f $TF_DATA_DIR/terraform.tfstate # the former version had no backend settings
sh infrastructure/devops/aws-demo.sh plan >/tmp/migrate.log 2>&1 || { tail -20 /tmp/migrate.log; ko "plan after the copy"; }
[ ! -e $L ] && [ -e $L.copied-to-s3 ] && $TF state list | grep -q aws_ecr_repository.app &&
  ok "local state copied to S3 and renamed ($(sed 's/\x1b\[[0-9;]*m//g' /tmp/migrate.log | grep -o 'Plan: [0-9]* to add'))" || ko "state copy"

# someone else holds the lock: Terraform must refuse to start
printf '{"ID":"00000000-test","Operation":"OperationTypeApply","Who":"someone@else","Version":"1.13.5","Created":"2026-12-22T00:00:00Z","Path":"%s/%s"}' $B $K > /tmp/lock.json
aws s3api put-object --bucket $B --key $K.tflock --body /tmp/lock.json >/dev/null
if $TF plan -input=false -lock-timeout=0s >/tmp/locked.log 2>&1; then ko "plan ran although the state was locked"; fi
grep -q "Error acquiring the state lock" /tmp/locked.log && ok "a second change is refused while the state is locked ($(grep -o 'Who: *[^ ]*' /tmp/locked.log | head -1))"
aws s3api delete-object --bucket $B --key $K.tflock >/dev/null

# down asks "yes": typed here
echo yes | sh infrastructure/devops/aws-demo.sh down >/tmp/down.log 2>&1 || { tail -20 /tmp/down.log; ko "down"; }
grep -q "Destroy complete" /tmp/down.log && ok "down destroyed the resources"
aws s3api head-bucket --bucket $B >/dev/null 2>&1 && ko "state bucket still there after down" || ok "state bucket removed by down"
echo "All checks passed"
TEST
