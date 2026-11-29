#!/usr/bin/env bash
# Runs the browser suite. Playwright itself fails on zero tests, .only and flaky tests;
# check-tests.mjs adds: no skipped tests, and no fewer tests than the baseline.
set -euo pipefail
cd "$(dirname "$0")/../.."
rm -f reports/e2e.xml
[[ -n "${CI:-}" && "$(id -u)" -ne 0 ]] && deps=(--with-deps) || deps=()
npx --no-install playwright install "${deps[@]+"${deps[@]}"}" chromium
npx --no-install playwright test
node scripts/check-tests.mjs --suite e2e --junit reports/e2e.xml
