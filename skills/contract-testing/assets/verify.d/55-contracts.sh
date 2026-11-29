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
if git ls-files -v -- pacts | grep '^[a-zS]' >&2; then
  echo "FAIL: Git is told to ignore changes of these pacts (assume-unchanged or skip-worktree)" >&2
  exit 1
fi
changes="$(git -c core.fsmonitor=false status --porcelain --untracked-files=all -- pacts)"
if [[ -n "${changes}" ]]; then
  git --no-pager diff --text --no-textconv --no-ext-diff -- pacts
  echo "FAIL: pacts/ changed; review the contract change and commit it" >&2
  exit 1
fi
