#!/bin/sh
# Writes random admin passwords for the local Jenkins and SonarQube to infrastructure/devops/.env (git-ignored), and the
# GitHub address that Jenkins builds from (the "origin" remote of this clone). Running it again only adds missing keys.
set -eu
cd "$(dirname "$0")"
rnd() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20; }
umask 077
if [ ! -f .env ]; then
  # SonarQube wants a lower-case letter, a capital, a digit and a symbol
  printf 'JENKINS_ADMIN_PASSWORD=%s\nSONAR_ADMIN_PASSWORD=%s-aZ9\n' "$(rnd)" "$(rnd)" > .env
  echo "Passwords written to infrastructure/devops/.env (user: admin for both)"
fi
if ! grep -q '^TERRAMIND_REPO_URL=' .env; then
  # https address without any user name or token in it; a public repository needs no credential
  URL=$(git remote get-url origin 2>/dev/null | sed -e 's#^git@github.com:#https://github.com/#' -e 's#//[^/@]*@#//#' || true)
  case "$URL" in
    https://*) echo "TERRAMIND_REPO_URL=$URL" >> .env; echo "Jenkins will build from $URL" ;;
    *) echo "No https 'origin' remote: Jenkins builds from the local repository (file:///repo)" ;;
  esac
fi
