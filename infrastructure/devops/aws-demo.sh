#!/bin/sh
# The small AWS demo, from the PC (Git Bash) or from Jenkins. Guide: docs/devops/aws-demo.md
#   login    store your AWS key (you type it; it stays in a Docker volume on this PC)
#   check    who am I, and is the account ready?
#   plan     show what would be created, create nothing
#   up       create the server, registry and bucket (asks for confirmation)
#   deploy   [image tag] publish a release; default: the newest terramind/backend image of this PC
#   data     send data/ and artifacts/ to the server
#   status   address of the site, state of the server and of the cluster
#   stop | start   pause or restart the server (a stopped server only costs its disk)
#   down     delete everything on AWS (asks for confirmation)
set -eu
R=$(cd "$(dirname "$0")/../.." && pwd)
CMD=${1:-help}
[ $# -gt 0 ] && shift

# Outside the tools container: start it and run the same command inside
if [ -z "${AWS_TOOLS:-}" ]; then
  case "$CMD" in login | check | plan | up | deploy | data | status | stop | start | down) ;; *) sed -n '2,11p' "$0"; exit 0 ;; esac
  export MSYS_NO_PATHCONV=1
  docker image inspect terramind/aws-tools:local >/dev/null 2>&1 ||
    docker build -t terramind/aws-tools:local - < "$R/infrastructure/devops/aws-tools.Dockerfile"
  # shellcheck disable=SC2046
  exec docker run --rm -i $([ -t 0 ] && echo -t) -e AWS_TOOLS=1 -e TF_VAR_allowed_cidrs -e "AWS_REGION=${AWS_REGION:-eu-west-3}" \
    -v "$(cd "$R" && (pwd -W 2>/dev/null || pwd)):/repo" -v terramind-aws:/root -v /var/run/docker.sock:/var/run/docker.sock \
    -w /repo terramind/aws-tools:local sh infrastructure/devops/aws-demo.sh "$CMD" "$@"
fi

NAME=terramind-demo
export AWS_REGION="${AWS_REGION:-eu-west-3}" AWS_PAGER="" TF_DATA_DIR=/root/terraform
TF="terraform -chdir=$R/infrastructure/terraform/aws-demo"

server() { # id and state of the server
  aws ec2 describe-instances --filters "Name=tag:Name,Values=$NAME" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
    --query 'Reservations[0].Instances[0].[InstanceId,State.Name,PublicIpAddress]' --output text
}
set_server() {
  # shellcheck disable=SC2046
  set -- $(server)
  ID=${1:-None} STATE=${2:-None} IP=${3:-None}
  [ "$ID" != None ] || { echo "No server on AWS yet: run 'aws-demo.sh up' first" >&2; exit 1; }
}
need_running() { set_server; [ "$STATE" = running ] || { echo "The server is $STATE: run 'aws-demo.sh start' first" >&2; exit 1; }; }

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
tf_init() {
  n=0
  until $TF init -input=false >/tmp/init.log 2>&1; do n=$((n + 1)); [ "$n" -lt 4 ] || { cat /tmp/init.log; exit 1; }; sleep 5; done
  # the site is only open to this connection, unless terraform.tfvars says otherwise
  if [ -z "${TF_VAR_allowed_cidrs:-}" ]; then
    # shellcheck disable=SC2089,SC2090
    TF_VAR_allowed_cidrs="[\"$(curl -fsS4 https://checkip.amazonaws.com)/32\"]"
    # shellcheck disable=SC2090
    export TF_VAR_allowed_cidrs
  fi
}
[ "$CMD" = login ] || ACC=$(aws sts get-caller-identity --query Account --output text) || {
  echo "Not connected to AWS: run 'aws-demo.sh login' first" >&2
  exit 1
}

case "$CMD" in
login)
  echo "Type the key of your own IAM user, never the root account. Region: $AWS_REGION"
  aws configure
  ;;
check)
  echo "Account $ACC, region $AWS_REGION"
  aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'length(Vpcs)' --output text | sed 's/^1$/Default network: ok/; s/^0$/Default network: MISSING/'
  aws ec2 describe-instance-types --filters Name=free-tier-eligible,Values=true --query 'sort(InstanceTypes[].InstanceType)' --output text | sed 's/^/Free-tier eligible servers: /'
  ;;
plan) tf_init; $TF plan -input=false ;;
up)
  tf_init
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
  tar czf - -C "$R" infrastructure/kubernetes infrastructure/devops/aws-server.sh | aws s3 cp --only-show-errors - "s3://$NAME-$ACC/releases/$TAG.tar.gz"
  remote 1800 "set -e; export HOME=/root PATH=/usr/local/bin:\$PATH; timeout 600 sh -c 'until [ -e /var/lib/terramind-ready ]; do sleep 5; done'; rm -rf /opt/terramind; mkdir -p /opt/terramind; aws s3 cp --only-show-errors s3://$NAME-$ACC/releases/$TAG.tar.gz - | tar xzf - -C /opt/terramind; sh /opt/terramind/infrastructure/devops/aws-server.sh deploy $TAG $REG"
  echo "Site: http://$IP"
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
  echo "Site: http://$IP"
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
  ;;
*) sed -n '2,11p' "$0"; exit 2 ;;
esac
