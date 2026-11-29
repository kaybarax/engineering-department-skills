#!/usr/bin/env bash
# Check a built SPA image: routing, caching, headers, configuration, bundle. Starts containers on this machine only. Needs Docker, curl, Node.
#   smoke.sh <image> <free local port> [api origin, default https://api.example.test]
# SMOKE_NAME names the container (default spa-smoke-<pid>).
set -euo pipefail
if (($# < 2)); then echo "usage: $0 <image> <free local port> [api origin]" >&2; exit 2; fi
image=$1 port=$2 api=${3:-https://api.example.test}
name="${SMOKE_NAME:-spa-smoke-$$}"
base="http://127.0.0.1:${port}"
tmp=$(mktemp -d)
owned=()
cleanup() {
  for c in "${owned[@]:-}"; do [[ -n "$c" ]] && docker rm -f "$c" >/dev/null 2>&1 || true; done
  rm -rf "$tmp"
}
trap cleanup EXIT
failed=0
expect() { # expect <name> <wanted> <actual>
  if [[ "$2" == "$3" ]]; then echo "PASS $1"; else echo "FAIL $1: wanted '$2', got '$3'" >&2; failed=1; fi
}
code() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$@"; }
header() { curl -s -o /dev/null -m 10 -D - "$2" | tr -d "\r" | awk -v name="$1:" 'tolower($1) == name { sub(/^[^ ]* /, ""); print }'; }
yes_if() { if "$@" >/dev/null 2>&1; then echo yes; else echo no; fi; }
run() { docker run --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges "$@"; }

user=$(docker image inspect -f '{{.Config.User}}' "$image")
case "${user%%:*}" in "" | 0 | root) user="root ($user)" ;; *) user=non-root ;; esac
expect "image user" non-root "$user"

run -d --name "$name" -e PORT=5173 -e APP_ENV=test -e API_BASE_URL="$api" -p "127.0.0.1:${port}:5173" "$image" >/dev/null
owned+=("$name")
live=000
for _ in $(seq 1 60); do
  live=$(code "$base/health/live" || true)
  [[ "$live" == 200 ]] && break
  [[ "$(docker inspect -f '{{.State.Running}}' "$name")" == true ]] || break
  sleep 0.5
done
if [[ "$live" != 200 ]]; then
  echo "FAIL container did not start" >&2
  docker logs --tail 20 "$name" >&2
  exit 1
fi

expect "live" 200 "$(code "$base/health/live")"
expect "ready" 200 "$(code "$base/health/ready")"
expect "process is not root" yes "$(uid=$(docker exec "$name" id -u); if ((uid > 0)); then echo yes; else echo no; fi)"

expect "deep link" 200 "$(code "$base/deep/link?a=b")"
expect "deep link is the app shell" yes "$(curl -s -m 10 "$base/deep/link" >"$tmp/shell.html"; yes_if grep -q '<script type="module"' "$tmp/shell.html")"
expect "shell is not cached" no-cache "$(header cache-control "$base/deep/link")"
expect "missing asset" 404 "$(code "$base/assets/missing-ABCDEFGH.js")"
expect "missing asset is not cached" "" "$(header cache-control "$base/assets/missing-ABCDEFGH.js")"
expect "missing file outside assets" 404 "$(code "$base/missing.js")"
expect "API path is not a page" 404 "$(code "$base/api/v1/auth/me")"
asset=$(grep -oE '/assets/[^"]+\.js' "$tmp/shell.html" | head -1 || true)
expect "hashed asset" 200 "$(code "$base${asset:-/no-asset-found.js}")"
expect "hashed asset is cached" "public, max-age=31536000, immutable" "$(header cache-control "$base$asset")"

expect "injected configuration" "{\"appEnv\":\"test\",\"apiBaseUrl\":\"$api\"}" "$(curl -s -m 10 "$base/app-config.json")"
expect "configuration is not cached" no-store "$(header cache-control "$base/app-config.json")"

for path in /deep/link /assets/missing-ABCDEFGH.js /app-config.json; do
  csp=$(header content-security-policy "$base$path")
  script=$(tr ';' '\n' <<<"$csp" | sed -n 's/^ *script-src //p')
  # Hashes of inline scripts are allowed (pre-rendered pages need them), nothing else.
  expect "CSP on $path: script-src" "'self'" "$(sed -E "s# 'sha256-[A-Za-z0-9+/=]+'##g" <<<"$script")"
done
expect "CSP allows the API" "'self' $api" "$(tr ';' '\n' <<<"$csp" | sed -n 's/^ *connect-src //p')"
expect "CSP forbids framing" "'none'" "$(tr ';' '\n' <<<"$csp" | sed -n 's/^ *frame-ancestors //p')"
docker cp -q "$name:/srv/app" "$tmp/html"
expect "pages contain nothing the CSP blocks" "" "$(CSP=$csp node - "$tmp/html" <<'JS'
const { createHash } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const root = process.argv[2];
for (const file of readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(`${root}/${file}`, 'utf8');
  for (const [, attributes, code] of html.matchAll(/<script([^>]*)>([^]*?)<\/script>/gi)) {
    if (/\ssrc=/.test(attributes)) continue;
    const hash = `'sha256-${createHash('sha256').update(code).digest('base64')}'`;
    if (!process.env.CSP.includes(hash)) console.log(`${file}: inline script ${hash}`);
  }
  if (/<style|\s(on[a-z]+|style)=/i.test(html.replace(/<script[^]*?<\/script>/gi, ''))) console.log(`${file}: inline style or event handler`);
}
JS
)"

expect "bundle was found" yes "$(yes_if grep -rlq . "$tmp/html" --include='*.js')"
expect "no local default in the bundle" no "$(yes_if grep -rq 'localhost:4000' "$tmp/html")"
expect "no source maps" "" "$(find "$tmp/html" -name '*.map' | head -1)"
# Finds the plain forms only; a browser test is the proof (see the skill).
expect "no token in browser storage" no \
  "$(yes_if grep -rEiq '(local|session)Storage(\.(get|set)Item\(|\[|\.)[^;)]{0,60}(token|jwt|bearer)|document\.cookie[^;]{0,40}(token|jwt)' "$tmp/html" --include='*.js')"
expect "no Authorization header in the bundle" no "$(yes_if grep -rEiq "['\"\`]?authorization['\"\`]?[]:, ]{1,3}[^;]{0,20}bearer" "$tmp/html" --include='*.js')"

i=0
refuses() { # refuses <name> [docker run args...]: the container must exit by itself with an error
  local label=$1 c
  shift
  i=$((i + 1))
  c="${name}-r${i}"
  owned+=("$c")
  run -d --name "$c" "$@" "$image" >/dev/null
  local state=running
  for _ in $(seq 1 20); do
    state=$(docker inspect -f '{{if .State.Running}}running{{else}}{{.State.ExitCode}}{{end}}' "$c")
    [[ "$state" == running ]] || break
    sleep 0.25
  done
  case "$state" in running) state="started" ;; 0) state="exit 0" ;; *) state="refused" ;; esac
  expect "$label" refused "$state"
}
refuses "no API_BASE_URL" -e APP_ENV=test
refuses "no APP_ENV" -e API_BASE_URL="$api"
refuses "unknown APP_ENV" -e APP_ENV=prod -e API_BASE_URL="$api"
refuses "API_BASE_URL with a path" -e APP_ENV=test -e API_BASE_URL="$api/api/v1"
refuses "API_BASE_URL that injects into the CSP" -e APP_ENV=test -e API_BASE_URL="$api; script-src *"
refuses "API_BASE_URL on two lines" -e APP_ENV=test -e API_BASE_URL="$api"$'\n'"x"
refuses "plain http in production" -e APP_ENV=production -e API_BASE_URL=http://api.example.test
((failed == 0))
