#!/usr/bin/env bash
# Runs the Cypress suite of every package that has a cypress.config.ts (the app itself, or a separate e2e/ package).
# Cypress itself fails on zero specs; check-tests.mjs adds: no zero or skipped tests, and no fewer tests than the baseline.
# Focused tests (.only) are found by test-integrity.mjs, and by the baseline.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  unset E2E_QUARANTINED # quarantined specs never decide the gate
  exec node scripts/each-package.mjs file:cypress.config.ts --owns '*.cy.ts' -- bash "${root}/scripts/verify.d/75-e2e-cypress.sh" in-package
fi
export CYPRESS_CRASH_REPORTS=0 CYPRESS_COMMERCIAL_RECOMMENDATIONS=0
rm -f reports/e2e-cypress.xml
cypress install # does nothing when the binary is there; pnpm and --ignore-scripts skip it at package install
node "${root}/scripts/cypress-run.mjs"
node "${root}/scripts/check-tests.mjs" --suite e2e-cypress --junit reports/e2e-cypress.xml
