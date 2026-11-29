#!/usr/bin/env bash
# Runs the unit suite of every package that has a "test:unit" script, then judges it from its report and the package's
# quality-baseline.json. Old reports are removed first so a crash cannot reuse them. A package with unit tests must have the script.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ "${1:-}" != in-package ]]; then
  cd "${root}"
  owns=()
  for dir in src test; do
    for ext in ts tsx mts cts js jsx mjs cjs; do owns+=(--owns ":(glob)**/${dir}/**/*.test.${ext}"); done
  done
  exec node scripts/each-package.mjs script:test:unit "${owns[@]}" --owns ':(exclude)*.int.test.*' --owns ':(exclude)*.quarantined.*' \
    --owns ':(exclude,glob)**/test/contract/**' -- bash "${root}/scripts/verify.d/40-unit-tests.sh" in-package
fi
rm -rf reports/unit.xml reports/blob coverage/coverage-summary.json coverage/lcov.info
mkdir -p reports # Bun does not create it
node --run test:unit
check=(--suite unit --junit reports/unit.xml)
# With a test:merged script, coverage is judged once for both suites, by 70-integration-tests.sh.
node -e 'process.exit(require("./package.json").scripts?.["test:merged"] ? 1 : 0)' && {
  # Bun writes lcov only. A baseline that has more metrics than lcov fails, so a Node package cannot slip to it.
  if [[ -f coverage/coverage-summary.json ]]; then check+=(--coverage coverage/coverage-summary.json); else check+=(--coverage coverage/lcov.info); fi
}
node "${root}/scripts/check-tests.mjs" "${check[@]}"
