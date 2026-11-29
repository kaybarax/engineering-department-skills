#!/usr/bin/env bash
# Type-checks every package that has a "typecheck" script: root, services/*, apps/*, packages/*, e2e.
# A package with TypeScript files must have that script, or lie below one that has it.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  exec node scripts/each-package.mjs script:typecheck --owns '*.ts' --owns '*.tsx' --owns ':(exclude)*.d.ts' --parent-covers \
    -- bash "${root}/scripts/verify.d/30-typecheck.sh" in-package
fi
node --run typecheck # the package's own steps, for example `next typegen`
tsc --noEmit --project tsconfig.json
# A solution file ("files": [] with references) type-checks nothing and exits 0.
files="$(tsc --noEmit --project tsconfig.json --listFilesOnly | grep -vc '/node_modules/' || true)"
((files > 0)) || { echo "FAIL: tsconfig.json selects no project files" >&2; exit 1; }
