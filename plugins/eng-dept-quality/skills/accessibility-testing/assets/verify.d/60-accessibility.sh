#!/usr/bin/env bash
# Runs in every package that has e2e/accessibility.e2e.ts (the web app itself, or a separate e2e/ package).
# Playwright exits non-zero when the filter matches no test, so an empty run is a failure.
# Checks run in name order and a fresh CI runner has no browser, so this one installs its own.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  exec node scripts/each-package.mjs file:e2e/accessibility.e2e.ts --owns 'accessibility.e2e.ts' --owns '*/accessibility.e2e.ts' \
    -- bash "${root}/scripts/verify.d/60-accessibility.sh" in-package
fi
[[ -n "${CI:-}" && "$(id -u)" -ne 0 ]] && deps=(--with-deps) || deps=()
playwright install "${deps[@]+"${deps[@]}"}" chromium
playwright test e2e/accessibility.e2e.ts
