#!/usr/bin/env bash
# Encrypted PostgreSQL (and optional volume) backup. Needs restic >= 0.17, jq, flock and
# pg_dump of the server's major version. Never prunes: see prune.sh.
# Required: RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE, BACKUP_HOST (stable logical name),
#           BACKUP_SERVICE, PGHOST, PGUSER, PGDATABASE and PGPASSFILE (libpq variables).
# Optional: BACKUP_PATHS (colon-separated), BACKUP_MIN_BYTES, BACKUP_METRICS_FILE,
#           BACKUP_HEARTBEAT_URL, BACKUP_LOCK_FILE
set -euo pipefail
for v in RESTIC_REPOSITORY RESTIC_PASSWORD_FILE BACKUP_HOST BACKUP_SERVICE PGHOST PGUSER PGDATABASE; do
  [[ -n "${!v:-}" ]] || { echo "FAIL: $v is not set" >&2; exit 2; }
done
[[ "$BACKUP_SERVICE" =~ ^[a-z0-9-]+$ ]] || { echo "FAIL: BACKUP_SERVICE must match [a-z0-9-]+" >&2; exit 2; }
exec 9>"${BACKUP_LOCK_FILE:-/tmp/backup-${BACKUP_SERVICE}.lock}"
flock -n 9 || { echo "FAIL: another backup is running" >&2; exit 3; }

start="$(date +%s)"
common=(--host "$BACKUP_HOST" --tag "$BACKUP_SERVICE" --json --quiet)

# restic runs the dump and drops the snapshot if it exits non-zero. A pipe would keep a truncated one.
out="$(restic backup "${common[@]}" --tag postgres --stdin-filename "/${BACKUP_SERVICE}.pgdump" \
  --stdin-from-command -- pg_dump --format=custom --no-owner --no-password)"
summary="$(jq -c 'select(.message_type == "summary")' <<<"$out")"
id="$(jq -r '.snapshot_id // empty' <<<"$summary")"
bytes="$(jq -r '.total_bytes_processed // 0' <<<"$summary")"
[[ -n "$id" ]] || { echo "FAIL: restic reported no snapshot" >&2; exit 1; }
if ((bytes < ${BACKUP_MIN_BYTES:-1000})); then
  echo "FAIL: dump is only ${bytes} bytes (snapshot ${id}); check the source before trusting it" >&2
  exit 1
fi

if [[ -n "${BACKUP_PATHS:-}" ]]; then
  IFS=: read -r -a paths <<<"$BACKUP_PATHS"
  restic backup "${common[@]}" --tag volume -- "${paths[@]}" >/dev/null # exit 3 (unreadable files) is a failure
fi

end="$(date +%s)"
if [[ -n "${BACKUP_METRICS_FILE:-}" ]]; then
  tmp="$(mktemp "${BACKUP_METRICS_FILE}.XXXXXX")"
  cat >"$tmp" <<METRICS
# TYPE backup_last_success_timestamp_seconds gauge
backup_last_success_timestamp_seconds{service="${BACKUP_SERVICE}"} ${end}
# TYPE backup_duration_seconds gauge
backup_duration_seconds{service="${BACKUP_SERVICE}"} $((end - start))
# TYPE backup_size_bytes gauge
backup_size_bytes{service="${BACKUP_SERVICE}"} ${bytes}
METRICS
  chmod 0644 "$tmp"
  mv "$tmp" "$BACKUP_METRICS_FILE"
fi
[[ -z "${BACKUP_HEARTBEAT_URL:-}" ]] || curl -fsS --max-time 10 --retry 3 -o /dev/null "$BACKUP_HEARTBEAT_URL"
echo "OK: snapshot ${id}, ${bytes} bytes, $((end - start))s"
