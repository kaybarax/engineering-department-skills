#!/usr/bin/env bash
# Fail when signing material is tracked by Git now, or was at any time in the history.
#   check-no-signing-material.sh [--history]
set -euo pipefail
pattern='(\.(jks|keystore|p12|pfx|p8|mobileprovision|provisionprofile|cer)|(^|/)(keystore|key)\.properties|(^|/)credentials\.json|(^|/)(play|google|gcp)[^/]*(service[-_]account|credentials)[^/]*\.json)$'
allowed='(^|/)debug\.keystore$'
git rev-parse --git-dir >/dev/null

if [[ "${1:-}" == --history ]]; then
  list=$(git log --all -m --no-renames --diff-filter=A --name-only --format=)
else
  list=$(git ls-files)
fi
if [[ -z "$list" ]]; then echo "no files to check" >&2; exit 2; fi
hits=$(printf '%s\n' "$list" | sort -u | grep -Ei "$pattern" | grep -Ev "$allowed" || true)
if [[ -n "$hits" ]]; then
  printf 'signing material in Git:\n%s\n' "$hits" >&2
  echo "Deleting the file is not enough: rotate the key or certificate." >&2
  exit 1
fi
echo "ok: no signing material found"
