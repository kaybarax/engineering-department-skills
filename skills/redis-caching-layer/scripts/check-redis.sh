#!/usr/bin/env bash
# Usage: check-redis.sh EXPECTED_POLICY   (allkeys-lru, noeviction, ...)
# Reads REDIS_URL. Works where CONFIG is denied: the policy comes from INFO memory.
# CHECK_ACL=1 also requires that this user cannot run admin or flush commands or leave its key prefix.
# The ACL probes use ACL DRYRUN through REDIS_ADMIN_URL, so nothing is executed.
set -euo pipefail
expected=${1:?usage: check-redis.sh EXPECTED_POLICY}
: "${REDIS_URL:?set REDIS_URL}"
cli() { # redis-cli carries on unauthenticated after a failed AUTH, so treat that as fatal
  local out
  out=$(redis-cli --no-auth-warning -u "$@" 2>&1) || { echo "FAIL: $out" >&2; return 1; }
  [[ $out != *"AUTH failed"* ]] || { echo "FAIL: authentication failed" >&2; return 1; }
  printf '%s
' "$out"
}

[[ $(cli "$REDIS_URL" PING) == PONG ]] || { echo "FAIL: no PONG" >&2; exit 1; }
policy=$(cli "$REDIS_URL" INFO memory | tr -d '\r' | sed -n 's/^maxmemory_policy://p')
[[ $policy == "$expected" ]] || { echo "FAIL: maxmemory_policy is '${policy:-unreadable}', expected $expected" >&2; exit 1; }
echo "OK policy $policy"

if [[ ${CHECK_ACL:-0} == 1 ]]; then
  : "${REDIS_ADMIN_URL:?set REDIS_ADMIN_URL}" "${REDIS_KEY_PREFIX:?set REDIS_KEY_PREFIX}"
  user=$(cli "$REDIS_URL" ACL WHOAMI)
  [[ -n $user && $user != default ]] || { echo "FAIL: the app connects as '${user:-unknown}'" >&2; exit 1; }
  dry() { cli "$REDIS_ADMIN_URL" ACL DRYRUN "$user" "$@"; }
  [[ $(dry SET "$REDIS_KEY_PREFIX:probe" 1) == OK ]] || { echo "FAIL: $user cannot write its own prefix" >&2; exit 1; }
  for probe in FLUSHALL FLUSHDB 'CONFIG GET maxmemory' 'KEYS *' 'DEBUG SLEEP 0' 'ACL LIST' SHUTDOWN 'SET outside:probe 1' 'GET outside:probe'; do
    read -ra words <<<"$probe"
    result=$(dry "${words[@]}")
    # Require a real denial: an unknown command or a connection error is not one.
    [[ $result == *"has no permissions"* ]] || { echo "FAIL: '$probe' for $user: $result" >&2; exit 1; }
  done
  echo "OK acl $user"
fi
