#!/usr/bin/env bash
# Anchor program gate. Attaches to scripts/verify.sh. A missing tool is a failure, never a skip.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
for t in anchor cargo; do command -v "$t" >/dev/null || { echo "FAIL: $t is not installed" >&2; exit 1; }; done

if git ls-files | grep -E '(-keypair|id)\.json$'; then echo "FAIL: keypair file is tracked by git" >&2; exit 1; fi
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
# Fails on a declare_id!/keypair mismatch. The tests below load this build, so it must come first.
NO_DNA=1 anchor build
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
cargo test --workspace --locked 2>&1 | tee "$log"
passed="$(sed -n 's/^test result: ok\. \([0-9]*\) passed.*/\1/p' "$log" | awk '{s += $1} END {print s + 0}')"
((passed > 0)) || { echo "FAIL: no tests ran" >&2; exit 1; }
echo "$passed tests passed"
