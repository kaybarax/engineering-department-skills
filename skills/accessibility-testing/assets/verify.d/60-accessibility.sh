#!/usr/bin/env bash
# Playwright exits non-zero when the filter matches no test, so an empty run is a failure.
# Checks run in name order and a fresh CI runner has no browser, so this one installs its own.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ -n "${CI:-}" && "$(id -u)" -ne 0 ]] && deps=(--with-deps) || deps=()
npx --no-install playwright install "${deps[@]+"${deps[@]}"}" chromium
npx --no-install playwright test e2e/accessibility.e2e.ts
