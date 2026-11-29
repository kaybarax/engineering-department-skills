#!/usr/bin/env bash
# Contract gate. Attaches to scripts/verify.sh. A missing tool is a failure, never a skip.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${CONTRACTS_DIR:-$root}"

for tool in forge slither python3; do
  command -v "$tool" >/dev/null || { echo "FAIL: $tool is not installed" >&2; exit 1; }
done

forge fmt --check
forge build --sizes src

# "No tests found" must fail, so count results instead of trusting the exit code alone.
forge test --json >"${TMPDIR:-/tmp}/forge-test.$$.json" || { forge test -vv; exit 1; }
python3 -I - "${TMPDIR:-/tmp}/forge-test.$$.json" <<'PY'
import json, sys
suites = json.load(open(sys.argv[1]))
results = [r["status"] for s in suites.values() for r in s["test_results"].values()]
bad = [s for s in results if s != "Success"]
print(f"{len(results)} tests, {len(bad)} not successful")
sys.exit(1 if not results or bad else 0)
PY
rm -f "${TMPDIR:-/tmp}/forge-test.$$.json"

[[ ! -f .gas-snapshot ]] || forge snapshot --check --tolerance 2

# Any medium or high finding fails. Triage in slither.db.json with a written reason, do not disable.
slither . --filter-paths 'lib/|node_modules/|test/|script/' --fail-medium
