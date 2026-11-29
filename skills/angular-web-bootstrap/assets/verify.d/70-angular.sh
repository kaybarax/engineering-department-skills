#!/usr/bin/env bash
# Production build of every Angular workspace (root, services/*, apps/*). Type check, lint and unit tests too, unless an
# installed gate already runs them for that package (20-lint.sh, 30-typecheck.sh, 40-unit-tests.sh).
# A workspace is found by angular.json. None fails.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  exec node scripts/each-package.mjs file:angular.json -- bash "${root}/scripts/verify.d/$(basename "$0")" in-package
fi
export NG_CLI_ANALYTICS=false CI="${CI:-1}" # CI: `ng test` must not wait for changes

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
