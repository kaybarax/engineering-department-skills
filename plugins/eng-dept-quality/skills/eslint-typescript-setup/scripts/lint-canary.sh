#!/usr/bin/env bash
# Proves the type-aware rules run: lints a temporary file that must fail.
# Usage: lint-canary.sh <source directory covered by a tsconfig.json>   (run from the project root)
set -euo pipefail

dir="${1:?usage: lint-canary.sh <source directory>}"
file="${dir}/lint-canary-$$.ts"
trap 'rm -f "${file}"' EXIT
cat >"${file}" <<'TS'
import type { Canary } from './lint-canary-missing.js';

export async function canary(value: Canary): Promise<Canary> {
  return Promise.resolve(value);
}

canary(undefined as never);
TS

code=0
out="$(node_modules/.bin/eslint --format json "${file}")" || code=$?
if ((code != 1)); then
  echo "FAIL: expected eslint exit 1 on the canary, got ${code}" >&2
  exit 1
fi
rule='@typescript-eslint/no-floating-promises'
if ! grep -q "\"${rule}\"" <<<"${out}"; then
  echo "FAIL: ${rule} did not fire; type-aware linting is not wired for ${dir}" >&2
  exit 1
fi
echo "OK: type-aware rules fire in ${dir}"
