#!/usr/bin/env bash
# Consumer side: regenerates the pacts from tests and requires them to be committed unchanged.
set -euo pipefail
cd "$(dirname "$0")/../.."
rm -f reports/contract.xml
node --run test:contract
node scripts/check-tests.mjs --suite contract --junit reports/contract.xml
if [[ -z "$(git ls-files -- pacts)" ]]; then
  echo "FAIL: no tracked file in pacts/; commit the pacts" >&2
  exit 1
fi
changes="$(git status --porcelain -- pacts)"
if [[ -n "${changes}" ]]; then
  git --no-pager diff -- pacts
  echo "FAIL: pacts/ changed; review the contract change and commit it" >&2
  exit 1
fi
