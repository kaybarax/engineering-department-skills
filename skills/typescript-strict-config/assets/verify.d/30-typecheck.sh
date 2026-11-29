#!/usr/bin/env bash
# Monorepo: replace with `node_modules/.bin/turbo run typecheck`.
set -euo pipefail
node_modules/.bin/tsc --noEmit --project tsconfig.json
# A solution file ("files": [] with references) type-checks nothing and exits 0.
files="$(node_modules/.bin/tsc --noEmit --project tsconfig.json --listFilesOnly | grep -vc '/node_modules/' || true)"
((files > 0)) || { echo "FAIL: tsconfig.json selects no project files" >&2; exit 1; }
