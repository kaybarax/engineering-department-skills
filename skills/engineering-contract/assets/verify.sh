#!/usr/bin/env bash
# Single quality gate. CI, hooks and people run this; skills plug in through scripts/verify.d/.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2
shopt -s nullglob
checks=(scripts/verify.d/*.sh)
if ((${#checks[@]} == 0)); then
  echo "FAIL: no checks in scripts/verify.d/" >&2
  exit 1
fi
failed=0
for check in "${checks[@]}"; do
  echo "==> ${check}"
  if bash "${check}"; then
    echo "PASS ${check}"
  else
    code=$?
    echo "FAIL ${check} (exit ${code})" >&2
    failed=$((failed + 1))
  fi
done
echo "${#checks[@]} check(s), ${failed} failed"
((failed == 0))
