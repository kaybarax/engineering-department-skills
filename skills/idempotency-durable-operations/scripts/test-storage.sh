#!/usr/bin/env bash
# Shows on throwaway containers which confirmed writes survive SIGKILL of the server. Needs docker.
# A process kill does not test fsync: the operating system still has the data. Power loss needs other tooling.
set -euo pipefail
pg="storage-pg-$$-$RANDOM"; rd="storage-redis-$$-$RANDOM"
trap 'docker rm -fv "$pg" "$rd" >/dev/null 2>&1 || true; rm -f "${log:-}"' EXIT
log="$(mktemp)"; fail=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1: $2"; else echo "FAIL $1: got '$2', expected '$3'"; fail=1; fi; }
q() { docker exec -i "$pg" psql -X -q -At -v ON_ERROR_STOP=1 -h /var/run/postgresql -U postgres "$@"; }
up() { for _ in $(seq 1 120); do if q -c 'select 1' >/dev/null 2>&1; then return 0; fi; sleep 0.5; done; echo 'FAIL server did not start'; exit 1; }
wait_ready() { for _ in $(seq 1 120); do if [[ "$(docker logs "$pg" 2>&1 | grep -c 'ready to accept connections')" -ge "$1" ]]; then break; fi; sleep 0.5; done; up; }

docker run -d --name "$pg" --network none -e POSTGRES_HOST_AUTH_METHOD=trust "${POSTGRES_IMAGE:-postgres:18.7-alpine}" -c wal_writer_delay=10s >/dev/null
wait_ready 2
q -c 'CREATE TABLE safe(n int); CREATE TABLE async(n int); CREATE UNLOGGED TABLE fast(n int)'
q -c 'INSERT INTO fast VALUES (1)'; q -c 'CHECKPOINT'
q -c 'INSERT INTO safe VALUES (1)'
PGO='-c synchronous_commit=off'
docker exec -e PGOPTIONS="$PGO" "$pg" psql -X -q -h /var/run/postgresql -U postgres -c 'INSERT INTO async VALUES (1)'
docker kill -s KILL "$pg" >/dev/null; docker start "$pg" >/dev/null; wait_ready 3
check 'PostgreSQL synchronous_commit=on survives' "$(q -c 'SELECT count(*) FROM safe')" 1
check 'PostgreSQL synchronous_commit=off loses a confirmed commit' "$(q -c 'SELECT count(*) FROM async')" 0
check 'PostgreSQL unlogged table is empty' "$(q -c 'SELECT count(*) FROM fast')" 0

# Required standby missing: cancelling the wait does not undo the commit.
q -c "ALTER SYSTEM SET synchronous_standby_names = 'absent'"; q -c 'SELECT pg_reload_conf()' >/dev/null; sleep 1
q -c 'INSERT INTO safe VALUES (2)' >"$log" 2>&1 & client=$!
sleep 2
check 'PostgreSQL commit waits for the standby' "$(q -c "SELECT count(*) FROM pg_stat_activity WHERE wait_event = 'SyncRep'")" 1
q -c "SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE wait_event = 'SyncRep'" >/dev/null
rc=0; wait "$client" || rc=$?
echo "     client exit $rc, saw: $(tr '\n' ' ' < "$log")"
check 'PostgreSQL client gets only a warning' "$rc $(grep -c 'committed locally' "$log")" '0 1'
check 'PostgreSQL commit kept although the standby never confirmed' "$(q -c 'SELECT count(*) FROM safe WHERE n = 2')" 1

r() { docker exec "$rd" redis-cli "$@"; }
rup() { for _ in $(seq 1 60); do if [[ "$(r ping 2>/dev/null)" == PONG ]]; then return 0; fi; sleep 0.5; done; echo 'FAIL redis did not start'; exit 1; }
for aof in no yes; do
  docker rm -fv "$rd" >/dev/null 2>&1 || true
  docker run -d --name "$rd" --network none "${REDIS_IMAGE:-redis:8.12.0-alpine}" redis-server --appendonly "$aof" --appendfsync always >/dev/null; rup
  r set k v >/dev/null
  docker kill -s KILL "$rd" >/dev/null; docker start "$rd" >/dev/null; rup
  if [[ "$aof" == no ]]; then check 'Redis without AOF loses a confirmed write' "$(r exists k)" 0; else check 'Redis AOF always survives' "$(r exists k)" 1; fi
done
exit "$fail"
