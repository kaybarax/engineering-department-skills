#!/usr/bin/env bash
# Retention. Run from an admin machine with credentials the backup host does not have.
# Dry run unless --apply is given. Uses the fixed BACKUP_HOST so container hostnames
# cannot split the groups. --keep-within-* keeps every real snapshot in the window even if
# an attacker adds fake ones.
set -euo pipefail
for v in RESTIC_REPOSITORY RESTIC_PASSWORD_FILE BACKUP_HOST BACKUP_SERVICE; do
  [[ -n "${!v:-}" ]] || { echo "FAIL: $v is not set" >&2; exit 2; }
done
mode=(--dry-run)
case "${1:-}" in
  --apply) mode=(--prune) ;;
  "") ;;
  *) echo "usage: prune.sh [--apply]" >&2; exit 2 ;;
esac
restic forget "${mode[@]}" --host "$BACKUP_HOST" --tag "$BACKUP_SERVICE" --group-by host,tags \
  --keep-within-daily "${KEEP_DAILY:-14d}" --keep-within-weekly "${KEEP_WEEKLY:-2m}" \
  --keep-within-monthly "${KEEP_MONTHLY:-1y}"
if [[ "${1:-}" == --apply ]]; then restic check; fi
