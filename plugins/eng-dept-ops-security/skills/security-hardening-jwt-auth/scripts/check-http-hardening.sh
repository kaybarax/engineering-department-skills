#!/usr/bin/env bash
# usage: check-http-hardening.sh <base-url> <allowed-origin> [jwks-url]
# Read-only requests. Fails on missing headers, an over-permissive CORS policy or a JWKS leak.
set -euo pipefail
base="${1:?base url}"; base="${base%/}"; allowed="${2:?allowed origin}"; jwks="${3:-}"
fail=0
err() { echo "FAIL: $*" >&2; fail=1; }
get() { curl -sS --max-time 10 -o /dev/null -D - "$@" | tr -d '\r'; }
has() { grep -qiE "$2" <<<"$1" || err "$3"; }

h="$(get "$base/health/live")"
[[ "$h" =~ ^HTTP/[0-9.]+\ 200 ]] || { echo "FAIL: $base/health/live did not return 200" >&2; exit 1; }
has "$h" '^x-content-type-options: *nosniff' 'X-Content-Type-Options'
has "$h" '^referrer-policy:' 'Referrer-Policy'
has "$h" "^(x-frame-options: *(deny|sameorigin)|content-security-policy:.*frame-ancestors)" 'framing protection'
if [[ "$base" == https://* ]]; then has "$h" '^strict-transport-security: *max-age=[1-9]' 'HSTS'; fi
if grep -qi '^x-powered-by:' <<<"$h"; then err 'X-Powered-By is exposed'; fi

h="$(get -H "Origin: $allowed" "$base/health/live")"
if ! grep -i '^access-control-allow-origin:' <<<"$h" | grep -qiF "$allowed"; then err "allowed origin $allowed is not accepted"; fi
has "$h" '^vary:.*origin' 'Vary: Origin missing'
# Lookalikes catch prefix, suffix and "null" matching mistakes.
for o in https://evil.example "${allowed}.evil.example" "https://evil-${allowed#*://}" null; do
  for method in GET OPTIONS; do
    h="$(get -X "$method" -H "Origin: $o" -H 'Access-Control-Request-Method: POST' "$base/health/live")"
    if grep -iE '^access-control-allow-origin: *' <<<"$h" | grep -qE "\*|$(printf '%s' "$o" | sed 's/[.]/\\./g')"; then err "$method accepted origin $o"; fi
  done
done

if [[ -n "$jwks" ]]; then
  body="$(curl -fsS --max-time 10 "$jwks")" || { echo "FAIL: cannot fetch $jwks" >&2; exit 1; }
  jq -e '.keys | length > 0' >/dev/null <<<"$body" || err 'JWKS has no keys'
  jq -e 'all(.keys[]; (has("d") or has("p") or has("q") or has("dp") or has("dq") or has("qi") or has("k")) | not)' >/dev/null <<<"$body" || err 'JWKS exposes private or symmetric key material'
  jq -e 'all(.keys[]; (.kid // "") != "" and .use == "sig" and (.alg | IN("EdDSA", "ES256", "RS256")))' >/dev/null <<<"$body" || err 'JWKS key without kid, use=sig or an allowed alg'
  jq -e '([.keys[].kid] | length) == ([.keys[].kid] | unique | length)' >/dev/null <<<"$body" || err 'duplicate kid'
fi
((fail == 0)) && echo "OK: $base"
exit "$fail"
