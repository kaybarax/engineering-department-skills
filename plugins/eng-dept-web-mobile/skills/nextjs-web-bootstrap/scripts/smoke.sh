#!/usr/bin/env bash
# Start the built standalone server against a stub gateway, check it, and stop it again.
# When the login module is mounted in this app (src/app/api/v1/auth/*/route.ts), it is checked instead of the forwarding.
#   smoke.sh [project-dir] [port] [protected-path]        run after `next build`
set -euo pipefail
project=$(cd "${1:-.}" && pwd)
port=${2:-3999}
stub_port=$((port + 1))
# Default: the first entry of PROTECTED in src/proxy.ts.
protected=${3:-$(sed -nE "s/^const PROTECTED = \['([^']+)'.*/\1/p" "$project/src/proxy.ts")}
if [[ -z "$protected" ]]; then echo "pass a protected path as the third argument" >&2; exit 2; fi
tmp=$(mktemp -d)
pids=()
cleanup() {
  for pid in "${pids[@]:-}"; do [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true; done
  rm -rf "$tmp"
}
trap cleanup EXIT

server="$project/.next/standalone/server.js"
if [[ ! -f "$server" ]]; then echo "missing $server: set output: 'standalone' and build" >&2; exit 2; fi
for p in "$port" "$stub_port" "$((port + 2))"; do
  if curl -s -o /dev/null -m 1 "http://127.0.0.1:$p/"; then echo "port $p is in use" >&2; exit 2; fi
done

mounted=no
if [[ -n "$(find "$project/src/app/api/v1/auth" -name route.ts 2>/dev/null)" ]]; then mounted=yes; fi

cat >"$tmp/gateway.mjs" <<'JS'
import { createServer } from 'node:http';
const port = Number(process.argv[2]);
const issuer = `http://127.0.0.1:${port}/idp`;
createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/idp/.well-known/openid-configuration')
    return res.end(JSON.stringify({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'] }));
  res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers }));
}).listen(port, '127.0.0.1');
JS
node "$tmp/gateway.mjs" "$stub_port" & gateway=$!; pids+=("$gateway")
base="http://127.0.0.1:$port"
issuer="http://127.0.0.1:$stub_port/idp"
random() { node -p 'require("node:crypto").randomBytes(32).toString("base64url")'; }
start() { # start <port> [NAME=value...]
  local at=$1 pid
  shift
  env -u NODE_ENV -u REDIS_URL -u AUTH_REDIRECT_URI -u AUTH_SESSION_KEY_FILE -u AUTH_CLIENT_SECRET_FILE -u AUTH_AUTHORIZATION_PARAMS -u AUTH_SCOPE -u AUTH_CLIENT_AUTH_METHOD \
    AUTH_COOKIE_NAME=smoke_session TRUSTED_PROXY_HOPS=1 PORT="$at" HOSTNAME=127.0.0.1 APP_ENV=test API_BASE_URL="http://127.0.0.1:$stub_port" \
    CORS_ALLOWED_ORIGINS="https://allowed.example" PUBLIC_BASE_URL="http://127.0.0.1:$at" AUTH_ISSUER="$issuer" AUTH_AUDIENCE=api AUTH_JWKS_URL="$issuer/jwks" \
    AUTH_CLIENT_ID=smoke AUTH_CLIENT_SECRET="$(random)" AUTH_SESSION_KEY="$(random)" "$@" node "$server" >"$tmp/server-$at.log" 2>&1 &
  pid=$!
  pids+=("$pid")
  for _ in $(seq 1 60); do
    if curl -fs -o /dev/null -m 2 "http://127.0.0.1:$at/health/live"; then return; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  echo "server did not start" >&2
  cat "$tmp/server-$at.log" >&2
  exit 1
}
start "$port"

failed=0
expect() { # expect <name> <wanted> <actual>
  if [[ "$2" == "$3" ]]; then echo "PASS $1"; else echo "FAIL $1: wanted $2, got $3" >&2; failed=1; fi
}
code() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$@"; }
expect "live" 200 "$(code "$base/health/live")"
expect "ready with gateway" 200 "$(code "$base/health/ready")"
expect "signed-out user is redirected" 307 "$(code "$base$protected")"
body=$(curl -s -H 'x-user-id: attacker' -H 'cookie: smoke_session=abc' -H 'x-forwarded-for: 6.6.6.6, 9.9.9.9' -H 'x-request-id: short' "$base/api/v1/items?q=1")
expect "gateway url" "/api/v1/items?q=1" "$(node -p 'JSON.parse(process.argv[1]).url' "$body")"
expect "token moved to header" "Bearer abc" "$(node -p 'JSON.parse(process.argv[1]).headers.authorization' "$body")"
expect "identity header dropped" undefined "$(node -p 'JSON.parse(process.argv[1]).headers["x-user-id"]' "$body")"
expect "cookie not forwarded" undefined "$(node -p 'JSON.parse(process.argv[1]).headers.cookie' "$body")"
expect "address from the trusted proxy only" 9.9.9.9 "$(node -p 'JSON.parse(process.argv[1]).headers["x-forwarded-for"]' "$body")"
expect "malformed request id replaced" 36 "$(node -p 'JSON.parse(process.argv[1]).headers["x-request-id"].length' "$body")"
expect "other cookie name is not a session" 307 "$(code -H 'cookie: access_token=abc' "$base$protected")"
expect "configured cookie name passes the early check" no "$([[ "$(curl -s -o /dev/null -m 10 -w '%{redirect_url}' -H 'cookie: smoke_session=abc' "$base$protected")" == *next=* ]] && echo yes || echo no)"
if [[ "$mounted" == yes ]]; then
  expect "auth is part of readiness" true "$(curl -s "$base/health/ready" | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).checks.auth')"
  expect "login goes to the provider" "$issuer/authorize" "$(curl -s -o /dev/null -m 10 -w '%{redirect_url}' "$base/api/v1/auth/login" | sed 's/?.*//')"
  expect "signed-out /me answered here" 401 "$(code "$base/api/v1/auth/me")"
  expect "refresh without a session" 401 "$(code -X POST -H 'sec-fetch-site: same-origin' -H 'origin: https://allowed.example' "$base/api/v1/auth/refresh")"
  start "$((port + 2))" AUTH_SESSION_KEY=
  expect "not ready without auth configuration" 503 "$(code "http://127.0.0.1:$((port + 2))/health/ready")"
else
  auth=$(curl -s -X POST -H 'sec-fetch-site: same-origin' -H 'origin: https://allowed.example' -H 'cookie: auth_session=s' "$base/api/v1/auth/refresh")
  expect "auth call keeps its cookie" "auth_session=s" "$(node -p 'JSON.parse(process.argv[1]).headers.cookie' "$auth")"
  expect "auth call keeps its origin" "https://allowed.example" "$(node -p 'JSON.parse(process.argv[1]).headers.origin' "$auth")"
fi
expect "cross-site logout rejected" 403 "$(code -X POST -H 'sec-fetch-site: cross-site' -H 'origin: https://evil.example' -H 'cookie: auth_session=s' "$base/api/v1/auth/logout")"
expect "login page" 200 "$(code "$base/login")"
expect "encoded traversal rejected" 400 "$(code --path-as-is "$base/api/v1/..%2f..%2fadmin")"
expect "POST without origin rejected" 403 "$(code -X POST "$base/api/v1/items")"
expect "cross-site POST rejected" 403 "$(code -X POST -H 'sec-fetch-site: cross-site' "$base/api/v1/items")"
expect "same-origin POST allowed" 200 "$(code -X POST -H 'sec-fetch-site: same-origin' -H 'content-type: application/json' -d '{}' "$base/api/v1/items")"
kill "$gateway"; wait "$gateway" 2>/dev/null || true
expect "not ready without gateway" 503 "$(code "$base/health/ready")"
expect "still live without gateway" 200 "$(code "$base/health/live")"
expect "gateway down gives 502" 502 "$(code "$base/api/v1/items")"
((failed == 0))
