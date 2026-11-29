#!/usr/bin/env bash
# Start the config in a throwaway Compose network and check behaviour. Run from the folder that holds nginx/ and test/.
# A bare "docker run nginx -t" is not used: it cannot see upstream names or rendered templates.
set -uo pipefail
root=${1:-.}
[[ -f "$root/nginx/nginx.conf" && -f "$root/test/compose.yml" ]] || { echo "usage: $0 <dir with nginx/ and test/>" >&2; exit 2; }
dc() { docker compose --progress quiet -f "$root/test/compose.yml" "$@"; }
failed=0
check() { if [[ "$2" == *"$3"* ]]; then echo "PASS $1"; else echo "FAIL $1: wanted '$3' in: ${2:0:300}" >&2; failed=1; fi; }
absent() { if grep -qi -- "$3" <<<"$2"; then echo "FAIL $1: found '$3'" >&2; failed=1; else echo "PASS $1"; fi; }
trap 'dc down --volumes --timeout 2 >/dev/null 2>&1' EXIT
mkdir -p "$root/test/certs"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 -subj /CN=app.test \
  -addext subjectAltName=DNS:app.test -keyout "$root/test/certs/privkey.pem" -out "$root/test/certs/fullchain.pem" 2>/dev/null ||
  { echo "openssl failed" >&2; exit 2; }
if ! dc up -d --wait --wait-timeout 60; then dc logs nginx >&2; echo "FAIL nginx did not become healthy" >&2; exit 1; fi
dc exec -T nginx nginx -t || { echo "FAIL nginx -t" >&2; exit 1; }
http=$(dc port nginx 80) https=$(dc port nginx 443)
hp=${http##*:} sp=${https##*:}
c() { curl -sS -m 10 --cacert "$root/test/certs/fullchain.pem" --resolve "app.test:${sp}:127.0.0.1" --resolve "app.test:${hp}:127.0.0.1" "$@"; }
code() { c -o /dev/null -w '%{http_code}' "$@"; }
S="https://app.test:${sp}"

check "HTTP redirects to HTTPS" "$(code "http://app.test:${hp}/x")" 308
for path in / /_next/static/a.js /api/v1/x /missing-404; do
  h=$(c -D - -o /dev/null "$S$path")
  check "HSTS on $path" "$h" "trict-transport-security: max-age=300"
  check "nosniff on $path" "$h" "nosniff"
done
h=$(c -D - -o /dev/null "$S/metrics")
check "/metrics hidden" "$h" " 404"
check "headers on error pages" "$h" "nosniff"
h=$(c -D - -o /dev/null "$S/_next/static/a.js")
check "static assets immutable" "$h" "immutable"
absent "one Cache-Control only" "$h" "no-store"
absent "no version in Server header" "$h" "server: nginx/"
check "liveness" "$(code "$S/health/live")" 200
check "readiness proxied" "$(code "$S/health/ready")" 200
b=$(c -H 'X-User-Id: evil' -H 'X-User-Roles: admin' -H 'X-Forwarded-For: 6.6.6.6' "$S/api/v1/x")
absent "identity headers stripped" "$b" "evil"
absent "client X-Forwarded-For replaced" "$b" "6.6.6.6"
check "request id forwarded" "$b" "x-request-id"
check "HTTP/2" "$(c -o /dev/null -w '%{http_version}' "$S/")" 2
check "websocket upgrade" "$(c --http1.1 -o /dev/null -w '%{http_code}' -m 3 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H "Sec-WebSocket-Key: $(printf 'the sample nonce' | base64)" "$S/api/v1/realtime/ws" 2>/dev/null)" 101
check "unknown host refused" "$(curl -sk -m 5 -o /dev/null -w '%{http_code}:%{exitcode}' "https://127.0.0.1:${sp}/")" "000:"
codes=""
for _ in $(seq 1 12); do codes+="$(code "$S/api/v1/auth/login") "; done
check "auth rate limit" "$codes" 429
codes=""
for _ in $(seq 1 6); do codes+="$(code "$S/api/v1/auth/me") $(code "$S/api/v1/auth/refresh") "; done
absent "session calls are not held to the login limit" "$codes" 429
check "realtime goes to its own service" "$(sleep 2; c "$S/api/v1/realtime/events")" '"served-by":"3005"'
check "TLS 1.1 refused" "$(c --tls-max 1.1 -o /dev/null -w '%{http_code}' "$S/" 2>/dev/null)" 000
# Upstream gets a new address: NGINX must follow it without a reload.
holder='alpine:3.20@sha256:d9e853e87e55526f6b2917df91a2115c36dd7c696a35be12163d44e6e2a4b6bc'
net=$(dc ps --format '{{.Name}}' stub); netname=nginx-config-test_default
docker run -d --rm --name nginx-config-test-hold --network "$netname" "$holder" sleep 30 >/dev/null
old=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$netname\").IPAddress}}" "$net")
docker network disconnect "$netname" "$net"
docker run -d --rm --name nginx-config-test-hold2 --network "$netname" "$holder" sleep 30 >/dev/null
docker network connect --alias api --alias web --alias realtime "$netname" "$net"
new=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$netname\").IPAddress}}" "$net")
sleep 14
if [[ "$old" == "$new" ]]; then echo "FAIL address did not change; DNS check proves nothing" >&2; failed=1
else check "follows upstream address $old -> $new" "$(code "$S/")" 200; fi
docker rm -f nginx-config-test-hold nginx-config-test-hold2 >/dev/null 2>&1
((failed == 0))
