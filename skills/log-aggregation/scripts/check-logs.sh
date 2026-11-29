#!/usr/bin/env bash
# usage: check-logs.sh <loki-url> <service-label> <marker> [forbidden-text]
# Polls Loki for a log line containing <marker> in the last hour. Fails if it never arrives, or if
# any line of the service contains [forbidden-text] (a canary that redaction must remove).
set -euo pipefail
(($# >= 3)) || { echo "usage: $0 <loki-url> <service> <marker> [forbidden-text]" >&2; exit 2; }
url="${1%/}" svc="$2" marker="$3" forbidden="${4:-}"
query() {
  curl -fsS --max-time 10 -G "$url/loki/api/v1/query_range" --data-urlencode "limit=5" \
    --data-urlencode "start=$(($(date +%s) - 3600))000000000" \
    --data-urlencode "query={service=\"$svc\"} |= \`$1\`" | jq '[.data.result[].values[]] | length'
}
deadline=$((SECONDS + ${LOG_TIMEOUT_SECONDS:-60}))
n=0
while ((SECONDS < deadline)); do
  n="$(query "$marker" || echo 0)"
  if ((n > 0)); then break; fi
  sleep 2
done
((n > 0)) || { echo "FAIL: '$marker' from service '$svc' did not reach Loki" >&2; exit 1; }
if [[ -n "$forbidden" ]]; then
  bad="$(query "$forbidden")"
  ((bad == 0)) || { echo "FAIL: forbidden text reached Loki" >&2; exit 1; }
fi
echo "OK: $svc logs arrive${forbidden:+, canary removed}"
