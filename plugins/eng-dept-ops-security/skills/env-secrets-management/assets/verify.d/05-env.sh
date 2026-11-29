#!/usr/bin/env bash
# Configuration schema of every service against every .env.example. Each service adds one executable
# scripts/env-keys.d/<service>.sh that prints its declared keys, one per line. This file does not change.
set -euo pipefail
cd "$(dirname "$0")/../.."
shopt -s nullglob
commands=(scripts/env-keys.d/*.sh)
((${#commands[@]} > 0)) || { echo "FAIL: no scripts/env-keys.d/*.sh" >&2; exit 1; }
keys=""
for command in "${commands[@]}"; do
  out=$(bash "$command") || { echo "FAIL: $command" >&2; exit 1; }
  [[ -n "$out" ]] || { echo "FAIL: $command printed no keys" >&2; exit 1; }
  keys+="$out"$'\n'
done
# Read from disk, not from Git: an example that Git ignores must fail the check, not disappear from it.
examples=(.env.example services/*/.env.example apps/*/.env.example packages/*/.env.example)
[[ -f .env.example ]] || examples=("${examples[@]:1}")
((${#examples[@]} > 0)) || { echo "FAIL: no .env.example" >&2; exit 1; }
printf '%s' "$keys" | bash scripts/check-env-example.sh "${examples[@]}"
