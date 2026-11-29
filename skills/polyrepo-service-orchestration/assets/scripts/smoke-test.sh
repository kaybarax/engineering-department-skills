#!/usr/bin/env bash
# Checks a deployed stack. Non-zero on the first problem. Needs docker compose, curl, jq.
# RELEASE_FILE   release env file that is running (default .deploy/current.env)
# SMOKE_BASE_URL default https://$API_DOMAIN from .env
set -euo pipefail
cd "$(dirname "$0")/.."

release="${RELEASE_FILE:-.deploy/current.env}"
base="${SMOKE_BASE_URL:-https://$(sed -n 's/^API_DOMAIN=//p' .env)}"
fail() { echo "SMOKE FAIL: $*" >&2; exit 1; }

containers="$(docker compose --env-file .env --env-file "${release}" \
  -f compose.base.yml -f compose.prod.yml ps --all --format json | jq -s 'flatten')"
[[ "$(jq length <<<"${containers}")" -gt 0 ]] || fail "no containers found"

# An image without HEALTHCHECK has an empty health state: that is a failure, not a pass.
bad="$(jq -r '.[] | select(.State != "running" or .Health != "healthy") | "\(.Service)=\(.State)/\(.Health)"' <<<"${containers}")"
[[ -z "${bad}" ]] || fail "not healthy: ${bad}"

open="$(jq -r '.[] | .Service as $s | .Publishers[]? | select(.PublishedPort > 0)
  | select($s != "edge" or (.PublishedPort | IN(80, 443) | not)) | "\($s):\(.PublishedPort)"' <<<"${containers}")"
[[ -z "${open}" ]] || fail "unexpected published ports: ${open}"

status() { curl --silent --output /dev/null --write-out '%{http_code}' --max-time 5 "$1" || true; }

code=000
for _ in 1 2 3 4 5 6; do
  code="$(status "${base}/health/ready")"
  [[ "${code}" == 200 ]] && break
  sleep 5
done
[[ "${code}" == 200 ]] || fail "${base}/health/ready returned ${code}"

code="$(status "${base}/metrics")"
[[ "${code}" == 404 || "${code}" == 403 || "${code}" == 401 ]] || fail "/metrics is public (HTTP ${code})"
echo "SMOKE OK ${base}"
