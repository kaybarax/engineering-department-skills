#!/usr/bin/env bash
# Runs the browser suite of every package that has a playwright.config.ts (the app itself, or a separate e2e/ package).
# Playwright itself fails on zero tests, .only and flaky tests;
# check-tests.mjs adds: no skipped tests, and no fewer tests than the baseline.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  unset E2E_QUARANTINED # quarantined tests never decide the gate
  exec node scripts/each-package.mjs file:playwright.config.ts --owns '*.e2e.ts' -- bash "${root}/scripts/verify.d/75-e2e.sh" in-package
fi
rm -f reports/e2e.xml
[[ -n "${CI:-}" && "$(id -u)" -ne 0 ]] && deps=(--with-deps) || deps=()
playwright install "${deps[@]+"${deps[@]}"}" chromium
playwright test
node "${root}/scripts/check-tests.mjs" --suite e2e --junit reports/e2e.xml
