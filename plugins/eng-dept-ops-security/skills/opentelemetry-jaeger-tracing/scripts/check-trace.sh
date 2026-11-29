#!/usr/bin/env bash
# usage: check-trace.sh <service-url> <jaeger-url> <service-name> [service-name...]
# Sends one request with a fresh W3C trace id, then polls Jaeger until a span from EVERY named
# service is in that trace. The URL must be traced (health and metrics routes are not).
set -euo pipefail
(($# >= 3)) || { echo "usage: $0 <service-url> <jaeger-url> <service-name>..." >&2; exit 2; }
url="$1" jaeger="${2%/}"; shift 2
hex() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
id="$(hex 16)"
code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' -H "traceparent: 00-${id}-$(hex 8)-01" "$url")"
[[ "$code" =~ ^[23] ]] || { echo "FAIL: $url returned $code" >&2; exit 1; }
deadline=$((SECONDS + ${TRACE_TIMEOUT_SECONDS:-40}))
seen=""
while ((SECONDS < deadline)); do
  # /api/v3 is Jaeger's stable query API. 404 until the trace is flushed and stored.
  body="$(curl -fsS --max-time 5 "$jaeger/api/v3/traces/$id" 2>/dev/null || true)"
  seen="$(jq -r '[.. | objects | select(has("resource")) | .resource.attributes[]? | select(.key == "service.name") | .value.stringValue] | unique | .[]' <<<"${body:-null}" 2>/dev/null || true)"
  missing=0
  for s in "$@"; do grep -qxF -- "$s" <<<"$seen" || missing=1; done
  if ((missing == 0)); then echo "OK: trace $id has spans from: $*"; exit 0; fi
  sleep 1
done
echo "FAIL: trace $id; wanted: $*; found: ${seen//$'\n'/ }" >&2
exit 1
