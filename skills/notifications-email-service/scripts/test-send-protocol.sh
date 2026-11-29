#!/usr/bin/env bash
# Run the notification schema and send protocol on a throwaway PostgreSQL. Needs docker. Usage: test-send-protocol.sh [sql-dir]
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; sql="${1:-$here/../assets/sql}"; c="notif-test-$$"
trap 'docker rm -fv "$c" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$c" --network none -e POSTGRES_HOST_AUTH_METHOD=trust "${POSTGRES_IMAGE:-postgres:18-alpine}" >/dev/null
for _ in $(seq 1 60); do [[ "$(docker logs "$c" 2>&1 | grep -c 'ready to accept connections')" -ge 2 ]] && break; sleep 0.5; done
q() { docker exec -i "$c" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres "$@"; }
step() { awk -v n="$1" '/^-- [0-9]\./{on=($2==n".")} on' "$sql/send-protocol.sql"; }
run() { step "$1" | q -v tenant=t -v key="${2:-k}" -v category="${3:-digest}" -v template=x -v recipient="${4:-A@example.test}" -v window="${5:-0 seconds}" -v attempts="${6:-1}" -v backoff="${7:-0 seconds}" -v provider=p -v message_id="${8:-m}" -v error=e; }
fail=0; check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1 (expected '$2', got '$3')"; fail=1; fi; }
st() { q -c "SELECT status FROM notifications.deliveries WHERE idempotency_key='$1'"; }
q < "$sql/001_notifications.sql"
run 1; run 1; check 'duplicate enqueue makes one row' 1 "$(q -c 'SELECT count(*) FROM notifications.deliveries')"
run 2 >/dev/null
check 'claimed' sending "$(st k)"
check 'second claim gets nothing' '' "$(run 2)"
q -c "UPDATE notifications.deliveries SET lease_until = now() - interval '1 s'"; run 4
check 'crashed send without provider idempotency is not resent' unknown "$(st k)"; check 'unknown cannot be claimed' '' "$(run 2)"
run 1 k2; run 2 k2 >/dev/null; q -c "UPDATE notifications.deliveries SET lease_until = now() - interval '1 s' WHERE idempotency_key='k2'"; run 4 x x x '23 hours'
check 'crashed send with provider idempotency is retried' pending "$(st k2)"
[[ -n "$(run 2 k2 digest A@example.test '23 hours')" ]] && g=yes || g=no; check 'and can be claimed inside the window' yes "$g"
# The job waited in the queue (paused worker, outage) longer than the provider keeps keys.
crash() { q -c "UPDATE notifications.deliveries SET lease_until = now() - interval '1 s' WHERE idempotency_key='$1'"; run 4 x x x '23 hours'; }
first() { q -c "UPDATE notifications.deliveries SET first_call_at = now() - interval '$2' WHERE idempotency_key='$1'"; }
run 1 late; run 2 late digest A@example.test '23 hours' >/dev/null; crash late; check 'late: back to pending' pending "$(st late)"
first late '25 hours'
check 'window is checked at claim: too late, not sent again' '' "$(run 2 late digest A@example.test '23 hours')"
run 4 x x x '23 hours'; check 'and it becomes unknown, visibly' unknown "$(st late)"
run 1 edge; run 2 edge digest A@example.test '23 hours' >/dev/null; crash edge; first edge '22 hours 59 minutes'
check 'claim leaves room for the call itself' '' "$(run 2 edge digest A@example.test '23 hours')"
run 1 chain; run 2 chain digest A@example.test '23 hours' >/dev/null; first chain '22 hours'; crash chain
run 2 chain digest A@example.test '23 hours' >/dev/null; q -c "UPDATE notifications.deliveries SET updated_at = now() WHERE idempotency_key='chain'"; first chain '24 hours'; crash chain
check 'window starts at the first call, retries do not extend it' unknown "$(st chain)"
run 1 noidem; run 2 noidem >/dev/null; crash noidem
check 'provider switched to one without keys: not claimed' '' "$(run 2 noidem)"
run 1 sw; run 2 sw digest A@example.test '23 hours' >/dev/null; crash sw; q -c "UPDATE notifications.deliveries SET provider='old' WHERE idempotency_key='sw'"
check 'another provider does not know the key: not claimed' '' "$(run 2 sw digest A@example.test '23 hours')"; run 4 x x x '23 hours'; check 'and becomes unknown' unknown "$(st sw)"
# Certain refusals (429, connection refused) do not start or keep a window.
run 1 busy; run 2 busy >/dev/null; run 6 busy digest A@example.test '0 seconds' 1 '1 hour'
check 'refused before acceptance: pending' pending "$(st busy)"; check 'backoff is respected' '' "$(run 2 busy)"
q -c "UPDATE notifications.deliveries SET next_attempt_at = now() WHERE idempotency_key='busy'"
check 'due rows are listed for the queue' 1 "$(run 8 | grep -c '|busy|')"
[[ -n "$(run 2 busy)" ]] && g=yes || g=no; check 'a certain refusal is retried even without provider keys' yes "$g"
run 6 busy digest A@example.test '0 seconds' 1; check 'an old worker cannot release a newer claim' sending "$(st busy)"
run 1 amb; run 2 amb digest A@example.test '23 hours' >/dev/null; crash amb; run 2 amb digest A@example.test '23 hours' >/dev/null; run 6 amb digest A@example.test '23 hours' 2; first_set="$(q -c "SELECT first_call_at IS NOT NULL FROM notifications.deliveries WHERE idempotency_key='amb'")"
check '429 after an unknown first call keeps the window' t "$first_set"
run 5 amb digest A@example.test '23 hours' 1 '0 seconds' msg-1; check 'a late acceptance is recorded' sent "$(st amb)"
run 5 amb digest A@example.test '23 hours' 1 '0 seconds' msg-1; check 'recording twice is safe' sent "$(st amb)"
run 1 par; n="$( (for _ in $(seq 1 12); do run 2 par & done; wait) | grep -c . )"; check 'twelve parallel claims, one winner' 1 "$n"
q -c "INSERT INTO notifications.suppressions(channel,address,tenant_id,category,reason) VALUES ('email','b@example.test','t','digest','unsubscribe')"
run 1 s1 digest B@example.test; check 'unsubscribed category is not claimed' '' "$(run 2 s1 digest B@example.test)"
run 7; check 'and is marked' suppressed "$(st s1)"
run 1 s2 security B@example.test; [[ -n "$(run 2 s2 security B@example.test)" ]] && g=yes || g=no; check 'other category still sends' yes "$g"
q -c "INSERT INTO notifications.suppressions(channel,address,reason) VALUES ('email','c@example.test','hard_bounce')"
run 1 s3 security C@example.test; check 'hard bounce blocks every category' '' "$(run 2 s3 security C@example.test)"
exit "$fail"
