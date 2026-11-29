#!/usr/bin/env bash
# Deploy one image by digest on the server. Copy to infra/vps/deploy.sh. Run in the folder with docker-compose.prod.yml.
#   DEPLOY_APPROVED=<digest> ./deploy.sh ghcr.io/org/service@sha256:...
#   DEPLOY_APPROVED=rollback ./deploy.sh --rollback
# One container is replaced, so there is a short gap; the edge retries requests for 30 s. Database migrations are not
# run here and a rollback does not undo them (see database-migration-safety).
set -euo pipefail
cd "$(dirname "$0")"
dc() { docker compose --progress quiet -f docker-compose.prod.yml --env-file stack.env --env-file "$1" "${@:2}"; }
stack=$(sed -n 's/^STACK_NAME=//p' stack.env 2>/dev/null || true)
[[ -f stack.env ]] || { echo "missing stack.env" >&2; exit 2; }
[[ "$stack" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo "set STACK_NAME in stack.env (docker compose ls shows the name of an existing stack)" >&2; exit 2; }
unset COMPOSE_PROJECT_NAME
exec 9>.deploy.lock
flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

start() { dc "$1" up -d --wait --wait-timeout "${TIMEOUT:-120}" --remove-orphans; }
if [[ "${1:-}" == --rollback ]]; then
  [[ "${DEPLOY_APPROVED:-}" == rollback ]] || { echo "refusing: set DEPLOY_APPROVED=rollback after the user agreed" >&2; exit 1; }
  [[ -s release.previous.env ]] || { echo "no previous release" >&2; exit 1; }
  cp release.previous.env release.next.env
else
  ref=${1:-}
  [[ "$ref" =~ ^[^@]+@sha256:[0-9a-f]{64}$ ]] || { echo "usage: $0 <registry/service@sha256:...> | --rollback" >&2; exit 2; }
  [[ "${DEPLOY_APPROVED:-}" == "${ref#*@}" ]] || { echo "refusing: set DEPLOY_APPROVED=${ref#*@} after the user agreed" >&2; exit 1; }
  echo "IMAGE=$ref" >release.next.env
fi
dc release.next.env config --quiet
dc release.next.env pull --quiet app
if start release.next.env; then
  [[ ! -s release.env ]] || cp release.env release.previous.env
  mv release.next.env release.env
  echo "deployed $(sed 's/^IMAGE=//' release.env)"
  exit 0
fi
echo "FAIL new release is not healthy; last log lines:" >&2
dc release.next.env logs --tail 20 app >&2 || true
rm -f release.next.env
if [[ -s release.env ]]; then
  if start release.env; then echo "restored $(sed 's/^IMAGE=//' release.env)" >&2; else echo "RESTORE FAILED: service is down" >&2; fi
else
  echo "no earlier release to restore" >&2
fi
exit 1
