#!/usr/bin/env bash
# Type check, lint, unit tests and production build of every React SPA of this kind (root, services/*, apps/*).
# It is found by src/app/router.tsx; if that file moves, change the name here. No match fails.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  exec node scripts/each-package.mjs file:src/app/router.tsx -- bash "${root}/scripts/verify.d/50-react-spa.sh" in-package
fi
for step in typecheck lint test build; do
  node --run "${step}"
done
