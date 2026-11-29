#!/usr/bin/env bash
# Restore the newest matching snapshot into a throwaway local PostgreSQL (unix socket only, temp
# directory, no network) and judge it. Run as a non-root user inside the backup image.
# Required: RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE, BACKUP_HOST, BACKUP_SERVICE
# DRILL_CHECKS: file with one SQL boolean query per line; each must return exactly 't'.
# Optional: DRILL_MAX_AGE_SECONDS (93600), DRILL_MAX_RTO_SECONDS (1800), DRILL_METRICS_FILE
set -euo pipefail
unset PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD PGPASSFILE PGSERVICE # never reach a real server
for v in RESTIC_REPOSITORY RESTIC_PASSWORD_FILE BACKUP_HOST BACKUP_SERVICE DRILL_CHECKS; do
  [[ -n "${!v:-}" ]] || { echo "FAIL: $v is not set" >&2; exit 2; }
done
[[ -s "$DRILL_CHECKS" ]] || { echo "FAIL: $DRILL_CHECKS is empty or missing" >&2; exit 2; }
file="/${BACKUP_SERVICE}.pgdump"
latest="$(restic snapshots --no-lock --json --host "$BACKUP_HOST" --tag "${BACKUP_SERVICE},postgres" |
  jq -c --arg f "$file" '[.[] | select(.paths == [$f])] | sort_by(.time) | last // empty')"
[[ -n "$latest" ]] || { echo "FAIL: no snapshot of $file for host $BACKUP_HOST" >&2; exit 1; }
id="$(jq -r .id <<<"$latest")"
# jq's mktime ignores UTC offsets, so subtract the offset explicitly.
taken="$(jq -r '.time | capture("^(?<d>[0-9T:-]{19})(\\.[0-9]+)?(?<z>Z|[+-][0-9]{2}:[0-9]{2})$")
  | (.d + "Z" | fromdate) as $t
  | if .z == "Z" then $t
    else $t - ((.z[0:1] + "1" | tonumber) * ((.z[1:3] | tonumber) * 3600 + (.z[4:6] | tonumber) * 60)) end' <<<"$latest")"
age=$(($(date -u +%s) - taken))
max_age="${DRILL_MAX_AGE_SECONDS:-93600}"
if ((age > max_age || age < -300)); then
  echo "FAIL: snapshot ${id:0:8} age ${age}s is outside 0..${max_age}s (RPO)" >&2
  exit 1
fi

work="$(mktemp -d)"
cleanup() {
  pg_ctl -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  [[ "$work" == */tmp.* ]] && rm -rf -- "$work"
}
trap cleanup EXIT
start="$(date +%s)"
mkdir "$work/sock"
initdb -D "$work/data" -U drill --auth=trust --no-sync >/dev/null
pg_ctl -D "$work/data" -w -l "$work/log" -o "-c listen_addresses='' -k $work/sock -c fsync=off" start >/dev/null
export PGHOST="$work/sock" PGUSER=drill
createdb drill
restic dump --no-lock "$id" "$file" | pg_restore --dbname=drill --no-owner --no-acl --exit-on-error --single-transaction

passed=0
while IFS= read -r sql || [[ -n "$sql" ]]; do
  [[ -z "$sql" || "$sql" == --* ]] && continue
  result="$(psql -XAtq -v ON_ERROR_STOP=1 -d drill -c "$sql" </dev/null)"
  [[ "$result" == t ]] || { echo "FAIL: check returned '${result}': ${sql}" >&2; exit 1; }
  passed=$((passed + 1))
done <"$DRILL_CHECKS"
((passed > 0)) || { echo "FAIL: no checks ran" >&2; exit 1; }
rto=$(($(date +%s) - start))
((rto <= ${DRILL_MAX_RTO_SECONDS:-1800})) || { echo "FAIL: restore took ${rto}s, over the RTO" >&2; exit 1; }
if [[ -n "${DRILL_METRICS_FILE:-}" ]]; then
  tmp="$(mktemp "${DRILL_METRICS_FILE}.XXXXXX")"
  printf 'restore_drill_last_success_timestamp_seconds{service="%s"} %s\nrestore_drill_duration_seconds{service="%s"} %s\n' \
    "$BACKUP_SERVICE" "$(date +%s)" "$BACKUP_SERVICE" "$rto" >"$tmp"
  chmod 0644 "$tmp"
  mv "$tmp" "$DRILL_METRICS_FILE"
fi
echo "OK: snapshot ${id:0:8}, age ${age}s, restore ${rto}s, ${passed} check(s)"
