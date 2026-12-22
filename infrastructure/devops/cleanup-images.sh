#!/bin/sh
# Keeps the TerraMind images of this build and of the newest other build, removes the older ones, and caps the build
# cache at 3 GB. The PC's disk is small: without this, every build adds about 2.5 GB. Called by the Jenkinsfile:
#   cleanup-images.sh <image tag of this build>
# The cluster pulls from the registry, so removing an image from Docker here never stops a running pod.
set -u
CURRENT=$1
KEEP=${KEEP_IMAGES:-2}
for repo in terramind/backend terramind/frontend localhost:5001/terramind/backend localhost:5001/terramind/frontend; do
  docker images "$repo" --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | cut -d'|' -f2 |
    grep -vx -e "$CURRENT" -e local -e '<none>' | tail -n +"$KEEP" |
    while read -r tag; do docker rmi "$repo:$tag" >/dev/null 2>&1 && echo "removed $repo:$tag"; done
done
docker image prune -f >/dev/null 2>&1 || true
docker builder prune -f --max-used-space 3GB >/dev/null 2>&1 || true
echo "Docker disk use now:"; docker system df --format '{{.Type}}: {{.Size}}' 2>/dev/null || true
