#!/bin/sh
# The small AWS demo, from the PC (Git Bash) or from Jenkins. Guide: docs/devops/aws-demo.md
#   login    store your AWS key (you type it; it stays in a Docker volume on this PC)
#   login-lab  the same for an AWS Academy lab: paste the block of "AWS Details > AWS CLI"
#   check    who am I, and is the account ready?
#   plan     show what would be created, create nothing
#   up       create the server, registry and bucket (asks for confirmation)
#   deploy   [image tag] publish a release; default: the newest terramind/backend image of this PC
#   data     send data/ and artifacts/ to the server
#   jenkins  create a Jenkins server on AWS and send it main; run again to send newer commits (AWS Academy only)
#   jenkins-password  show the password of that Jenkins (user: admin)
#   status   address of the site, state of the server and of the cluster
#   stop | start   pause or restart the server (a stopped server only costs its disk)
#   down     delete everything on AWS (asks for confirmation)
set -eu
R=$(cd "$(dirname "$0")/../.." && pwd)
CMD=${1:-help}
[ $# -gt 0 ] && shift

# Outside the tools container: start it and run the same command inside
if [ -z "${AWS_TOOLS:-}" ]; then
  case "$CMD" in login | login-lab | check | plan | up | deploy | data | jenkins | jenkins-password | status | stop | start | down) ;; *) sed -n '2,14p' "$0"; exit 0 ;; esac
  export MSYS_NO_PATHCONV=1
  docker image inspect terramind/aws-tools:local >/dev/null 2>&1 ||
    docker build -t terramind/aws-tools:local - < "$R/infrastructure/devops/aws-tools.Dockerfile"
  # shellcheck disable=SC2046
  exec docker run --rm -i $([ -t 0 ] && echo -t) -e AWS_TOOLS=1 -e TF_VAR_allowed_cidrs -e AWS_REGION -e TF_STATE_BUCKET \
    -v "$(cd "$R" && (pwd -W 2>/dev/null || pwd)):/repo" -v terramind-aws:/root -v /var/run/docker.sock:/var/run/docker.sock \
    -w /repo terramind/aws-tools:local sh infrastructure/devops/aws-demo.sh "$CMD" "$@"
fi

NAME=terramind-demo
# the region typed at login, unless AWS_REGION is set
[ -n "${AWS_REGION:-}" ] || AWS_REGION=$(aws configure get region 2>/dev/null) || AWS_REGION=eu-north-1
export AWS_REGION TF_VAR_region="$AWS_REGION" AWS_PAGER="" TF_DATA_DIR=/root/terraform
TF="terraform -chdir=$R/infrastructure/terraform/aws-demo"

server() { # id and state of the server $1
  aws ec2 describe-instances --filters "Name=tag:Name,Values=$1" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
    --query 'Reservations[0].Instances[0].[InstanceId,State.Name,PublicIpAddress]' --output text
}
set_server() { # $1: name of the server, the site by default
  # shellcheck disable=SC2046
  set -- $(server "${1:-$NAME}")
  ID=${1:-None} STATE=${2:-None} IP=${3:-None}
  [ "$ID" != None ] || { echo "No server on AWS yet: run 'aws-demo.sh up' first" >&2; exit 1; }
}
need_running() { set_server "${1:-$NAME}"; [ "$STATE" = running ] || { echo "The server is $STATE: run 'aws-demo.sh start' first" >&2; exit 1; }; }

remote() { # run a command on the server and show its output. $1: time limit in seconds, $2: command without quotes
  echo "On the server: $2"
  n=0 # a new or restarted server needs a minute or two before it accepts commands
  until aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$ID" --query 'InstanceInformationList[0].PingStatus' --output text | grep -qx Online; do
    n=$((n + 1))
    [ "$n" -lt 40 ] || { echo "The server does not answer (Systems Manager)" >&2; exit 1; }
    sleep 10
  done
  cid=$(aws ssm send-command --instance-ids "$ID" --document-name AWS-RunShellScript --query Command.CommandId --output text \
    --parameters "{\"commands\":[\"$2\"],\"executionTimeout\":[\"$1\"]}")
  n=0
  while :; do
    sleep 5
    n=$((n + 5))
    st=$(aws ssm get-command-invocation --command-id "$cid" --instance-id "$ID" --query Status --output text 2>/dev/null || echo Pending)
    case "$st" in Pending | InProgress | Delayed) [ "$n" -lt "$(($1 + 120))" ] || { echo "No answer from the server" >&2; exit 1; } ;; *) break ;; esac
  done
  aws ssm get-command-invocation --command-id "$cid" --instance-id "$ID" --query '[StandardOutputContent,StandardErrorContent]' --output text
  [ "$st" = Success ] || { echo "Server command: $st" >&2; exit 1; }
}
state_bucket() { # private, versioned bucket of the Terraform state, made once per account and region
  aws s3api head-bucket --bucket "$STATE_BUCKET" >/dev/null 2>&1 && return
  echo "Creating the bucket of the Terraform state: $STATE_BUCKET"
  if [ "$AWS_REGION" = us-east-1 ]; then
    aws s3api create-bucket --bucket "$STATE_BUCKET" >/dev/null
  else
    aws s3api create-bucket --bucket "$STATE_BUCKET" --create-bucket-configuration "LocationConstraint=$AWS_REGION" >/dev/null
  fi
  # new buckets already block public access and encrypt; versions keep every former state
  aws s3api put-bucket-versioning --bucket "$STATE_BUCKET" --versioning-configuration Status=Enabled ||
    echo "WARNING: versioning could not be turned on: only the last state is kept" >&2
}
tf_init() {
  state_bucket
  set -- -backend-config="bucket=$STATE_BUCKET" -backend-config="key=aws-demo/terraform.tfstate" \
    -backend-config="region=$AWS_REGION" -backend-config=use_lockfile=true -backend-config=encrypt=true
  # tests against a simulated AWS (AWS_ENDPOINT_URL, see test-aws-state.sh)
  [ -z "${AWS_ENDPOINT_URL:-}" ] || set -- "$@" -backend-config=use_path_style=true
  local_state=$R/infrastructure/terraform/aws-demo/terraform.tfstate
  if [ -s "$local_state" ]; then # state of a former version of this script, kept on the PC: copied into the bucket once
    $TF init -input=false -migrate-state -force-copy "$@"
    mv "$local_state" "$local_state.copied-to-s3" && echo "State copied to s3://$STATE_BUCKET; the local copy is renamed"
  fi
  n=0
  until $TF init -input=false -reconfigure "$@" >/tmp/init.log 2>&1; do n=$((n + 1)); [ "$n" -lt 4 ] || { cat /tmp/init.log; exit 1; }; sleep 5; done
  # the site is only open to this connection, unless terraform.tfvars says otherwise
  if [ -z "${TF_VAR_allowed_cidrs:-}" ]; then
    # shellcheck disable=SC2089,SC2090
    TF_VAR_allowed_cidrs="[\"$(curl -fsS4 https://checkip.amazonaws.com)/32\"]"
    # shellcheck disable=SC2090
    export TF_VAR_allowed_cidrs
  fi
  # once made, the Jenkins server stays in the plan until "down"
  if [ "$CMD" = jenkins ] || $TF state list 2>/dev/null | grep -q '^aws_instance.jenkins'; then export TF_VAR_jenkins=true; fi
}
case "$CMD" in
login*) ;;
*)
  ACC=$(aws sts get-caller-identity --query Account --output text) || {
    echo "Not connected to AWS: run 'aws-demo.sh login' (or 'login-lab') first. A lab key expires after a few hours." >&2
    exit 1
  }
  # AWS Academy: no IAM resource may be created, the lab provides the server's role
  case "$(aws sts get-caller-identity --query Arn --output text)" in
  *assumed-role/voclabs/*) export TF_VAR_existing_instance_profile=LabInstanceProfile TF_VAR_instance_type=t3.small ;;
  esac
  STATE_BUCKET=${TF_STATE_BUCKET:-terramind-tfstate-$ACC-$AWS_REGION}
  ;;
esac

case "$CMD" in
login)
  echo "Type the key of your own IAM user, never the root account. Region: $AWS_REGION"
  aws configure
  ;;
login-lab)
  echo "In the lab: Start Lab, then AWS Details > AWS CLI > Show. Paste the whole block here (nothing is displayed), then press Enter."
  key="" secret="" token=""
  [ ! -t 0 ] || stty -echo
  while [ -z "$token" ] && IFS= read -r line; do
    line=$(printf '%s' "$line" | tr -d '\r ')
    case "$line" in
    aws_access_key_id=*) key=${line#*=} ;;
    aws_secret_access_key=*) secret=${line#*=} ;;
    aws_session_token=*) token=${line#*=} ;;
    esac
  done
  [ ! -t 0 ] || stty echo
  [ -n "$key" ] && [ -n "$secret" ] && [ -n "$token" ] || { echo "The 3 lines were not found: nothing saved" >&2; exit 1; }
  mkdir -p /root/.aws
  umask 077
  printf '[default]\naws_access_key_id=%s\naws_secret_access_key=%s\naws_session_token=%s\n' "$key" "$secret" "$token" > /root/.aws/credentials
  aws configure set region us-east-1
  aws sts get-caller-identity --query Arn --output text
  ;;
check)
  echo "Account $ACC, region $AWS_REGION"
  aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'length(Vpcs)' --output text | sed 's/^1$/Default network: ok/; s/^0$/Default network: MISSING/'
  aws ec2 describe-instance-types --filters Name=free-tier-eligible,Values=true --query 'sort(InstanceTypes[].InstanceType)' --output text | sed 's/^/Free-tier eligible servers: /'
  # the full architecture (../terraform/aws) needs EKS: a lab that refuses even to list clusters cannot run it
  if n=$(aws eks list-clusters --query 'length(clusters)' --output text 2>/dev/null); then
    echo "Amazon EKS: readable ($n cluster(s)); creating one may still be refused"
  else
    echo "Amazon EKS: refused in this account"
  fi
  ;;
plan) tf_init; $TF plan -input=false ;;
up)
  tf_init
  if [ -n "${TF_VAR_existing_instance_profile:-}" ]; then # new buckets are private and encrypted by default
    aws s3api head-bucket --bucket "$NAME-$ACC" >/dev/null 2>&1 || aws s3 mb "s3://$NAME-$ACC"
  fi
  $TF apply
  echo "Kubernetes needs about 3 minutes to install. Then: aws-demo.sh deploy"
  ;;
deploy)
  TAG=${1:-$(docker images terramind/backend --format '{{.Tag}}' | grep -E '^[0-9a-f]{12}$' | head -1)}
  [ -n "$TAG" ] || { echo "No terramind/backend image: run the Jenkins pipeline first" >&2; exit 1; }
  case "$TAG" in *[!A-Za-z0-9._-]*) echo "Invalid tag" >&2; exit 1 ;; esac
  need_running
  REG=$ACC.dkr.ecr.$AWS_REGION.amazonaws.com
  aws ecr get-login-password | docker login --username AWS --password-stdin "$REG" >/dev/null
  for svc in backend frontend; do
    if aws ecr describe-images --repository-name "$NAME/$svc" --image-ids "imageTag=$TAG" >/dev/null 2>&1; then
      echo "$svc:$TAG is already on AWS"
    else
      echo "Sending $svc:$TAG (the first time can take a while)"
      docker tag "terramind/$svc:$TAG" "$REG/$NAME/$svc:$TAG"
      docker push -q "$REG/$NAME/$svc:$TAG"
      docker rmi "$REG/$NAME/$svc:$TAG" >/dev/null # only the extra name: the local image stays
    fi
  done
  # Alert e-mails: the Alertmanager configuration of .env, if any, goes to the private bucket; the server reads it, then deletes it
  if conf=$(sh "$R/infrastructure/devops/alert-email.sh" print) && [ -n "$conf" ]; then
    printf '%s\n' "$conf" | aws s3 cp --only-show-errors --sse AES256 - "s3://$NAME-$ACC/secrets/alertmanager.yml"
  fi
  tar czf - -C "$R" infrastructure/kubernetes infrastructure/monitoring infrastructure/devops/aws-server.sh | aws s3 cp --only-show-errors - "s3://$NAME-$ACC/releases/$TAG.tar.gz"
  remote 1800 "set -e; export HOME=/root PATH=/usr/local/bin:\$PATH; timeout 600 sh -c 'until [ -e /var/lib/terramind-ready ]; do sleep 5; done'; rm -rf /opt/terramind; mkdir -p /opt/terramind; aws s3 cp --only-show-errors s3://$NAME-$ACC/releases/$TAG.tar.gz - | tar xzf - -C /opt/terramind; sh /opt/terramind/infrastructure/devops/aws-server.sh deploy $TAG $REG $NAME-$ACC"
  echo "Site: http://$IP    Grafana: http://$IP:3000"
  ;;
jenkins)
  [ -n "${TF_VAR_existing_instance_profile:-}" ] || { echo "Only for an AWS Academy lab" >&2; exit 1; }
  set_server # the site must exist first
  command -v git >/dev/null || apk add --no-cache -q git # the tools image may be older than this command
  git config --global --replace-all safe.directory "$R"
  git -C "$R" cat-file -e main:infrastructure/devops/aws-jenkins.sh || { echo "main does not contain aws-jenkins.sh yet: merge it first" >&2; exit 1; }
  tf_init
  $TF apply
  need_running "$NAME-jenkins"
  git -C "$R" bundle create -q /tmp/main.bundle refs/heads/main
  aws s3 cp --only-show-errors /tmp/main.bundle "s3://$NAME-$ACC/jenkins/main.bundle"
  git -C "$R" show main:infrastructure/devops/aws-jenkins.sh | aws s3 cp --only-show-errors - "s3://$NAME-$ACC/jenkins/aws-jenkins.sh"
  remote 1800 "set -e; export HOME=/root; aws s3 cp --only-show-errors s3://$NAME-$ACC/jenkins/aws-jenkins.sh /root/aws-jenkins.sh; sh /root/aws-jenkins.sh install $NAME-$ACC $AWS_REGION"
  echo "Jenkins: https://$IP:8443  (user admin, password: aws-demo.sh jenkins-password)"
  echo "The browser warns about the certificate, because this server made it itself."
  ;;
jenkins-password)
  need_running "$NAME-jenkins"
  remote 60 "sh /root/aws-jenkins.sh password"
  ;;
data)
  need_running
  (cd "$R" && tar czf - --exclude='*.db' --exclude='*.db-*' data/* artifacts/*) | aws s3 cp --only-show-errors - "s3://$NAME-$ACC/data/data.tar.gz"
  remote 900 "export HOME=/root PATH=/usr/local/bin:\$PATH; sh /opt/terramind/infrastructure/devops/aws-server.sh data $NAME-$ACC"
  ;;
status)
  set_server
  echo "Server $ID: $STATE"
  [ "$STATE" = running ] || exit 0
  echo "Site: http://$IP    Grafana: http://$IP:3000"
  remote 60 "export PATH=/usr/local/bin:\$PATH; sh /opt/terramind/infrastructure/devops/aws-server.sh status"
  ;;
stop)
  set_server
  aws ec2 stop-instances --instance-ids "$ID" --query 'StoppingInstances[0].CurrentState.Name' --output text
  ;;
start)
  set_server
  aws ec2 start-instances --instance-ids "$ID" --query 'StartingInstances[0].CurrentState.Name' --output text
  aws ec2 wait instance-running --instance-ids "$ID"
  set_server
  echo "The address has changed. Site, in about 2 minutes: http://$IP"
  echo "If your own connection has changed too, run 'aws-demo.sh up' to allow it."
  ;;
down)
  tf_init
  $TF destroy
  if [ -n "${TF_VAR_existing_instance_profile:-}" ] && aws s3api head-bucket --bucket "$NAME-$ACC" >/dev/null 2>&1; then
    aws s3 rb --force "s3://$NAME-$ACC" >/dev/null && echo "Bucket removed"
  fi
  # nothing is left in the state: its bucket goes too, with every version
  if [ -z "$($TF state list 2>/dev/null)" ]; then
    while :; do
      v=$(aws s3api list-object-versions --bucket "$STATE_BUCKET" --max-items 500 --output json \
        --query '{Objects: [Versions, DeleteMarkers][][].{Key: Key, VersionId: VersionId}, Quiet: `true`}')
      case "$v" in *'"Key"'*) aws s3api delete-objects --bucket "$STATE_BUCKET" --delete "$v" >/dev/null ;; *) break ;; esac
    done
    aws s3api delete-bucket --bucket "$STATE_BUCKET" && echo "Bucket of the Terraform state removed"
  fi
  ;;
*) sed -n '2,14p' "$0"; exit 2 ;;
esac
