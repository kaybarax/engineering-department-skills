#!/usr/bin/env bash
# Checks that a running paymaster sponsors one allowed request and refuses bad ones.
#   smoke-paymaster.sh <base-url> <allowed-request.json> <denied-request.json>
# ACCESS_TOKEN_FILE: file with a test user's bearer token. Local or test deployments only.
set -euo pipefail
[[ $# -eq 3 ]] || { sed -n '2,4p' "${BASH_SOURCE[0]}" >&2; exit 2; }
: "${ACCESS_TOKEN_FILE:?set ACCESS_TOKEN_FILE}"
url="${1%/}/api/v1/paymaster/sponsor"
body="$(mktemp)"; auth="$(mktemp)"
trap 'rm -f "$body" "$auth"' EXIT
chmod 600 "$auth"
printf 'header = "authorization: Bearer %s"\n' "$(<"$ACCESS_TOKEN_FILE")" >"$auth"

expect() { # name status error-code-prefix curl-args...
  local name="$1" status="$2" code="$3" got; shift 3
  got="$(curl -sS --max-time 20 -o "$body" -w '%{http_code}' -H 'content-type: application/json' "$@" "$url")"
  [[ "$got" == "$status" ]] || { echo "FAIL $name: HTTP $got, expected $status" >&2; cat "$body" >&2; exit 1; }
  if [[ -n "$code" ]]; then
    jq -e --arg c "$code" '.error.code | startswith($c)' "$body" >/dev/null || { echo "FAIL $name: wrong error code" >&2; cat "$body" >&2; exit 1; }
  else
    jq -e '.paymasterData | test("^0x[0-9a-fA-F]+$")' "$body" >/dev/null || { echo "FAIL $name: no paymasterData" >&2; exit 1; }
  fi
  echo "PASS $name ($got)"
}
expect "allowed request" 200 "" --config "$auth" --data "@$2"
expect "disallowed target" 403 PAYMASTER_ --config "$auth" --data "@$3"
# A negative quantity must not reach the budget (it would credit it), and a client may not pick the reservation key.
bad="$(mktemp)"; trap 'rm -f "$body" "$auth" "$bad"' EXIT
jq '.callGasLimit = "-0x186a0"' "$2" >"$bad"
expect "negative quantity" 403 PAYMASTER_BAD_REQUEST --config "$auth" --data "@$bad"
jq '.userOpHash = "0x00"' "$2" >"$bad"
expect "client-chosen key" 403 PAYMASTER_BAD_REQUEST --config "$auth" --data "@$bad"
got="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' -H 'content-type: application/json' --data "@$2" "$url")"
[[ "$got" == 401 ]] || { echo "FAIL no credentials: HTTP $got, expected 401" >&2; exit 1; }
echo "PASS no credentials (401)"
