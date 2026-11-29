#!/usr/bin/env bash
# Encrypted off-site backup of the Compose Postgres. Installed by the operator as /usr/local/sbin/vps-backup, run by
# systemd (assets/systemd). Reads /etc/vps-backup.env (root, 0600): RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE, storage keys, STACK_DIR.
# Keep a second copy of the restic password OFF this server: without it the backups are unreadable when the server is lost.
# Give this server append-only storage credentials where the provider has them, and prune from another machine.
set -euo pipefail
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD_FILE:?}" "${STACK_DIR:?}"
for f in "$RESTIC_PASSWORD_FILE" /etc/vps-backup.env; do
  [[ "$(stat -c %a "$f")" == 600 ]] || { echo "$f must have mode 600" >&2; exit 1; }
done
container=$(docker compose -f "$STACK_DIR/docker-compose.prod.yml" --env-file "$STACK_DIR/stack.env" --env-file "$STACK_DIR/release.env" ps -q postgres)
[[ -n "$container" ]] || { echo "postgres container not found" >&2; exit 1; }
dump=$(mktemp -p /var/tmp vps-backup.XXXXXX)
trap 'rm -f "$dump"' EXIT
docker exec "$container" pg_dump -U app -d app --format=custom >"$dump"
# A dump that cannot be listed is not a backup.
toc=$(docker exec -i "$container" pg_restore --list <"$dump")
grep -q 'TABLE' <<<"$toc" || { echo "dump has no tables" >&2; exit 1; }
restic backup --quiet --stdin --stdin-filename app.pgdump --tag postgres <"$dump"
restic check --quiet --read-data-subset=1%
restic snapshots --latest 1 --tag postgres
