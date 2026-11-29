#!/usr/bin/env bash
# Usage: scripts/deploy.sh <release.env>
# Deploys one release by image digest, smoke-tests it, and returns to the previous
# release on failure, but only when the schema still fits the previous code.
# Exit codes: 0 deployed | 1 refused before any change | 2 failed, rolled back | 3 failed, needs a person
set -euo pipefail
cd "$(dirname "$0")/.."

release="${1:?usage: scripts/deploy.sh <release.env>}"
state=.deploy
current="${state}/current.env"

refuse() { echo "REFUSED: $*" >&2; exit 1; }
needs_person() { echo "FAILED, needs a person: $*" >&2; exit 3; }

# compose <release file> <args...>
compose() {
  local file="$1"
  shift
  docker compose --env-file .env --env-file "${file}" -f compose.base.yml -f compose.prod.yml "$@"
}

[[ -f .env ]] || refuse ".env is missing"
[[ -f "${release}" ]] || refuse "${release} does not exist"
app_env="$(sed -n 's/^APP_ENV=//p' .env)"
kind="$(sed -n 's/^MIGRATION_KIND=//p' "${release}")"
case "${app_env}" in
  staging | production) ;;
  *) refuse "APP_ENV in .env must be staging or production, got '${app_env}'" ;;
esac
case "${kind}" in
  none | expand | breaking) ;;
  *) refuse "MIGRATION_KIND must be none, expand or breaking, got '${kind}'" ;;
esac
name="$(basename "${release}" .env)"
if [[ "${app_env}" == production && "${CONFIRM_DEPLOY:-}" != "${name}" ]]; then
  refuse "production: a person must set CONFIRM_DEPLOY=${name}"
fi
if [[ "${kind}" == breaking && "${CONFIRM_BREAKING_MIGRATION:-}" != "${name}" ]]; then
  refuse "breaking migration: verify a backup, then a person sets CONFIRM_BREAKING_MIGRATION=${name}"
fi

compose "${release}" config --quiet || refuse "compose configuration is invalid"
images="$(compose "${release}" --profile migrate config --images)"
unpinned="$(grep -v '@sha256:' <<<"${images}" || true)"
[[ -z "${unpinned}" ]] || refuse "images without a digest: ${unpinned}"

mkdir -p "${state}/history"
# One deploy at a time. If a crashed run left the directory, check nothing is running and remove it.
mkdir "${state}/lock" 2>/dev/null || refuse "another deploy holds ${state}/lock"
trap 'rmdir "${state}/lock"' EXIT

compose "${release}" --profile migrate pull --quiet || refuse "could not pull images"

if [[ "${kind}" != none ]]; then
  if ! compose "${release}" run --rm migrator; then
    needs_person "migration failed; services still run the previous release. Check the schema state before retrying."
  fi
fi

if compose "${release}" up -d --remove-orphans --wait --wait-timeout "${WAIT_TIMEOUT:-120}" &&
  RELEASE_FILE="${release}" scripts/smoke-test.sh; then
  cp "${release}" "${current}.tmp"
  mv "${current}.tmp" "${current}"
  cp "${release}" "${state}/history/$(date -u +%Y%m%dT%H%M%SZ)-${name}.env"
  echo "DEPLOYED ${name}"
  exit 0
fi

echo "Release ${name} failed." >&2
compose "${release}" ps --all >&2 || true
[[ -f "${current}" ]] || needs_person "no previous release to return to"
[[ "${kind}" != breaking ]] || needs_person "the schema no longer fits the previous code: fix and roll forward, or restore the backup"

if compose "${current}" up -d --remove-orphans --wait --wait-timeout "${WAIT_TIMEOUT:-120}" &&
  RELEASE_FILE="${current}" scripts/smoke-test.sh; then
  echo "ROLLED BACK to the previous release (schema kept)" >&2
  exit 2
fi
needs_person "rollback did not pass its smoke test either"
