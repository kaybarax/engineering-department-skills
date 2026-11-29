#!/usr/bin/env bash
# Runs the integration suite of every package that has a "test:integration" script, against throwaway local datastores
# only (see test/integration/assert-test-target.ts), then judges the coverage of both suites together when package.json
# has a test:merged script. A package with integration tests must have the script.
# Copy it with the first integration test: without any package that has the script it fails.
# Run 40-unit-tests.sh first (verify.sh does): the merge reads its blob report.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  owns=()
  for dir in src test; do
    for ext in ts tsx mts cts js jsx mjs cjs; do owns+=(--owns ":(glob)**/${dir}/**/*.int.test.${ext}"); done
  done
  exec node scripts/each-package.mjs script:test:integration "${owns[@]}" --owns ':(exclude)*.quarantined.*' \
    -- bash "${root}/scripts/verify.d/70-integration-tests.sh" in-package
fi
export APP_ENV="${APP_ENV:-test}"
rm -f reports/integration.xml reports/blob/integration.json reports/merged.xml coverage/coverage-summary.json
mkdir -p reports # Bun does not create it
node --run test:integration
node "${root}/scripts/check-tests.mjs" --suite integration --junit reports/integration.xml
if node -e 'process.exit(require("./package.json").scripts?.["test:merged"] ? 0 : 1)'; then
  rm -f coverage/coverage-summary.json
  node --run test:merged
  # The merged run has at least the tests of both suites, so a missing unit report falls below the baseline.
  node "${root}/scripts/check-tests.mjs" --suite merged --junit reports/merged.xml --coverage coverage/coverage-summary.json
fi
