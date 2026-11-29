#!/usr/bin/env bash
# Runs the unit suite, then judges it from its report. Old reports are removed first so a crash cannot reuse them.
set -euo pipefail
cd "$(dirname "$0")/../.."
rm -rf reports/unit.xml reports/blob coverage/coverage-summary.json
node --run test:unit
check=(--suite unit --junit reports/unit.xml)
# With a test:merged script, coverage is judged once for both suites, by 70-integration-tests.sh.
node -e 'process.exit(require("./package.json").scripts?.["test:merged"] ? 1 : 0)' && check+=(--coverage coverage/coverage-summary.json)
node scripts/check-tests.mjs "${check[@]}"
