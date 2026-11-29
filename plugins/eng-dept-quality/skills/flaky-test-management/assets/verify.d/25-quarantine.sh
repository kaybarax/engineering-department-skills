#!/usr/bin/env bash
# Quarantine stays small, owned, approved and short.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node scripts/check-quarantine.mjs
