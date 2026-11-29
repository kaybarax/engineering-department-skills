#!/usr/bin/env bash
# Take a logical backup before a migration and prove it can be read back.
# Usage: backup-checkpoint.sh postgres|mongodb OUT_DIR
# postgres reads DATABASE_DIRECT_URL; mongodb reads MONGODB_URI and MONGODB_DATABASE.
# RESTORE_URL (optional): an empty, disposable server; the backup is restored there and counted.
# Writes OUT_DIR/<engine>-<UTC time>.dump and .sha256. Exits non-zero if any step fails.
set -euo pipefail
umask 077

die() { echo "FAIL: $*" >&2; exit 1; }
[[ $# -eq 2 ]] || die "usage: $0 postgres|mongodb OUT_DIR"
engine=$1 out_dir=$2
mkdir -p "$out_dir"
out="$out_dir/$engine-$(date -u +%Y%m%dT%H%M%SZ).dump"
[[ ! -e $out ]] || die "$out already exists"

# Passwords stay out of the process list: libpq tools get theirs through PGPASSWORD and
# pg_url keeps the rest of the URL. mongodump/mongorestore take the URI from a config file so the password is not in the process list.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
split_pg() { # URL -> pg_url, pg_password
  pg_url=$1 pg_password=
  if [[ $1 =~ ^([a-z]+://[^:@/]*):([^@/]*)@(.*)$ ]]; then
    pg_url="${BASH_REMATCH[1]}@${BASH_REMATCH[3]}"
    pg_password=$(printf '%b' "${BASH_REMATCH[2]//%/\\x}")
  fi
}
pg() { # URL command... : append the password-free URL as the connection argument
  split_pg "$1"
  shift
  PGPASSWORD=${pg_password:-${PGPASSWORD:-}} "$@" --dbname="$pg_url"
}
mongo_config() { printf 'uri: "%s"\n' "${1//\"/%22}" >"$work/$2"; }

case $engine in
  postgres)
    : "${DATABASE_DIRECT_URL:?set DATABASE_DIRECT_URL}"
    pg "$DATABASE_DIRECT_URL" pg_dump --format=custom --file="$out"
    entries=$(pg_restore --list "$out" | grep -c 'TABLE DATA') || die "backup lists no table data"
    if [[ -n ${RESTORE_URL:-} ]]; then
      [[ $RESTORE_URL != "$DATABASE_DIRECT_URL" ]] || die "RESTORE_URL equals the source"
      pg "$RESTORE_URL" psql -XAtqc "select count(*) from pg_stat_user_tables" >"$work/n"
      [[ $(<"$work/n") == 0 ]] || die "RESTORE_URL is not empty"
      pg_restore --no-owner --no-privileges --file=- "$out" |
        pg "$RESTORE_URL" psql -Xq -v ON_ERROR_STOP=1 --single-transaction >/dev/null
      restored=$(pg "$RESTORE_URL" psql -XAtqc "select count(*) from pg_stat_user_tables")
      [[ $restored -ge $entries ]] || die "restored $restored tables, expected at least $entries"
      echo "restored $restored tables"
    fi
    ;;
  mongodb)
    : "${MONGODB_URI:?set MONGODB_URI}" "${MONGODB_DATABASE:?set MONGODB_DATABASE}"
    mongo_config "$MONGODB_URI" source.yaml
    mongodump --quiet --config="$work/source.yaml" --db="$MONGODB_DATABASE" --archive="$out" --gzip
    entries=$(mongorestore --config="$work/source.yaml" --archive="$out" --gzip --dryRun -v 2>&1 |
      grep -cE 'found collection .* (bson|metadata) ') || die "archive lists no collections"
    if [[ -n ${RESTORE_URL:-} ]]; then
      [[ $RESTORE_URL != "$MONGODB_URI" ]] || die "RESTORE_URL equals the source"
      mongo_config "$RESTORE_URL" target.yaml
      mongorestore --config="$work/target.yaml" --archive="$out" --gzip --stopOnError 2>&1 | tail -1 | tee "$work/log"
      grep -qE '[1-9][0-9]* document\(s\) restored successfully\. 0 document' "$work/log" || die "restore did not report documents"
    fi
    ;;
  *) die "unknown engine $engine" ;;
esac

[[ -s $out ]] || die "$out is empty"
if command -v sha256sum >/dev/null; then hasher=(sha256sum); else hasher=(shasum -a 256); fi
(cd "$out_dir" && "${hasher[@]}" "$(basename "$out")") >"$out.sha256"
echo "OK $out ($(wc -c <"$out" | tr -d ' ') bytes, $entries entries)"
