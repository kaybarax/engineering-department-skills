#!/usr/bin/env bash
# Production build of every React SPA of this kind (root, services/*, apps/*). Type check, lint and unit tests too,
# unless an installed gate already runs them for that package (20-lint.sh, 30-typecheck.sh, 40-unit-tests.sh).
# An app is found by public/app-config.json, which every router mode has and Angular apps share. No app fails.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  built="$(mktemp)"
  trap 'rm -f "${built}"' EXIT
  REACT_SPA_BUILT="${built}" node scripts/each-package.mjs file:public/app-config.json --owns ':(glob)**/container/csp-hashes.mjs' \
    -- bash "${root}/scripts/verify.d/$(basename "$0")" in-package
  [[ -s "${built}" ]] || { echo "FAIL: no React app found" >&2; exit 1; }
  exit 0
fi
if [[ -f angular.json ]]; then
  echo "Angular: not checked here"
  exit 0
fi

# has_script <name> [or-a-parent]: does package.json here (or in a folder above it) define that script?
has_script() {
  local dir="${PWD}"
  while :; do
    if [[ -f "${dir}/package.json" ]] &&
      node -e 'process.exit(require(process.argv[1]).scripts?.[process.argv[2]] ? 0 : 1)' "${dir}/package.json" "$1"; then return 0; fi
    [[ "${2:-}" == or-a-parent && "${dir}" != "${root}" && "${dir}" != / ]] || return 1
    dir="$(dirname "${dir}")"
  done
}
# elsewhere <name> [or-a-parent]: another gate runs that script, and it covers this package.
elsewhere() {
  grep -sqE "^[^#]*each-package\.mjs[\"']? script:$1( |\$)" "${root}"/scripts/verify.d/*.sh && has_script "$@"
}
elsewhere typecheck or-a-parent || node --run typecheck
elsewhere lint or-a-parent || node --run lint
elsewhere test:unit || node --run test
node --run build
echo "${PWD}" >>"${REACT_SPA_BUILT}"
