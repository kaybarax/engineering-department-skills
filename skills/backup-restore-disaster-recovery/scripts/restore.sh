#!/usr/bin/env bash
# Restore a snapshot into an EMPTY PostgreSQL database named by PGHOST/PGUSER/PGDATABASE.
# usage: restore.sh --snapshot <full or short id> --confirm <PGHOST>/<PGDATABASE>
# It never drops or overwrites: restore to a new database, verify, then switch the application.
set -euo pipefail
snapshot="" confirm=""
while (($#)); do
  case "$1" in
    --snapshot) snapshot="${2:-}"; shift 2 ;;
    --confirm) confirm="${2:-}"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
for v in RESTIC_REPOSITORY RESTIC_PASSWORD_FILE BACKUP_SERVICE PGHOST PGUSER PGDATABASE; do
  [[ -n "${!v:-}" ]] || { echo "FAIL: $v is not set" >&2; exit 2; }
done
[[ "$snapshot" =~ ^[0-9a-f]{8,64}$ ]] || { echo "FAIL: --snapshot needs an explicit id (not 'latest')" >&2; exit 2; }
[[ "$confirm" == "${PGHOST}/${PGDATABASE}" ]] || { echo "FAIL: --confirm must be '${PGHOST}/${PGDATABASE}'" >&2; exit 2; }
tables="$(psql -XAtq -v ON_ERROR_STOP=1 -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m','S','f') and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%'")"
[[ "$tables" == 0 ]] || { echo "FAIL: target already has ${tables} relations; restore needs an empty database" >&2; exit 1; }
# A truncated stream makes pg_restore fail, and the single transaction rolls back.
restic dump "$snapshot" "/${BACKUP_SERVICE}.pgdump" |
  pg_restore --no-password --dbname="$PGDATABASE" --no-owner --exit-on-error --single-transaction
psql -XAtq -v ON_ERROR_STOP=1 -c 'ANALYZE'
echo "OK: snapshot ${snapshot} restored to ${PGHOST}/${PGDATABASE}"
