#!/usr/bin/env bash
# Runs the integration suite against throwaway local datastores only (see test/integration/assert-test-target.ts),
# then judges the coverage of both suites together when package.json has a test:merged script.
# Run 40-unit-tests.sh first (verify.sh does): the merge reads its blob report.
set -euo pipefail
cd "$(dirname "$0")/../.."
export APP_ENV="${APP_ENV:-test}"
rm -f reports/integration.xml reports/blob/integration.json reports/merged.xml coverage/coverage-summary.json
node --run test:integration
node scripts/check-tests.mjs --suite integration --junit reports/integration.xml
if node -e 'process.exit(require("./package.json").scripts?.["test:merged"] ? 0 : 1)'; then
  rm -f coverage/coverage-summary.json
  node --run test:merged
  # The merged run has at least the tests of both suites, so a missing unit report falls below the baseline.
  node scripts/check-tests.mjs --suite merged --junit reports/merged.xml --coverage coverage/coverage-summary.json
fi
