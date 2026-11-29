#!/usr/bin/env bash
# usage: dast-baseline.sh <target-url>
# Passive ZAP baseline scan (spider + passive rules, no attacks). Refuses a host that is not in
# DAST_ALLOWED_HOSTS (comma-separated, exact names). Report: ${DAST_REPORT_DIR:-dast-report}/zap.json
# Exit: 0 clean, 1 FAIL-level alerts, 2 warnings only (accept with DAST_ALLOW_WARN=1), 3+ scan error.
set -euo pipefail
target="${1:?target url}"
host="$(sed -nE 's#^https?://([^/:@?#]+)(:[0-9]+)?([/?#].*)?$#\1#p' <<<"$target")"
[[ -n "$host" ]] || { echo "FAIL: not a plain http(s) URL" >&2; exit 64; }
[[ ",${DAST_ALLOWED_HOSTS:-}," == *",$host,"* ]] || { echo "FAIL: $host is not in DAST_ALLOWED_HOSTS" >&2; exit 64; }
: "${ZAP_IMAGE:?set ZAP_IMAGE to ghcr.io/zaproxy/zaproxy@sha256:...}"
[[ "$ZAP_IMAGE" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "FAIL: ZAP_IMAGE needs a digest" >&2; exit 64; }
dir="${DAST_REPORT_DIR:-dast-report}"
mkdir -p "$dir"
name="dast-$$"
args=(zap-baseline.py -t "$target" -J zap.json -r zap.html -m "${DAST_SPIDER_MINUTES:-2}")
rules="${DAST_RULES:-.zap/rules.tsv}"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
if [[ -f "$rules" ]]; then args+=(-c rules.tsv); fi
# Copy instead of bind-mounting: works with remote Docker hosts and needs no world-writable folder.
docker create --name "$name" --network "${DAST_DOCKER_NETWORK:-bridge}" --add-host host.docker.internal:host-gateway \
  --entrypoint sh "$ZAP_IMAGE" -c 'mkdir -p /zap/wrk && if [ -f /tmp/rules.tsv ]; then cp /tmp/rules.tsv /zap/wrk/; fi && exec "$@"' sh "${args[@]}" >/dev/null
if [[ -f "$rules" ]]; then docker cp -q "$rules" "$name:/tmp/rules.tsv"; fi
code=0
docker start -a "$name" || code=$?
docker cp -q "$name:/zap/wrk/zap.json" "$dir/" || { echo "FAIL: no report" >&2; exit 3; }
docker cp -q "$name:/zap/wrk/zap.html" "$dir/" || true
# A scan that reached nothing is not a pass.
jq -e '[.site[]?] | length > 0' "$dir/zap.json" >/dev/null || { echo "FAIL: ZAP reached no site" >&2; exit 3; }
if ((code == 2)) && [[ "${DAST_ALLOW_WARN:-0}" == 1 ]]; then code=0; fi
exit "$code"
