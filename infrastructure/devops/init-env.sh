#!/bin/sh
# Writes random admin passwords for the local Jenkins and SonarQube to infrastructure/devops/.env (git-ignored).
set -eu
cd "$(dirname "$0")"
[ -f .env ] && { echo ".env already exists: nothing changed"; exit 0; }
rnd() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20; }
umask 077
# SonarQube wants a lower-case letter, a capital, a digit and a symbol
printf 'JENKINS_ADMIN_PASSWORD=%s\nSONAR_ADMIN_PASSWORD=%s-aZ9\n' "$(rnd)" "$(rnd)" > .env
echo "Passwords written to infrastructure/devops/.env (user: admin for both)"
