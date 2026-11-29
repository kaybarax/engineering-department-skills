#!/usr/bin/env bash
# Optional gate, copy to scripts/verify.d/80-perf-report.sh: a committed report must match its result files.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node scripts/perf-report.mjs --check
