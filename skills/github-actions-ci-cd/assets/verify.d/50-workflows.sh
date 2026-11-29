#!/usr/bin/env bash
# Lints every workflow, then applies the security rules.
set -euo pipefail
cd "$(dirname "$0")/../.."
image='rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667'
if command -v actionlint >/dev/null; then
  actionlint
elif command -v docker >/dev/null; then
  docker run --rm -v "$PWD:/repo:ro" -w /repo "$image"
else
  echo "FAIL: neither actionlint nor docker is available" >&2
  exit 1
fi
exec node scripts/check-workflows.mjs
